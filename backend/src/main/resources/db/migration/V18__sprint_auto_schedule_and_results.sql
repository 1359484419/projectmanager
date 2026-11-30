-- V18: 自动排期标记 + 迭代关闭结果快照。
-- 未完成任务会在关闭时移到下一个迭代，原迭代里查不到它们，所以关闭时必须另存一份结果。

-- 自动排期创建的迭代：改项目周期时，只重排这类未开始且没有任务的迭代
ALTER TABLE sprints ADD COLUMN auto_created BOOLEAN NOT NULL DEFAULT FALSE;

-- ON DELETE CASCADE：删迭代/删项目（含回滚到旧 jar 后的删除）不会被快照挡住
CREATE TABLE sprint_results (
    sprint_id BIGINT PRIMARY KEY REFERENCES sprints(id) ON DELETE CASCADE,
    tenant_id BIGINT NOT NULL REFERENCES tenants(id),
    closed_at TIMESTAMPTZ NOT NULL,
    estimated BOOLEAN NOT NULL DEFAULT FALSE
);

-- task_id / moved_to_sprint_id 故意不设外键：任务或目标迭代之后被删，历史仍要保留
CREATE TABLE sprint_result_tasks (
    id                 BIGSERIAL PRIMARY KEY,
    tenant_id          BIGINT NOT NULL REFERENCES tenants(id),
    sprint_id          BIGINT NOT NULL REFERENCES sprint_results(sprint_id) ON DELETE CASCADE,
    task_id            BIGINT NOT NULL,
    seq                INT NOT NULL,
    type               TEXT NOT NULL,
    title              TEXT NOT NULL,
    points             NUMERIC(2,1),
    status             TEXT NOT NULL,
    moved_to_sprint_id BIGINT,
    moved_to_name      TEXT,
    UNIQUE (sprint_id, task_id)
);

-- 存量已关闭迭代：按操作记录估算（系统轮转移走的任务 + 现在仍留在该迭代的任务）。
-- 标题/天数取当前值，已删除的任务和人工移走的任务无法还原，因此统一标 estimated。
INSERT INTO sprint_results (sprint_id, tenant_id, closed_at, estimated)
SELECT id, tenant_id, (end_date + 1)::timestamp AT TIME ZONE 'Asia/Shanghai', TRUE
FROM sprints
WHERE status = 'CLOSED';

INSERT INTO sprint_result_tasks (tenant_id, sprint_id, task_id, seq, type, title, points, status,
                                 moved_to_sprint_id, moved_to_name)
SELECT s.tenant_id, s.id, t.id, t.seq, t.type, t.title, t.points,
       CASE WHEN t.sprint_id = s.id THEN t.status
            ELSE COALESCE(
                (SELECT a.new_value FROM activities a
                 WHERE a.task_id = t.id AND a.type = 'STATUS_CHANGED' AND a.at <= m.at
                 ORDER BY a.at DESC, a.id DESC LIMIT 1),
                (SELECT a.old_value FROM activities a
                 WHERE a.task_id = t.id AND a.type = 'STATUS_CHANGED' AND a.at > m.at
                 ORDER BY a.at, a.id LIMIT 1),
                t.status)
       END,
       CASE WHEN t.sprint_id = s.id THEN NULL ELSE n.id END,
       CASE WHEN t.sprint_id = s.id THEN NULL ELSE n.name END
FROM sprints s
JOIN tasks t ON t.project_id = s.project_id AND t.tenant_id = s.tenant_id AND t.type <> 'RECORD'
LEFT JOIN LATERAL (
    SELECT a.at, a.new_value FROM activities a
    WHERE a.task_id = t.id AND a.type = 'SPRINT_CHANGED'
      AND a.actor_id IS NULL AND a.old_value = s.id::text
    ORDER BY a.at DESC, a.id DESC LIMIT 1
) m ON TRUE
LEFT JOIN sprints n ON n.id::text = m.new_value AND n.tenant_id = s.tenant_id
WHERE s.status = 'CLOSED' AND (t.sprint_id = s.id OR m.at IS NOT NULL);
