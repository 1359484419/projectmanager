#!/usr/bin/env bash
# 服务器端一次性/幂等初始化脚本（在目标服务器上以 sudo 运行）。
# 前提：Ubuntu 24.04，已有 PostgreSQL 16 本地实例（绝不触碰已有库/数据）。
# 幂等：重复运行不会破坏已有部署；已存在的 pm 库/用户/env/unit 均跳过。
# 用法：sudo bash remote-setup.sh
set -euo pipefail

echo "==> 1. Java 21 运行时（已装则跳过）"
if ! command -v java >/dev/null 2>&1; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq openjdk-21-jre-headless
fi
java -version 2>&1 | head -1

echo "==> 2. 系统用户 pm（已存在则跳过）"
id pm >/dev/null 2>&1 || useradd --system --home-dir /opt/pm --shell /usr/sbin/nologin pm

echo "==> 3. 目录 /opt/pm"
mkdir -p /opt/pm/backups
# 注意：不递归 chown，避免幂等重跑时覆盖 /opt/pm/env 的 root:root 属主
chown pm:pm /opt/pm /opt/pm/backups

echo "==> 4. PostgreSQL：独立的 pm 用户与 pm 库（幂等，不动任何已有库）"
DB_PASS_FILE=/opt/pm/.dbpass
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='pm'" | grep -q 1; then
  DB_PASS=$(openssl rand -hex 16)
  echo "$DB_PASS" > "$DB_PASS_FILE"; chmod 600 "$DB_PASS_FILE"; chown root:root "$DB_PASS_FILE"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE ROLE pm LOGIN PASSWORD '$DB_PASS'"
else
  echo "  role pm 已存在，跳过"
fi
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='pm'" | grep -q 1; then
  sudo -u postgres createdb -O pm pm
else
  echo "  database pm 已存在，跳过"
fi

echo "==> 5. /opt/pm/env（已存在则保留不覆盖）"
if [ ! -f /opt/pm/env ]; then
  if [ ! -f "$DB_PASS_FILE" ]; then
    echo "错误：/opt/pm/env 不存在且找不到 $DB_PASS_FILE（pm 角色已存在但密码未知）。" >&2
    echo "请手动 ALTER ROLE pm PASSWORD 后自行写 /opt/pm/env。" >&2
    exit 1
  fi
  JWT_SECRET=$(openssl rand -hex 32)
  cat > /opt/pm/env <<EOF
DB_URL=jdbc:postgresql://127.0.0.1:5432/pm
DB_USER=pm
DB_PASS=$(cat "$DB_PASS_FILE")
JWT_SECRET=$JWT_SECRET
EOF
  chmod 600 /opt/pm/env
  chown root:root /opt/pm/env
else
  echo "  /opt/pm/env 已存在，保留"
fi
# env 就位后临时密码文件即可删除
rm -f "$DB_PASS_FILE"

echo "==> 6. systemd unit（与仓库 deploy/pm.service 同步）"
cp "$(dirname "$0")/pm.service" /etc/systemd/system/pm.service
# EnvironmentFile 为 root:600，pm 用户进程由 systemd 注入环境，无需读该文件
systemctl daemon-reload

echo "==> 7. 智能体服务 pm-agent：uv（已装跳过）"
if [ ! -x /usr/local/bin/uv ]; then
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin UV_NO_MODIFY_PATH=1 sh
fi
/usr/local/bin/uv --version
# Python 3.12：Ubuntu 24.04 自带；缺失时 uv sync 会自动下载托管版本到 /opt/pm-agent/.python
command -v python3 >/dev/null 2>&1 || { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3; }

echo "==> 8. 目录 /opt/pm-agent（不递归 chown，保留 env 的 root:600）"
mkdir -p /opt/pm-agent
chown pm:pm /opt/pm-agent

