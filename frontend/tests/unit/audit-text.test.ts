// 单测：操作日志一条 → 一句人话（中英两份），覆盖迭代排期让位、自动关闭、字段变更和未知动作兜底。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zh from '../../src/i18n/zh.ts'
import en from '../../src/i18n/en.ts'
import { auditActor, auditText } from '../../src/utils/audit.ts'
import type { AuditLog } from '../../src/api/types.ts'

const log = (p: Partial<AuditLog>): AuditLog => ({
  id: 1, at: '2026-12-10T08:00:00Z', actorId: 7, actorName: '张三', source: 'WEB', projectId: 1,
  targetType: 'SPRINT', action: 'CREATED', targetId: 9, targetName: '设计稿', detail: null, ...p,
})

test('手动新建迭代：写出名称和日期，操作人取姓名', () => {
  const l = log({ detail: { startDate: '2026-12-01', endDate: '2026-12-14' } })
  assert.equal(auditActor(l, zh), '张三')
  assert.equal(auditText(l, zh), '新建了迭代「设计稿」（2026-12-01 ~ 2026-12-14）')
})

test('系统操作显示「系统」，自动关闭写明未完成任务去向', () => {
  const l = log({ actorId: null, actorName: null, source: 'SYSTEM', action: 'CLOSED', targetName: 'sprint1',
    detail: { unfinished: 22, movedTo: '迭代 2', automatic: true } })
  assert.equal(auditActor(l, zh), '系统')
  assert.equal(auditText(l, zh), '迭代「sprint1」到期，自动关闭，22 个未完成任务移到「迭代 2」')
  assert.equal(auditText({ ...l, detail: { unfinished: 3, movedTo: null, automatic: false } }, zh),
    '关闭了迭代「sprint1」，3 个未完成任务退回待办')
})

test('空自动迭代让位：列出被删的迭代和原因', () => {
  const l = log({ action: 'AUTO_REMOVED', targetName: null,
    detail: { names: ['迭代 2'], reason: 'OVERLAP_MANUAL', because: '设计稿' } })
  assert.equal(auditText(l, zh), '删除了与新建的「设计稿」日期重叠的空迭代：「迭代 2」')
  assert.equal(auditText({ ...l, detail: { names: ['迭代 2', '迭代 3'], reason: 'MISSED_START' } }, zh),
    '删除了已过开始日期却没开始的空迭代：「迭代 2」、「迭代 3」')
})

test('字段变更：翻译字段名和枚举值，长文本只说改过', () => {
  const l = log({ targetType: 'EPIC', action: 'UPDATED', targetName: '大目标',
    detail: { changes: { status: { from: 'OPEN', to: 'DONE' }, description: {} } } })
  assert.equal(auditText(l, zh), '修改了长期计划「大目标」：状态 进行中 → 已完成；改了描述')
  const p = log({ targetType: 'PROJECT', action: 'UPDATED', targetName: '示例项目',
    detail: { changes: { autoRotate: { from: 'true', to: 'false' }, defaultSprintLength: { from: 'WEEK_2', to: 'MONTH_1' } } } })
  assert.equal(auditText(p, zh), '修改了项目「示例项目」：自动排期 开 → 关；默认迭代周期 2 周 → 1 个月')
})

test('英文版同样可读，未知动作有兜底且中文里没有英文', () => {
  const l = log({ detail: { startDate: '2026-12-01', endDate: '2026-12-14' } })
  assert.equal(auditText(l, en), 'created sprint "设计稿" (2026-12-01 ~ 2026-12-14)')
  assert.equal(auditText(log({ action: 'SOMETHING_NEW' }), zh), '做了一项操作')
  const joined = log({ targetType: 'MEMBER', action: 'JOINED', detail: { role: 'MEMBER', invitedBy: '李四' } })
  assert.equal(auditText(joined, zh), '通过 李四 的邀请加入了团队（成员）')
})

test('改角色和成员权限：写明前后变化，权限用中文名', () => {
  const role = log({ targetType: 'MEMBER', action: 'ROLE_CHANGED', targetName: '李四',
    detail: { changes: { role: { from: 'MEMBER', to: 'ADMIN' } } } })
  assert.equal(auditText(role, zh), '把「李四」的角色从成员改为管理员')
  const perms = log({ targetType: 'TENANT', action: 'PERMISSIONS_UPDATED', targetName: '示例团队',
    detail: { granted: ['AUDIT_VIEW', 'SPRINT_CREATE'], revoked: ['CAPACITY_SELF'] } })
  assert.equal(auditText(perms, zh), '给成员开放了：查看操作日志、新建迭代；收回了成员的：修改自己的容量')
  assert.equal(auditText({ ...perms, detail: { granted: [], revoked: ['EPIC_EDIT'] } }, zh),
    '收回了成员的：新建、修改长期计划')
})
