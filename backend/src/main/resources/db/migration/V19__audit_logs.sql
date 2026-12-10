-- 管理操作留痕：迭代 / 长期计划 / 项目 / 成员 / 租户的谁在何时做了什么（任务变更仍在 activities）。
-- actor_id 为 NULL = 系统（自动排期等）。project_id、target_id 不建外键：对象删除后日志保留。
CREATE TABLE audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT      NOT NULL,
    project_id  BIGINT,
    actor_id    BIGINT,
    source      TEXT        NOT NULL,
    target_type TEXT        NOT NULL,
    action      TEXT        NOT NULL,
    target_id   BIGINT,
    target_name TEXT,
    detail      JSONB,
    at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_tenant_at ON audit_logs (tenant_id, id DESC);
CREATE INDEX idx_audit_logs_tenant_project ON audit_logs (tenant_id, project_id, id DESC);

-- 迭代创建人：NULL = 系统自动创建或本字段上线前创建
ALTER TABLE sprints ADD COLUMN created_by BIGINT;