echo "==> 9. /opt/pm-agent/env（已存在则保留不覆盖）"
# 端口：已有 env 里的 PM_AGENT_PORT 优先；否则从 8090 起找第一个空闲端口（线上 8090 被其它项目占用）
AGENT_PORT=$(grep -s '^PM_AGENT_PORT=' /opt/pm-agent/env | cut -d= -f2)
if [ -z "$AGENT_PORT" ]; then
  for p in 8090 8091 8092 8093 8094; do ss -ltn 2>/dev/null | grep -q ":$p " || { AGENT_PORT=$p; break; }; done
fi
echo "  pm-agent 端口：$AGENT_PORT"
if [ ! -f /opt/pm-agent/env ]; then
  AGENT_DB_PASS=$(grep '^DB_PASS=' /opt/pm/env | cut -d= -f2- || true)
  cat > /opt/pm-agent/env <<AGENT_ENV
# 请填写模型网关三项后：systemctl restart pm-agent
LLM_BASE_URL=https://REPLACE-ME/v1
LLM_API_KEY=REPLACE-ME
LLM_MODEL=DeepSeek-V4.1-Flash
PM_AGENT_PORT=$AGENT_PORT
PM_API_URL=http://127.0.0.1:8080
AGENT_DB_URL=postgresql://pm:${AGENT_DB_PASS}@127.0.0.1:5432/pm
AGENT_DB_SCHEMA=agent
MAX_TOOL_ROUNDS=15
MAX_TOKENS_PER_RUN=60000
RUN_TIMEOUT_SECONDS=90
CARD_TTL_SECONDS=600
AGENT_ENV
  chmod 600 /opt/pm-agent/env
  chown root:root /opt/pm-agent/env
  echo "  已生成 /opt/pm-agent/env：LLM_BASE_URL / LLM_API_KEY 是占位值，填好后 systemctl restart pm-agent"
else
  echo "  /opt/pm-agent/env 已存在，保留"
  grep -q '^PM_AGENT_PORT=' /opt/pm-agent/env || echo "PM_AGENT_PORT=$AGENT_PORT" >> /opt/pm-agent/env
fi

echo "==> 10. Java 侧反代地址 PM_ASSISTANT_URL（缺失才追加）"
grep -q '^PM_ASSISTANT_URL=' /opt/pm/env || echo "PM_ASSISTANT_URL=http://127.0.0.1:$AGENT_PORT" >> /opt/pm/env

echo "==> 11. systemd unit pm-agent（与仓库 deploy/pm-agent.service 同步）"
cp "$(dirname "$0")/pm-agent.service" /etc/systemd/system/pm-agent.service
systemctl daemon-reload

echo "==> 12. 数据库每日备份 pm-db-backup（timer 03:00，pg_dump -Fc，保留 14 天；幂等）"
mkdir -p /opt/pm/backups/db
# 备份目录归 postgres（pg_dump 以 postgres 用户走 peer 认证），仅属主可读
chown postgres:postgres /opt/pm/backups/db
chmod 700 /opt/pm/backups/db
# deploy.sh 会把本目录文件直接放进 /opt/pm，此时源和目标是同一个文件，cp 会报错并中断部署
[ "$(dirname "$0")/db-backup.sh" -ef /opt/pm/db-backup.sh ] || cp "$(dirname "$0")/db-backup.sh" /opt/pm/db-backup.sh
chown root:root /opt/pm/db-backup.sh
chmod 755 /opt/pm/db-backup.sh
cp "$(dirname "$0")/pm-db-backup.service" /etc/systemd/system/pm-db-backup.service
cp "$(dirname "$0")/pm-db-backup.timer" /etc/systemd/system/pm-db-backup.timer
systemctl daemon-reload
systemctl enable --now pm-db-backup.timer >/dev/null 2>&1
systemctl list-timers pm-db-backup.timer --no-pager 2>/dev/null | sed -n '1,2p' || true

echo "==> 初始化完成。下一步：上传 app.jar 到 /opt/pm/ 并 systemctl enable --now pm；pm-agent.tgz 解压到 /opt/pm-agent 并 uv sync --frozen"
