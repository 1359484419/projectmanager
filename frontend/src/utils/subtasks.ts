// 卡片摘要：有子任务时只显示「下一步」，没有子任务才显示描述。列表里一条任务最多一行摘要，避免看着复杂。
export interface SubtaskProgressFields {
  status?: string
  description?: string | null
  subtaskDone?: number | null
  subtaskTotal?: number | null
  nextSubtask?: string | null
}

export type CardSummary =
  | { kind: 'next'; text: string }
  | { kind: 'allDone' }
  | { kind: 'description'; text: string }
  | null

export function cardSummary(task: SubtaskProgressFields): CardSummary {
  const total = task.subtaskTotal ?? 0
  // 待验收、已完成的任务不再提示「下一步」（进度仍显示，看得出有没有没勾的）
  const finished = task.status === 'COMPLETED' || task.status === 'DONE'
  if (total > 0) {
    const next = task.nextSubtask?.trim()
    if (next && !finished) return { kind: 'next', text: next }
    if ((task.subtaskDone ?? 0) >= total) return { kind: 'allDone' }
  }
  // 没有子任务，或响应里没带「下一步」（旧接口）：退回描述
  const desc = task.description?.trim()
  return desc ? { kind: 'description', text: desc } : null
}
