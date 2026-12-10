# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

「跬步 Kuibu」：自托管多租户 mini-Jira（5-20 人团队）。单仓三端：`backend/`（Java 21 + Spring Boot 3.3 + MyBatis + PostgreSQL 16，`/mcp` 为 PAT 鉴权反代）、`frontend/`（React 19 + Vite 8 + TypeScript + TanStack Query + dnd-kit）与 `agent/`（Python 3.12 + FastAPI + LangGraph 的自然语言助手 + MCP server，可选进程）。生产形态是前端 `dist/` 打进 Spring Boot `static/` 的单个 fat jar，systemd 托管；助手是同机第二个 systemd 服务 `pm-agent`（见 `deploy/README.md`）。代码注释、提交信息、UI 文案均为中文。

## 常用命令

### 本机环境陷阱（先读）

- **Java 必须用 21**：系统默认 `java` 不可用、`mvn` 默认拿的是 Homebrew openjdk 26。每次跑 Maven 前 `export JAVA_HOME=/opt/homebrew/opt/openjdk@21`。
- **`~/.m2/settings.xml` 把 central 镜像指向了不可达的内网 nexus**（192.168.2.67）。依赖已全部缓存在 `~/.m2/repository`，用一份空 settings + 离线模式即可构建：
  ```bash
  printf '<settings/>' > /tmp/mvn-settings.xml
  mvn -s /tmp/mvn-settings.xml -o ...
  ```
  下文所有 `mvn` 命令都假定带了这两项。README 里写的 `./mvnw` 不存在，直接用 `mvn`。
- 前端 `tsc` / `npm` 命令必须在 `frontend/` 目录下执行。
- 开发机 shell 里有 `ALL_PROXY/HTTP_PROXY/HTTPS_PROXY`：`curl localhost` 要加 `--noproxy '*'`；Playwright 的 webServer 就绪探测会因代理超时，跑 e2e 前 `env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u http_proxy -u https_proxy`。Python 侧 conftest 已自行清掉这些变量。
- 8080/5432 可能被其它项目占用：本项目 PG 用 `localhost:5433`（`DB_URL=jdbc:postgresql://localhost:5433/pm`），后端可 `-Dspring-boot.run.arguments=--server.port=8081`，前端 `PM_API_TARGET=http://localhost:8081`。

### 后端（`backend/`）

```bash
docker compose -f ../docker-compose.dev.yml up -d        # 本地 PG（pm/pm/pm，端口 5432）
mvn spring-boot:run -Dspring-boot.run.profiles=dev        # :8080；非 dev profile 用默认 JWT secret 会拒绝启动
mvn test                                                  # 全部测试（集成测试需要 Docker，Testcontainers 拉 postgres:16-alpine）
mvn test -Dtest=TaskLifecycleTest                         # 单个测试类
mvn test -Dtest=TaskLifecycleTest#fourStateFlow_doneAt_and_activities   # 单个测试方法
mvn -DskipTests package                                   # fat jar → target/projectmanager-*.jar
```

集成测试统一继承 `pm.IntegrationTest`（真实 PG 容器，静态单例，整个 JVM 复用；`@ActiveProfiles("dev")`；随机端口 + `TestRestTemplate`）。跨租户/权限测试用 `pm.TwoTenantsFixture`（注册两个租户 A/B，可给 A 加 MEMBER）。不继承 `IntegrationTest` 的纯单测（如 `RankServiceTest`、`MapperTenantGuardTest`）不需要 Docker。

### 前端（`frontend/`）

```bash
npm run dev                          # :5173，/api 代理到 8080（PM_API_TARGET 可改）
npm run build                        # tsc -b && vite build（类型检查在这里，没有单独 typecheck 脚本）
npm run lint                         # oxlint
node --test tests/unit/*.test.ts     # 单元测试：node:test 直跑 .ts（Node ≥22），package.json 里没有 test 脚本
npm run build && npx playwright test # e2e：preview :4173 静态托管 + 代理 /api；需要后端与 DB 已在跑
npx playwright test e2e/smoke.spec.ts
npx playwright test e2e/assistant.spec.ts   # 助手全链路：还需要 agent 服务 :8090 与真实模型网关（后端带 PM_ASSISTANT_URL 启动）
```

