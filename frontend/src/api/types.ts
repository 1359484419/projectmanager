// 与后端 JSON 逐字段对齐的类型定义（真源：docs/superpowers/plans/2026-07-06-mini-jira.md）

// ---------- 枚举 ----------

export type Role = 'ADMIN' | 'MEMBER'
export type TaskType = 'STORY' | 'BUG' | 'TASK' | 'RECORD'
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'COMPLETED' | 'DONE'
export type SprintLength = 'WEEK_1' | 'WEEK_2' | 'MONTH_1'
export type SprintStatus = 'PLANNED' | 'ACTIVE' | 'CLOSED'
export type EpicStatus = 'OPEN' | 'DONE'
export type ActivitySource = 'WEB' | 'MCP' | 'AGENT'

// ---------- 认证 / 个人 ----------

export interface TokenPair {
  accessToken: string
  refreshToken: string
}

/** 管理员可以开放给“成员”的操作（管理员本身总是全部拥有） */
export type MemberPermission = 'SPRINT_CREATE' | 'EPIC_EDIT' | 'AUDIT_VIEW' | 'CAPACITY_SELF'

export const MEMBER_PERMISSIONS: MemberPermission[] = ['SPRINT_CREATE', 'EPIC_EDIT', 'AUDIT_VIEW', 'CAPACITY_SELF']

export interface MyTenant {
  slug: string
  name: string
  role: Role
  /** 当前用户在该租户实际能做的可配置操作；旧后端没有该字段 */
  permissions?: MemberPermission[]
}

// ---------- 项目 ----------

export interface Project {
  id: number
  key: string
  name: string
  defaultSprintLength: SprintLength
  autoRotate: boolean
}

export interface CreateProjectInput {
  key: string
  name: string
}

export interface UpdateProjectInput {
  name?: string
  defaultSprintLength?: SprintLength
  autoRotate?: boolean
}

// ---------- 任务 ----------

export interface Task {
  id: number
  projectId: number
  sprintId: number | null
  epicId: number | null
  type: TaskType
  seq: number
  title: string
  description: string | null
  points: number | null
  assigneeId: number | null
  assigneeName?: string | null
  status: TaskStatus
  rank: string
  createdAt: string
  doneAt: string | null
  /** 任意字段最近修改时间（后端 V14） */
  updatedAt?: string
  /** 最近一次状态变更时间（日报「今日完成」口径，后端 V17） */
  statusChangedAt?: string
  remindAt: string | null
  reminderDismissed: boolean
  /** 子任务进度角标（backlog/records 列表装配；单任务响应缺省） */
  subtaskDone?: number | null
  subtaskTotal?: number | null
  /** 下一步：按顺序第一个没完成的子任务标题（没有子任务或全部完成为 null） */
  nextSubtask?: string | null
}

/** 列表/看板/分组场景的精简任务（dashboard groups、roadmap tasks、withTasks 等） */
export interface TaskBrief {
  id: number
  seq: number
  type: TaskType
  title: string
  status: TaskStatus
  points: number | null
  assigneeId?: number | null
  assigneeName?: string | null
  /** 描述摘要（后端截断到 200 字符，无描述为 null） */
  description?: string | null
  /** 子任务进度角标（列表装配；无子任务时为 0，未装配的响应缺省/null） */
  subtaskDone?: number | null
  subtaskTotal?: number | null
  /** 下一步：按顺序第一个没完成的子任务标题（没有子任务或全部完成为 null） */
  nextSubtask?: string | null
}

/** 全租户关键词搜索命中（GET /api/t/{slug}/tasks/search?q=） */
export interface SearchHit extends TaskBrief {
  displayKey: string
  projectKey: string
}

export interface CreateTaskInput {
  type: TaskType
  title: string
  description?: string
  points?: number
  epicId?: number
  sprintId?: number
  assigneeId?: number
  remindAt?: string
}

/** PATCH /api/t/{slug}/tasks/{id} 请求体（rank 传 after/before 由后端计算） */
export interface UpdateTaskInput {
  type?: TaskType
  status?: TaskStatus
  points?: number | null
  assigneeId?: number | null
  epicId?: number | null
  sprintId?: number | null
  title?: string
  description?: string | null
  rank?: { afterTaskId?: number; beforeTaskId?: number }
}

// ---------- 子任务 ----------

/** 子任务：仅挂在主任务编辑页内，不在列表/看板单独显示 */
export interface Subtask {
  id: number
  taskId: number
  title: string
  done: boolean
  /** 完成留痕：勾选完成时写入，取消完成时清空为 null */
  doneAt: string | null
  doneBy: number | null
  /** 详情：抽屉内联展开编辑 */
  description: string | null
  assigneeId: number | null
  /** yyyy-MM-dd */
  dueDate: string | null
  createdAt: string
}

// ---------- Epic / 路线图 ----------

export interface Epic {
  id: number
  projectId?: number
  name: string
  description: string | null
  quarter: string | null
  color: string | null
  status: EpicStatus
}

export interface CreateEpicInput {
  name: string
  description?: string
  /** "2026-Q3" 格式 */
  quarter?: string
  color?: string
}

export interface UpdateEpicInput {
  name?: string
  description?: string | null
  quarter?: string | null
  color?: string | null
  status?: EpicStatus
}

export interface RoadmapEpic {
  id: number
  name: string
  color: string | null
  status: EpicStatus
  donePoints: number
  totalPoints: number
  tasks: TaskBrief[]
}

