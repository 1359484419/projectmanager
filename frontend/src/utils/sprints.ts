// 迭代生命周期的纯判断（与后端 SprintService 规则对齐）。
import type { SprintStatus } from '../api/types'

/**
 * 启动 targetId 前是否被另一个 ACTIVE 迭代阻塞：后端同一项目只允许一个进行中的迭代
 * （409 ACTIVE_SPRINT_EXISTS），前端确认框据此提前告知并禁用启动。
 */
export function activeSprintBlocking<T extends { id: number; status: SprintStatus }>(
  sprints: readonly T[] | undefined,
  targetId: number,
): T | null {
  return sprints?.find((s) => s.status === 'ACTIVE' && s.id !== targetId) ?? null
}

interface SprintLike {
  id: number
  status: SprintStatus
  startDate: string
  endDate: string
}

/** 业务时区（Asia/Shanghai）的今天，yyyy-MM-dd，与后端 BizTime 一致。 */
export function bizToday(now: Date = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })
}

const byStart = (a: SprintLike, b: SprintLike) =>
  a.startDate.localeCompare(b.startDate) || a.id - b.id

/** 可用的计划迭代（开始日期升序）：早已过期却没启动的不算，否则会被误当成「下一个迭代」。 */
export function upcomingSprints<T extends SprintLike>(sprints: readonly T[] | undefined, today: string): T[] {
  return (sprints ?? []).filter((s) => s.status === 'PLANNED' && s.endDate >= today).sort(byStart)
}

/** 规划页默认窗口：当前迭代 + 后两个；hidden 为收起的数量。 */
export function planWindow<T extends SprintLike>(
  sprints: readonly T[] | undefined,
  today: string,
  showAll: boolean,
  ahead = 2,
): { visible: T[]; hidden: number } {
  const active = (sprints ?? []).filter((s) => s.status === 'ACTIVE')
  const next = upcomingSprints(sprints, today)
  const shown = showAll ? next : next.slice(0, ahead)
  return { visible: [...active, ...shown], hidden: next.length - shown.length }
}

/** 所有迭代页分栏：upcoming = 当前在前、未来按时间升序（过期未启动的垫底）；history = 已结束，新的在前。 */
export function splitSprints<T extends SprintLike>(
  sprints: readonly T[] | undefined,
  today: string,
): { upcoming: T[]; history: T[] } {
  const list = sprints ?? []
  const active = list.filter((s) => s.status === 'ACTIVE')
  const stale = list.filter((s) => s.status === 'PLANNED' && s.endDate < today).sort(byStart)
  return {
    upcoming: [...active, ...upcomingSprints(list, today), ...stale],
    history: list.filter((s) => s.status === 'CLOSED').sort((a, b) => byStart(b, a)),
  }
}

/** 报表可选迭代（新的在前）：还没开始的没有燃尽数据，不列出；一个都没开始过时才退回全部。 */
export function reportSprints<T extends SprintLike>(sprints: readonly T[] | undefined): T[] {
  const list = [...(sprints ?? [])].sort((a, b) => byStart(b, a))
  const started = list.filter((s) => s.status !== 'PLANNED')
  return started.length > 0 ? started : list
}

/** 完成百分比（整数）：没有任务为 0；没全部完成时最多 99，避免四舍五入成 100%。 */
export function donePercent(done: number, total: number): number {
  if (total <= 0) return 0
  if (done >= total) return 100
  return Math.min(99, Math.round((done / total) * 100))
}