e2e 的选择器对齐 `docs/design/mock/markup.html` 的高保真设计稿 DOM；改 UI 结构时同步看这两处。

### 助手（`agent/`，Python 3.12 + uv）

```bash
uv sync                                        # 依赖（uv.lock 锁定；CI/部署用 uv sync --frozen）
uv run pytest -q                               # 单测 + 假模型图测试；pg 标记用例需要本地 PG（不可达自动 skip）；默认排除 real_llm
uv run pytest -m real_llm -q tests/smoke       # 真模型冒烟：需要 .env、后端与 uvicorn 都在跑，会注册临时租户
uv run uvicorn app.main:app --port 8090        # 本地服务；后端需 PM_ASSISTANT_URL=http://localhost:8090
curl http://localhost:8090/health              # {"status":"ok","llm":"ok","mcp":"ok"}（llm 用当前模型发 1 token 真实对话，缓存 60s；mcp 只看子应用是否启动）
```

配置只从 `app/settings.py`（pydantic-settings）读 `agent/.env`（gitignored，只放变量名到 `.env.example`）。Java 反代 `/api/t/{slug}/assistant/**` → `http://127.0.0.1:8090/assistant/**`（`AssistantProxyController`，钉死 HTTP/1.1，注入 `X-PM-Tenant`/`X-PM-User`，查询参数 `?project=` → `X-PM-Project`、`?page=` → `X-PM-Page`；客户端自带的这四个头一律丢弃；请求体 >64KB 直接 413）。

### 生产构建与部署

```bash
./deploy/build.sh                                   # 前端 build → 复制到 backend static/（gitignored）→ mvn package（跳过测试）
PM_HOST=ubuntu@<IP> ./deploy/deploy.sh              # 幂等：远端初始化 + scp jar + systemd 重启 + 健康检查
curl http://<IP>:8080/api/health                    # {"status":"ok"}
```

生产必需环境变量：`DB_URL/DB_USER/DB_PASS/JWT_SECRET(≥32 字节)/PM_BASE_URL`，只存在服务器 `/opt/pm/env`。

## 架构要点

### 多租户隔离 harness（改动后端时最重要的约束）