export interface RoadmapGroup {
  quarter: string | null
  epics: RoadmapEpic[]
}

export type Roadmap = RoadmapGroup[]

// ---------- Sprint ----------

export interface Sprint {
  id: number
  projectId?: number
  name: string
  length: SprintLength
  startDate: string
  endDate: string
  status: SprintStatus
}

export interface SprintWithTasks extends Sprint {
  tasks: TaskBrief[]
  /** 自动排期创建的迭代 */
  autoCreated?: boolean
  /** 手动创建人；null = 系统自动创建，或该字段上线前创建 */
  createdBy?: number | null
  createdByName?: string | null
}

export type AuditTargetType = 'SPRINT' | 'EPIC' | 'PROJECT' | 'MEMBER' | 'TENANT'

/** 操作日志一条（迭代 / 长期计划 / 项目 / 成员 / 团队的管理操作）。actorId 为 null = 系统。 */
export interface AuditLog {
  id: number
  at: string
  actorId: number | null
  actorName: string | null
  /** WEB / MCP / AGENT / SYSTEM */
  source: string
  projectId: number | null
  targetType: AuditTargetType
  action: string
  targetId: number | null
  targetName: string | null
  detail: Record<string, unknown> | null
}

export interface CreateSprintInput {
  name?: string
  length?: SprintLength
  startDate?: string
}

export interface CloseSprintInput {
  /** NEXT = 移到下一个迭代（后端缺省值） */
  unfinished: 'NEXT' | 'BACKLOG' | 'MOVE'
  targetSprintId?: number
}

/** 迭代结果里的任务：关闭那一刻的状态；movedToName 为空 = 留在本迭代或退回待办 */
export interface SprintResultTask {
  taskId: number
  seq: number
  type: TaskType
  title: string
  points: number | null
  status: TaskStatus
  movedToSprintId: number | null
  movedToName: string | null
}

export interface SprintResult {
  sprintId: number
  /** 未关闭的迭代为 null（数据取自当前任务） */
  closedAt: string | null
  estimated: boolean
  total: number
  done: number
  carried: number
  tasks: SprintResultTask[]
}

export interface SprintProgress {
  id: number
  name: string
  startDate: string
  endDate: string
  status: SprintStatus
  total: number
  done: number
  carried: number
  estimated: boolean
}

export interface ProjectProgress {
  counts: Record<TaskStatus, number>
  total: number
  done: number
  totalPoints: number
  donePoints: number
  /** 没有归入任何长期计划的任务 */
  unplanned: { total: number; done: number }
  sprints: SprintProgress[]
}

// ---------- 通知 ----------

export interface NotificationItem {
  id: number
  taskId: number
  type: 'TASK_ASSIGNED'
  taskTitle: string
  displayKey: string
  projectKey: string
  readAt: string | null
  createdAt: string
}

export interface NotificationList {
  unreadCount: number
  items: NotificationItem[]
}

// ---------- 容量 ----------

export interface CapacityEntry {
  userId: number
  displayName: string
  capacity: number
  assignedPoints: number
}

// ---------- 燃尽图 ----------

export interface BurndownDay {
  date: string
  remaining: number
  ideal: number
}

export interface Burndown {
  days: BurndownDay[]
}

// ---------- Dashboard ----------

export interface DashboardSprint {
  id: number
  name: string
  endDate: string
  daysLeft: number
}

export interface Dashboard {
  sprint: DashboardSprint | null
  counts: Record<TaskStatus, number>
  donePct: number
  groups: Record<TaskStatus, TaskBrief[]>
}

// ---------- 看板 ----------

export interface Board {
  sprint: Sprint | null
  /** 后端算好的剩余天数（Asia/Shanghai 口径，与 Dashboard 一致） */
  daysLeft: number
  columns: Record<TaskStatus, TaskBrief[]>
}

// ---------- 评论 / 变更历史 ----------

export interface Comment {
  id: number
  taskId?: number
  authorId: number
  authorName?: string | null
  body: string
  createdAt: string
}

export interface Activity {
  id: number
  taskId?: number
  /** 系统操作（自动轮转等）没有操作人：actorId 与 actorName 都为 null */
  actorId: number | null
  actorName?: string | null
  type: string
  oldValue: string | null
  newValue: string | null
  source?: ActivitySource
  at: string
}

// ---------- 邀请 / 成员 ----------

export interface CreateInviteInput {
  role: Role
}

export interface Invite {
  token: string
  url: string
  expiresAt: string
}

export interface Member {
  userId: number
  displayName: string
  email: string
  role: Role
}

// ---------- PAT ----------

export interface ApiToken {
  id: number
  name: string
  tenantSlug: string
  createdAt: string
  lastUsedAt: string | null
}

/** 创建响应：明文 token 只返回这一次 */
export interface CreatedApiToken extends ApiToken {
  token: string
}

export interface CreateTokenInput {
  name: string
  tenantSlug: string
}

/** 到期提醒（右上角强制弹框，手动关闭前每次轮询都会返回） */
export interface DueRecord {
  id: number
  displayKey: string
  title: string
  remindAt: string
}

/** 记录图片元数据（字节流经 /images/{id} 以 blob 方式取） */
export interface TaskImageMeta {
  id: number
  filename: string
  contentType: string
  createdAt: string
}

/** 子任务图片元数据（字节流经 /subtask-images/{id} 以 blob 方式取） */
export type SubtaskImageMeta = TaskImageMeta
