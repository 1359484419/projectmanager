-- 管理员可配置“成员”能做的额外操作（逗号分隔的 MemberPermission 代码）；
-- 默认只开放“修改自己的容量”，与 2026-12-10 收紧后的行为一致。旧 jar 不读这一列，可回滚。
ALTER TABLE tenants ADD COLUMN member_permissions TEXT NOT NULL DEFAULT 'CAPACITY_SELF';