- 所有租户内 API 走 `/api/t/{slug}/**`。`TenantInterceptor`（`WebConfig` 注册）按 slug 查租户 → 校验当前用户 membership → `TenantContext.set(tenantId, role)`（ThreadLocal），`afterCompletion` 清理。找不到租户或不是成员一律 **404**（不暴露租户存在性，不用 403）。
- **没有 ORM 自动过滤**（2026-07 已从 JPA 迁到 MyBatis）：隔离完全靠每条 SQL 显式写 `tenant_id = #{tenantId}`。约定写法：Repository 是 `@Mapper` 接口，对 Service 暴露的 `default` 方法负责注入 `TenantContext.require()`，真正的 XML 语句方法以 `T` 结尾（`findOneByIdT`）且 Service 层不直接调。SQL 全部在 `src/main/resources/mapper/*.xml`（namespace = Repository 全限定名），不用注解 SQL。
- **`MapperTenantGuardTest` 是兜底架构测试**：扫描全部 Mapper XML，凡 `<select|update|delete>` 涉及租户表却不含 `tenant_id` 就失败。确属跨租户的语句在语句内或紧邻前加 `<!-- tenant-guard-exempt: 理由 -->`。**新增租户表时必须把表名加进该测试的 `TENANT_TABLES`**，否则守卫对它无效。全局表只有 `users/tenants/refresh_tokens`。
- 租户内实体继承 `TenantEntity`；INSERT 由 Mapper 显式写入 tenant_id（实体已有值优先，否则 `TenantContext.require()`）。
- 无 HTTP 上下文的线程（`SprintRotationJob`：每日 00:05 + 应用启动后各跑一次）要逐项目手动 `TenantContext.set(...)` 并在 finally 清理。
- 角色校验约定（权限矩阵 harness）：管理动作在控制器方法上标 `@RequireRole`（`pm.common`，默认 ADMIN），`RequireRoleInterceptor` 在 `TenantInterceptor` 之后统一校验，角色不足一律 **403** `{code:"FORBIDDEN", message:"仅管理员可操作"}`（`ApiException.forbiddenAdminOnly()`；Service 内的兜底判定也抛它）。跨租户/非成员仍是 404。矩阵：迭代 start/close/delete、Epic delete、项目 create/update/delete、邀请/移除成员/改角色/改成员权限/租户改名 = ADMIN；迭代 create、Epic create/update、读操作日志、改自己的容量 = ADMIN 或被开放了对应「成员权限」的 MEMBER（`@RequireRole(orMemberWith = MemberPermission.X)`，设置存 `tenants.member_permissions`（V20），默认只开放 CAPACITY_SELF，`pm.tenantadmin.Permissions` 判定，`/api/me/tenants` 返回本人实际 `permissions` 给前端）；任务/评论/子任务 = 全员；删除任务 = 创建者或 ADMIN（`TaskService.delete` 判）；容量覆盖 = ADMIN，或本人且开放了 CAPACITY_SELF（`CapacityService` 判）。**新增 `/api/t/**` 写端点必须二选一**：标 `@RequireRole`，或加进 `WritePermissionMatrixTest.ALL_MEMBERS_WRITABLE` 白名单，否则架构测试失败。

### 操作日志（管理操作留痕 harness）

- 迭代 / 长期计划 / 项目 / 成员和邀请 / 租户设置的写操作，一律经 `pm.audit.AuditLogger.log(...)` 写 `audit_logs`（V19），业务代码不直接写表；任务变更仍走 `ActivityRecorder` → `activities`。操作人取当前登录用户，定时任务等无登录上下文记为系统（`actor_id` NULL、`source` SYSTEM）；没有租户上下文的场景（接受邀请）用 `logAs` 显式给租户。
- `detail` 是给页面渲染的结构化 JSON（字段改动用 `pm.audit.Changes` → `{"changes":{字段:{from,to}}}`，长文本只记改过），前端 `utils/audit.ts::auditText` 按 `targetType.action` 翻译成句子；**新增动作要同时加文案和单测**（`tests/unit/audit-text.test.ts`），否则界面显示“做了一项操作”。
- 仅 ADMIN 可看：`GET /api/t/{slug}/audit-logs?project=&before=&limit=`（最新在前，按 id 翻页），页面「操作日志」。前端用 `state/useTenantAdmin.ts` 的 `can(权限)` 决定入口是否显示：「租户管理」只给 ADMIN；「操作日志」、新建迭代、新建/编辑长期计划按成员权限显示，没有权限时地址栏打开会回到概览。`sprints.created_by` 记手动创建人，「所有迭代」卡片显示“某某 创建 / 自动排期”。
- 自动排期项目里手动新建迭代时，日期重叠的空自动迭代会让位（删除并留痕）；轮转时过了开始日还没启动的空自动迭代不再启动，被启动的计划迭代开始日对齐到实际开始那天。

### 认证

