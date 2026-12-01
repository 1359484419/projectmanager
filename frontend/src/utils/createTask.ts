// 新建任务的纯判断：默认放进哪里、创建后在看板上看不看得到。
import { matchesAssignee, type AssigneeFilter } from '../state/assigneeFilterCore.ts' // 带扩展名：node --test 直跑 .ts 需要

/**
 * 「挂载到」的值（'' = 待办，否则为迭代 id）。
 * choice 为 null 表示用户还没选：看板里默认当前迭代（迭代数据后到也会跟上），其他页面默认待办。
 */
export function targetSprintValue(
  choice: string | null,
  preferActiveSprint: boolean,
  activeSprintId: number | undefined,
): string {
  if (choice !== null) return choice
  return preferActiveSprint && activeSprintId !== undefined ? String(activeSprintId) : ''
}

/** 新任务在看板上的位置：visible 看得到；elsewhere 不在当前迭代；filtered 被负责人筛选隐藏。 */
export function boardPlacement(
  task: { sprintId: number | null; assigneeId: number | null },
  activeSprintId: number | undefined,
  filter: AssigneeFilter,
  me: number | null,
): 'visible' | 'elsewhere' | 'filtered' {
  if (task.sprintId === null || task.sprintId !== activeSprintId) return 'elsewhere'
  return matchesAssignee(task.assigneeId, filter, me) ? 'visible' : 'filtered'
}
