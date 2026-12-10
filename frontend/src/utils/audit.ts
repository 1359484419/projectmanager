// 操作日志一条 → 一句人话（操作人另行显示在句首）。纯函数，单测见 tests/unit/audit-text.test.ts
import type { AuditLog } from '../api/types'
import type { Translations } from '../i18n'

type Detail = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)
const names = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : [])

/** 操作人：用户名；没有操作人 = 系统；用户已不存在时也按系统显示，避免空白。 */
export function auditActor(log: AuditLog, t: Translations): string {
  return log.actorName ?? t.audit.system
}

function valueText(field: string, v: string | null, t: Translations): string {
  if (v == null || v === '') return t.audit.empty_
  if (field === 'autoRotate') return v === 'true' ? t.audit.on : t.audit.off
  if (field === 'defaultSprintLength') {
    return v === 'WEEK_1' ? t.sprintLength1w : v === 'WEEK_2' ? t.sprintLength2w : v === 'MONTH_1' ? t.sprintLength1m : v
  }
  if (field === 'status') return v === 'OPEN' ? t.epicStatusOpen : v === 'DONE' ? t.epicStatusDone : v
  return v
}

/** {"changes": {字段: {from, to}}} → “名称 A → B；状态 进行中 → 已完成”。 */
export function changesText(detail: Detail | null, t: Translations): string {
  const changes = (detail?.changes ?? {}) as Record<string, { from?: string | null; to?: string | null }>
  return Object.entries(changes)
    .map(([field, c]) => {
      const label = t.audit.field[field] ?? field
      if (!c || (c.from === undefined && c.to === undefined)) return t.audit.changeTouched(label)
      return t.audit.change(label, valueText(field, c.from ?? null, t), valueText(field, c.to ?? null, t))
    })
    .join(t.audit.changeSep)
}

function roleText(role: unknown, t: Translations): string {
  return role === 'ADMIN' ? t.roleAdmin : t.roleMember
}

export function auditText(log: AuditLog, t: Translations): string {
  const a = t.audit
  const d: Detail = log.detail ?? {}
  const name = str(log.targetName)
  const range = d.startDate ? a.range(str(d.startDate), str(d.endDate)) : ''
  const list = names(d.names)
  switch (`${log.targetType}.${log.action}`) {
    case 'SPRINT.CREATED':
      return a.sprintCreated(name, range)
    case 'SPRINT.AUTO_CREATED':
      return a.sprintAutoCreated_(list.length, list[0] ?? '', list[list.length - 1] ?? '', range)
    case 'SPRINT.STARTED':
      return a.sprintStarted(name, range)
    case 'SPRINT.CLOSED': {
      const n = num(d.unfinished)
      const tail = n === 0 ? '' : d.movedTo ? a.unfinishedMoved(n, str(d.movedTo)) : a.unfinishedBacklog(n)
      return a.sprintClosed(name, d.automatic === true) + tail
    }
    case 'SPRINT.DELETED':
      return a.sprintDeleted(name, num(d.tasksToBacklog))
    case 'SPRINT.CAPACITY_SET':
      return a.capacitySet(name, str(d.member), num(d.from), num(d.to))
    case 'SPRINT.AUTO_REMOVED': {
      const joined = list.map(a.quote).join(a.listSep)
      if (d.reason === 'OVERLAP_MANUAL') return a.removedOverlapManual(joined, str(d.because))
      if (d.reason === 'OVERLAP_ACTIVE') return a.removedOverlapActive(joined, str(d.because))
      if (d.reason === 'MISSED_START') return a.removedMissedStart(joined)
      return a.removedLengthChanged(num(d.count))
    }
    case 'EPIC.CREATED':
      return a.epicCreated(name)
    case 'EPIC.UPDATED':
      return a.epicUpdated(name, changesText(d, t))
    case 'EPIC.DELETED':
      return a.epicDeleted(name)
    case 'PROJECT.CREATED':
      return a.projectCreated(name, str(d.key))
    case 'PROJECT.UPDATED':
      return a.projectUpdated(name, changesText(d, t))
    case 'PROJECT.DELETED':
      return a.projectDeleted(name, str(d.key), num(d.tasks))
    case 'MEMBER.INVITED':
      return a.memberInvited(roleText(d.role, t))
    case 'MEMBER.JOINED':
      return a.memberJoined(roleText(d.role, t), d.invitedBy ? str(d.invitedBy) : null)
    case 'MEMBER.REMOVED':
      return a.memberRemoved(name || a.system, num(d.unassigned))
    case 'MEMBER.ROLE_CHANGED': {
      const c = ((d.changes ?? {}) as Record<string, { from?: string; to?: string }>).role ?? {}
      return a.roleChanged(name || a.system, roleText(c.from, t), roleText(c.to, t))
    }
    case 'TENANT.PERMISSIONS_UPDATED': {
      const label = (v: unknown) => names(v).map((p) => t.memberPermissionLabels[p] ?? p).join(a.listSep)
      return a.permissionsUpdated(label(d.granted), label(d.revoked))
    }
    case 'TENANT.UPDATED':
      return a.tenantUpdated(changesText(d, t))
    default:
      return a.other
  }
}