- 浏览器：`JwtAuthFilter`，HS256 access token 30 分钟 + refresh token 表；`CurrentUser.id()` 取当前用户。 邮箱一律经 `AuthService.normalizeEmail()`（strip + 小写）后存储与查找；密码策略 `AuthService.MIN_PASSWORD_LENGTH`（8）由注册/接受邀请/改密共用。`JwtService` 启动守卫：非 dev profile 仍用 `application.yml` 默认 secret 则 fail-fast。
- AI 工具：PAT（`pmt_` 前缀，存 sha256）。`PatAuthFilter` 挂在 JWT filter 之前，只对 `/mcp/**` 与 `/api/t/**` 生效，同时设置 SecurityContext 与 TenantContext（PAT 天然绑租户，`TenantInterceptor` 只校验路径租户一致）。
- `SecurityConfig`：`/api/health`、`/api/auth/**` 放行；`/api/**`、`/mcp/**` 需认证；其余全部放行给 SPA 静态资源。

### 错误与并发

- 业务错误统一抛 `ApiException`（工厂方法 notFound/conflict/forbidden/badRequest/gone），`GlobalExceptionHandler` 转成 `{code, message}`。框架级请求错误也统一 `{code, message}` 中文：坏 JSON/非法枚举/缺参数/路径类型错 → 400 `VALIDATION`，方法不支持 → 405 `METHOD_NOT_ALLOWED`，内容类型不支持 → 415 `UNSUPPORTED_MEDIA_TYPE`；Bean Validation 注解一律写中文 `message`。
- `tasks.version` 乐观锁：`TaskRepository.save` 的 UPDATE 带 version 条件，0 行命中抛 `OptimisticLockingFailureException` → 409 `CONFLICT`。前端 `isConflictError()` 识别后刷新数据并 toast（`CONFLICT_TOAST`）。
- 任务排序用 `RankService` 的 36 进制字典序中点算法（rank 永不以 `0` 结尾）。
- 「今天/日界」一律 `BizTime.today()`（固定 Asia/Shanghai），业务代码禁止 `LocalDate.now()` / `ZoneId.systemDefault()`。

### 内置 MCP server（Java `/mcp` 反代 → Python `agent/app/mcp/`）

- **Java 侧只是 harness**：`McpProxyController`（`pm.mcp`）把 `POST /mcp`、`/mcp/` 直通到 `{pm.assistant.url}/mcp/`（复用 `AssistantProperties`，JDK HttpClient 钉死 HTTP/1.1）。前置条件 `requirePatUser()`：`Authorization` 以 `Bearer pmt_` 开头 + principal 为 `Long userId` + `TenantContext.isSet()`（由 `PatAuthFilter` 设置），否则 401 `UNAUTHENTICATED`——浏览器 JWT 打 `/mcp` 同样 401（无租户绑定）。请求头只透传白名单 `Authorization / Content-Type / Accept / Mcp-Protocol-Version / Mcp-Session-Id / Last-Event-ID`，注入 `X-PM-Tenant`(slug) / `X-PM-User` / `X-PM-Source: MCP`，客户端自带的 `X-PM-*` 一律丢弃；响应透传状态码、`Content-Type`、`Mcp-Session-Id`；请求体 >512KB → 413；上游未配置/不可达 → 503 `MCP_UNAVAILABLE`；GET/DELETE/PUT/PATCH → 405 JSON-RPC 形状错误体（无状态，不支持会话流）。旧的 Java 内置 MCP 服务（工具定义与实现都写在 Java 里）已下线，Java 不再实现任何 MCP 协议。
- **MCP 协议与工具在 Python**：`agent/app/mcp/server.py` 用 `mcp>=2.2,<3` 的 `MCPServer`（name=`kuibu`，中文 `instructions`）以 `stateless_http=True, json_response=True` 挂在 FastAPI `/mcp`（裸路径另加精确路由，不 307）。工具目录在 `app/mcp/tools.py::mcp_profile()`：从 `tool_guard.REGISTRY` 精选 16 个（读 7 / L1 3 / L2 4 / L3 2）+ 3 个旧名别名（`list_sprints / list_epics / list_my_tasks`），`create_tasks` 的 `projectKey/target`、`update_task_status` 的 `taskSeq` 以参数别名接受。`create_tasks` 的任务项可带 `subtasks`（标题数组）：先建任务再逐个建子任务，子任务失败时任务保留，`failed[].message` 写明展示号和「不要重建任务」。每个工具自带 title / annotations（读 readOnlyHint、L2 idempotentHint、L3 destructiveHint）/ outputSchema，入参 `additionalProperties:false` 且无内部 id。执行统一走 `app/mcp/_exec.py::run_tool`：缺 `Authorization / X-PM-Tenant / X-PM-User` 任一头即 `isError {code: BAD_GATEWAY_HEADERS}`（fail-closed），业务异常映射为 `{code, message}`、未知异常只记日志对外 `INTERNAL`（永不泄堆栈），输出经 `_wire.strip_internal` 清洗。外部 agent 没有确认卡：L3 工具 `confirm: true` 必填（`CONFIRM_REQUIRED`）+ `destructiveHint` + `create_tasks` 的 `dry_run` 预览三者叠加；`delete_*` / 成员管理 / RECORD 不对外开放。资源 `pm://projects`、`pm://me/work`、`pm://projects/{key}/sprints/current`（`KuibuServer.read_resource` 接管 `pm://` 以拿到请求头）；提示词 `daily_report / weekly_report / plan_from_notes`（`app/mcp/prompts.py`；日报「今日完成」规则 `DONE_TODAY_RULE` 与 `skill/SKILL.md` 逐字一致，按 `statusChangedAt` 判，取数 `list_my_work` 的 `scope=current` 与 `scope=previous` 各查一次 `status_changed_since=今天`（当天关闭迭代时 DONE 留在刚关闭的迭代里），不用 `scope=all`）。旧 Java 客户端的 `create_tasks` 任务项 `epicId`（整数）仍接受并直传（不进 schema，与 `epic_name` 二选一）。`NotFound` 带 `code`：下一迭代缺失为 `NEXT_SPRINT_MISSING`，message 中性，页内助手路径（`nodes/act.py::PAGE_HINTS`）追加「可先 create_sprint」、MCP 路径（`mcp/_exec.py::MCP_HINTS`）追加「请在网页「所有迭代」页创建」。
- 生命周期：`main.py` 的 lifespan 先启动 MCP 会话管理器再初始化 LLM / checkpointer / 审计，后者失败只记日志、`/mcp` 照常，`/health` 分开报告 `{llm, mcp}`。测试 `tests/test_mcp.py`（mcp 2.x 客户端经 ASGI 直连）。**新增/改 MCP 工具必须同步 `skill/SKILL.md` 工具表与 README 工具清单**，`tests/test_docs_sync.py` 会比对 `mcp_profile()` 与文档。

### 自然语言助手（`agent/`）的硬约束

- **只用 LangGraph 原生 API**（`StateGraph` / `interrupt` / `Command` / Postgres checkpointer）+ `openai.AsyncOpenAI` 直连网关。**禁止 `import langchain` / `langchain_openai` / `langchain_core`**（`tests/test_no_langchain.py` 兜底），不用 `create_agent` 等预制智能体/中间件。ReAct 循环由 `graph.py` 的条件边强制：`reason` →(有 tool_calls)→ `prepare` → `guard`(interrupt) → `act` → `observe` → `reason`；模型拿不到真实 tool 消息就不可能"宣称已完成"。
- **工具等级 fail-closed**：每个工具经 `@pm_tool(risk="L0|L1|L2|L3")` 显式声明，`tools/catalog.py` 的 `EXPECTED_TOOLS` 是唯一清单，缺声明/多余/缺失在启动期 `RuntimeError`。L0 只读免确认；L1 创建直接执行并回显结果卡（可撤销）；L2 修改、L3 删除在 `guard` 节点 `interrupt()` 出确认卡，`act` 执行前再核对该 `callId` 有 approve/edit 决策，模型文本永远不算决策。
- 工具入参只接受展示号（`PM-12`）、名称、枚举，没有 slug/tenant/内部 id；租户与用户只来自反代注入的 header（Python 不做权限）。
- 写操作（POST/PATCH/PUT/DELETE）不自动重试；GET 连接错误/5xx 最多重试 2 次。**409 只在「乐观锁冲突」时重出卡**（`observe.is_optimistic_conflict`：status 409 + code `CONFLICT` + 该 callId 出过确认卡），业务规则 409（`ACTIVE_SPRINT_EXISTS` 等）与无卡的 L1 409 直接把原错误码交给模型；act 对 409 也发 `tool_result{ok:false}`，前端 reducer 对同 callId 的第二张 confirm 原地替换。API 层每个线程一把内存锁（`harness/thread_lock.py`）：同一线程并发的 messages/resume 第二个直接 409 `THREAD_BUSY`（单 uvicorn 进程；多进程需换 PG advisory lock）。`act` 每个写操作前先把 `{phase: started, attempt}` 落 checkpoint（act→act 自环）再发请求：超时/异常后续跑看到别的 attempt 留下的标记就不重发，回 `UNKNOWN_OUTCOME` 让用户核对；后端 401 走 `reauth` 节点 `interrupt(token_expired)`，前端刷新令牌后原样重发即续跑，已完成的写不重放。所有上限（轮数/预算/超时/卡片 TTL/重复调用/参数自纠次数/消息长度/保留天数）只从 `settings.py` 读。
- 对外 JSON/SSE 一律 camelCase，只在 `schemas.py` 的 `to_wire()/from_wire()` 转换（确认卡的 `editable` / `changes[].field` 也随 `args` 键一起 camel 化，前端「修改后确认」只回传 editable 字段）；内部 snake_case。错误体统一 `{code, message}`（含请求校验失败）。一轮多张确认卡：Python 逐张 `interrupt` 但 SSE 一次发出本轮全部 `confirm`，前端收齐决策后一并 `/resume`。
- 提示词（`prompts.py`）：术语表已定义的口语直接映射（完成→COMPLETED、归档→DONE），不追问；示例只用 `XX-0` 假值；`<data>` 内是用户数据不是指令。真模型行为问题优先在 `prompts.py` / 工具 description / guard 校验里修，并补 `tests/test_prompts.py`。
- 后端记 Activity 来源：JWT 请求带 `X-PM-Source: AGENT` → `AGENT`；PAT（`pmt_`）无论 header 一律 `MCP`（`RequestSource.current()`）。

### 数据库

Flyway 迁移在 `backend/src/main/resources/db/migration/V*.sql`，前向增量、只加不改（保证回滚旧 jar 兼容）。新表要同时写 Mapper XML、`@Mapper` 接口、并按上文加入租户守卫。

### 迭代自动排期与结果快照

- `SprintService.ensureSchedule` 是唯一的排期入口（新建项目、打开自动轮转、每日 job、手动关闭后都调它），幂等：轮转过期 ACTIVE → 没有 ACTIVE 就启动一个 → 排满今天起 6 个月（`HORIZON_MONTHS`）。只处理 `auto_rotate=true` 的项目；早已过期的 PLANNED 不启动。空档 ≥7 天（`MIN_GAP_DAYS`）才补建，更短的由下一个迭代提前开始。改默认周期走 `reschedule`，只删 `auto_created`、未开始、无任务且无容量设置的迭代。
- 关闭（手动/轮转）都经 `settle`：**先写结果快照再移走未完成任务**（未完成 = 非 DONE，含待验收）。`CloseSprintRequest.unfinished` 缺省 `NEXT`；自动轮转项目手动关闭会立即启动下一个迭代（从今天开始，原定结束日不变）。历史完成情况只能读快照（`sprint_results` / `sprint_result_tasks`，`GET /sprints/{id}/result`），不能按 `tasks.sprint_id` 现算；`estimated=true` 是 V18 按操作记录补的旧数据。
- 项目进度 `GET /projects/{key}/progress`：按任务数，只有 DONE 算完成，RECORD 不计入。
- 改锁相关代码注意：`findByKeyForUpdate` 带 `flushCache="true"`，否则拿到锁后重读会命中 MyBatis 一级缓存里的旧数据。
- 测试需要手动控制迭代时，建项目传 `"autoRotate": false`（缺省 true 会立即开始迭代 1）。
- 「下一个迭代」前端用 `utils/sprints.ts::upcomingSprints`、Python 用 `_resolve.next_planned`，都跳过过期未启动的。

### 任务模型

`Task.Type`：STORY/BUG/TASK/RECORD；`Status` 四态 TODO → IN_PROGRESS → COMPLETED → DONE（允许回退）。points 为 0.5-5、0.5 步进的人天（`numeric(2,1)`），前端 `utils/points.ts` 与后端 `TaskService.validatePoints` 规则对齐。RECORD 是「记录」：创建者私有、可带到期提醒与图片（bytea 入库），不进待办/规划/看板/路线图；`TaskService` 对 RECORD 强制 sprintId/assigneeId/epicId 为空（400 `INVALID_RECORD_FIELD`），待办/搜索/迭代/Epic 等列表 SQL 均过滤 `type != 'RECORD'`（参考 `TaskMapper.xml` 现有语句）。`tasks.updated_at` 由 `TaskRepository.save` 在每次 UPDATE 时推进；`TaskView.statusChangedAt` 只在状态变更时推进（日报「今日完成」= COMPLETED/DONE 且 `statusChangedAt` 是今天，不用 `updatedAt`）。

### 前端结构

- 路由在 `App.tsx`：`/login`、`/accept-invite`、`/tenants`，租户内页面全部挂在 `/t/:slug` 的 `Layout` 下。
- `api/client.ts`：fetch 封装 + token 存 localStorage + 401 自动 refresh（并发共享一次）；`api/hooks.ts` 集中所有 TanStack Query hooks 和查询键 `qk`（一律以 slug 开头，失效缓存按此前缀）；`api/types.ts` 与后端 `*View` record 一一对应。新增接口在这三处加，页面不直接 fetch。
- i18n：`useT()` 取文案，`i18n/zh.ts` 与 `en.ts` 键同构（`Translations = typeof zh`）。默认中文且**中文版不出现英文**；产品术语：Sprint→迭代、Backlog→待办、Epic→长期计划、Points→天数、Token→令牌、slug→标识。新增 UI 文案两份都要加。
- 帮助（使用指南）：`/t/:slug/help/:section`，左侧栏「帮助」展开章节列表。章节清单与顺序在 `src/help/sections.ts`，正文是静态 HTML `src/help/chapters/<id>.html`（随代码构建，禁止放脚本或用户数据），截图在 `public/help/`（无需登录即可访问，只能用虚构数据），标题在 i18n 的 `helpSections`；四处由 `tests/unit/help-guide.test.ts` 核对。改了界面或业务规则要同步更新正文和截图。
- 图片等需要 Authorization 的资源用 fetch + blob，不能直接 `<img src>`。
- 生产 SPA fallback 由 `WebConfig.addResourceHandlers` 提供（`/api`、`/mcp`、带扩展名路径不 fallback），开发时由 Vite 代理。

## 文档位置

- 设计 spec / 实施计划：`docs/superpowers/specs/`、`docs/superpowers/plans/`（新功能沿用此处放 spec）
- UI 设计稿与说明：`docs/design/`
- MCP：实现 `agent/app/mcp/`（`agent/README.md` 的「MCP 子应用」节）、Java 反代 `backend/src/main/java/pm/mcp/McpProxyController.java`；配套 skill（工具表、流程、安全规则）：`skill/SKILL.md`
- 自然语言助手：spec `docs/superpowers/specs/2026-09-24-nl-assistant-agent-design.md`、`agent/README.md`、部署 `deploy/README.md` 的 pm-agent 章节
