// 数据层：TanStack Query 封装。所有 URL 与 docs/superpowers/plans/2026-07-06-mini-jira.md 对齐。
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, getAccessToken, isConflictError } from './client'
import { useToast } from '../components/ui'
import { useT } from '../i18n'
import type {
  AuditLog,
  MemberPermission,
  ApiToken,
  Board,
  Burndown,
  CapacityEntry,
  CloseSprintInput,
  Comment,
  CreateEpicInput,
  CreateInviteInput,
  CreateProjectInput,
  CreateSprintInput,
  CreateTaskInput,
  CreateTokenInput,
  CreatedApiToken,
  Dashboard,
  DueRecord,
  Epic,
  Invite,
  Member,
  MyTenant,
  NotificationList,
  Project,
  ProjectProgress,
  Role,
  SprintResult,
  Roadmap,
  Sprint,
  SprintWithTasks,
  Subtask,
  SubtaskImageMeta,
  Task,
  TaskImageMeta,
  UpdateEpicInput,
  UpdateProjectInput,
  UpdateTaskInput,
  Activity,
} from './types'

// ---------- Query Keys ----------

export const qk = {
  myTenants: ['me', 'tenants'] as const,
  myTokens: ['me', 'tokens'] as const,
  projects: (slug: string) => [slug, 'projects'] as const,
  backlog: (slug: string, key: string) => [slug, 'projects', key, 'backlog'] as const,
  dashboard: (slug: string, key: string) => [slug, 'projects', key, 'dashboard'] as const,
  roadmap: (slug: string, key: string) => [slug, 'projects', key, 'roadmap'] as const,
  progress: (slug: string, key: string) => [slug, 'projects', key, 'progress'] as const,
  sprintResult: (slug: string, sprintId: number) => [slug, 'sprints', sprintId, 'result'] as const,
  epics: (slug: string, key: string) => [slug, 'projects', key, 'epics'] as const,
  sprints: (slug: string, key: string, withTasks: boolean) =>
    [slug, 'projects', key, 'sprints', { withTasks }] as const,
  task: (slug: string, taskId: number) => [slug, 'tasks', taskId] as const,
  board: (slug: string, sprintId: number) => [slug, 'sprints', sprintId, 'board'] as const,
  capacity: (slug: string, sprintId: number) => [slug, 'sprints', sprintId, 'capacity'] as const,
  burndown: (slug: string, sprintId: number) => [slug, 'sprints', sprintId, 'burndown'] as const,
  comments: (slug: string, taskId: number) => [slug, 'tasks', taskId, 'comments'] as const,
  subtasks: (slug: string, taskId: number) => [slug, 'tasks', taskId, 'subtasks'] as const,
  subtaskImages: (slug: string, subtaskId: number) =>
    [slug, 'subtasks', subtaskId, 'images'] as const,
  activities: (slug: string, taskId: number) => [slug, 'tasks', taskId, 'activities'] as const,
  members: (slug: string) => [slug, 'members'] as const,
  search: (slug: string, q: string) => [slug, 'search', q] as const,
  notifications: (slug: string) => [slug, 'notifications'] as const,
  records: (slug: string, key: string) => [slug, 'projects', key, 'records'] as const,
  dueRecords: (slug: string) => [slug, 'records', 'due'] as const,
  taskImages: (slug: string, taskId: number) => [slug, 'tasks', taskId, 'images'] as const,
  auditLogs: (slug: string, projectKey: string) => [slug, 'audit-logs', projectKey] as const,
  memberPermissions: (slug: string) => [slug, 'member-permissions'] as const,
}

const t = (slug: string) => `/api/t/${slug}`

// ---------- 个人 ----------

export function useMyTenants() {
  return useQuery({
    queryKey: qk.myTenants,
    queryFn: () => api<MyTenant[]>('/api/me/tenants'),
  })
}

// ---------- 项目 ----------

export function useProjects(slug: string) {
  return useQuery({
    queryKey: qk.projects(slug),
    queryFn: () => api<Project[]>(`${t(slug)}/projects`),
    enabled: !!slug,
  })
}

export function useCreateProject(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      api<Project>(`${t(slug)}/projects`, { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.projects(slug) }),
  })
}

/** 项目设置：默认周期 / auto_rotate / 改名（仅 ADMIN） */
export function useUpdateProject(slug: string, key: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateProjectInput) =>
      api<Project>(`${t(slug)}/projects/${key}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.projects(slug) }),
  })
}

// ---------- 任务 ----------

export function useBacklog(slug: string, key: string) {
  return useQuery({
    queryKey: qk.backlog(slug, key),
    queryFn: () => api<Task[]>(`${t(slug)}/projects/${key}/backlog`),
    enabled: !!slug && !!key,
  })
}

export function useCreateTask(slug: string, key: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateTaskInput) =>
      api<Task>(`${t(slug)}/projects/${key}/tasks`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    // 任务归属可能影响 backlog/board/dashboard/sprints，统一失效租户下缓存
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

/** 全租户关键词搜索（标题/描述，跨项目跨负责人，后端限 20 条） */
export function useSearchTasks(slug: string, q: string) {
  return useQuery({
    queryKey: qk.search(slug, q),
    queryFn: () =>
      api<import('./types').SearchHit[]>(`${t(slug)}/tasks/search?q=${encodeURIComponent(q)}`),
    enabled: !!slug && q.trim().length >= 1,
    staleTime: 10_000,
  })
}

/** 任务详情（TaskDrawer 用）：GET /api/t/{slug}/tasks/{id} */
export function useTask(slug: string, taskId: number | null | undefined) {
  return useQuery({
    queryKey: qk.task(slug, taskId ?? -1),
    queryFn: () => api<Task>(`${t(slug)}/tasks/${taskId}`),
    enabled: !!slug && taskId != null,
  })
}

export function useUpdateTask(slug: string) {
  const qc = useQueryClient()
  const toast = useToast()
  const i18n = useT()
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateTaskInput & { id: number }) =>
      api<Task>(`${t(slug)}/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
    // 乐观锁 409（F9）：统一提示「重取后重试」，并失效租户缓存让打开中的表单回填最新值
    onError: (err) => {
      if (isConflictError(err)) {
        toast.show(i18n.conflictToast, 'info')
        qc.invalidateQueries({ queryKey: [slug] })
      }
    },
  })
}

export function useDeleteTask(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      api(`${t(slug)}/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

// ---------- 看板 ----------

export function useBoard(slug: string, sprintId: number | null | undefined) {
  return useQuery({
    queryKey: qk.board(slug, sprintId ?? -1),
    queryFn: () => api<Board>(`${t(slug)}/sprints/${sprintId}/board`),
    enabled: !!slug && sprintId != null,
  })
}

// ---------- Dashboard ----------

export function useDashboard(slug: string, key: string) {
  return useQuery({
    queryKey: qk.dashboard(slug, key),
    queryFn: () => api<Dashboard>(`${t(slug)}/projects/${key}/dashboard`),
    enabled: !!slug && !!key,
  })
}

// ---------- Sprint ----------

export function useSprints(slug: string, key: string, withTasks = false) {
  return useQuery({
    queryKey: qk.sprints(slug, key, withTasks),
    queryFn: () =>
      withTasks
        ? api<SprintWithTasks[]>(`${t(slug)}/projects/${key}/sprints?withTasks=true`)
        : api<Sprint[]>(`${t(slug)}/projects/${key}/sprints`),
    enabled: !!slug && !!key,
  })
}

export function useCreateSprint(slug: string, key: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateSprintInput) =>
      api<Sprint>(`${t(slug)}/projects/${key}/sprints`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

export function useStartSprint(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (sprintId: number) =>
      api<Sprint>(`${t(slug)}/sprints/${sprintId}/start`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

export function useCloseSprint(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ sprintId, ...input }: CloseSprintInput & { sprintId: number }) =>
      api<Sprint>(`${t(slug)}/sprints/${sprintId}/close`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

// ---------- 通知 ----------

/** 消息中心轮询：25s 一次（窗口不聚焦时 TanStack Query 默认暂停轮询）。 */
export function useNotifications(slug: string) {
  return useQuery({
    queryKey: qk.notifications(slug),
    queryFn: () => api<NotificationList>(`${t(slug)}/notifications`),
    enabled: !!slug,
    refetchInterval: 25_000,
  })
}

export function useMarkNotificationRead(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      api(`${t(slug)}/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications(slug) }),
  })
}

export function useMarkAllNotificationsRead(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api(`${t(slug)}/notifications/read-all`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications(slug) }),
  })
}

export function useDeleteSprint(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (sprintId: number) => api(`${t(slug)}/sprints/${sprintId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

// ---------- 容量 ----------

export function useCapacity(slug: string, sprintId: number | null | undefined) {
  return useQuery({
    queryKey: qk.capacity(slug, sprintId ?? -1),
    queryFn: () => api<CapacityEntry[]>(`${t(slug)}/sprints/${sprintId}/capacity`),
    enabled: !!slug && sprintId != null,
  })
}

/** 容量 override upsert */
export function useSetCapacity(slug: string, sprintId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, capacity }: { userId: number; capacity: number }) =>
      api<void>(`${t(slug)}/sprints/${sprintId}/capacity/${userId}`, {
        method: 'PUT',
        body: JSON.stringify({ capacity }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.capacity(slug, sprintId) }),
  })
}

// ---------- 燃尽图 ----------

export function useBurndown(slug: string, sprintId: number | null | undefined) {
  return useQuery({
    queryKey: qk.burndown(slug, sprintId ?? -1),
    queryFn: () => api<Burndown>(`${t(slug)}/sprints/${sprintId}/burndown`),
    enabled: !!slug && sprintId != null,
  })
}

// ---------- Epic / 路线图 ----------

export function useRoadmap(slug: string, key: string) {
  return useQuery({
    queryKey: qk.roadmap(slug, key),
    queryFn: () => api<Roadmap>(`${t(slug)}/projects/${key}/roadmap`),
    enabled: !!slug && !!key,
  })
}

/** 项目总进度：看板拖动只刷新看板缓存，所以每次进入页面都重新取。 */
export function useProjectProgress(slug: string, key: string) {
  return useQuery({
    queryKey: qk.progress(slug, key),
    queryFn: () => api<ProjectProgress>(`${t(slug)}/projects/${key}/progress`),
    enabled: !!slug && !!key,
    refetchOnMount: 'always',
  })
}

/** 迭代完成情况：已结束的读关闭时保存的结果，其余读当前任务。 */
export function useSprintResult(slug: string, sprintId: number) {
  return useQuery({
    queryKey: qk.sprintResult(slug, sprintId),
    queryFn: () => api<SprintResult>(`${t(slug)}/sprints/${sprintId}/result`),
    enabled: !!slug,
    refetchOnMount: 'always',
  })
}

export function useEpics(slug: string, key: string) {
  return useQuery({
    queryKey: qk.epics(slug, key),
    queryFn: () => api<Epic[]>(`${t(slug)}/projects/${key}/epics`),
    enabled: !!slug && !!key,
  })
}

export function useCreateEpic(slug: string, key: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateEpicInput) =>
      api<Epic>(`${t(slug)}/projects/${key}/epics`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

export function useUpdateEpic(slug: string, key: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateEpicInput & { id: number }) =>
      api<Epic>(`${t(slug)}/projects/${key}/epics/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

/** 删除 Epic：其下任务不删除，仅解除关联。 */
export function useDeleteEpic(slug: string, key: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      api(`${t(slug)}/projects/${key}/epics/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

// ---------- 评论 / 变更历史 ----------

export function useComments(slug: string, taskId: number | null | undefined) {
  return useQuery({
    queryKey: qk.comments(slug, taskId ?? -1),
    queryFn: () => api<Comment[]>(`${t(slug)}/tasks/${taskId}/comments`),
    enabled: !!slug && taskId != null,
  })
}

export function useCreateComment(slug: string, taskId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: string) =>
      api<Comment>(`${t(slug)}/tasks/${taskId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.comments(slug, taskId) }),
  })
}

// ---------- 子任务 ----------

export function useSubtasks(slug: string, taskId: number | null | undefined) {
  return useQuery({
    queryKey: qk.subtasks(slug, taskId ?? -1),
    queryFn: () => api<Subtask[]>(`${t(slug)}/tasks/${taskId}/subtasks`),
    enabled: !!slug && taskId != null,
  })
}

export function useCreateSubtask(slug: string, taskId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (title: string) =>
      api<Subtask>(`${t(slug)}/tasks/${taskId}/subtasks`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      }),
    // 子任务变化会影响列表/看板角标与活动时间线 → 全 slug 失效
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

/** PATCH 子任务：勾选/改名/拖拽排序（rank 传相邻锚点 id，后端算中点）/详情字段 */
export function useUpdateSubtask(slug: string, _taskId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: {
      id: number
      done?: boolean
      title?: string
      rank?: { afterId?: number; beforeId?: number }
      /** 三态：不传不改；null 置空；字符串更新 */
      description?: string | null
      assigneeId?: number | null
      /** yyyy-MM-dd；null 置空 */
      dueDate?: string | null
    }) =>
      api<Subtask>(`${t(slug)}/subtasks/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

export function useDeleteSubtask(slug: string, _taskId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api(`${t(slug)}/subtasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

/** 子任务图片附件（与记录图片同模式：meta 列表 + fetch+blob 取字节） */
export function useSubtaskImages(slug: string, subtaskId: number | null) {
  return useQuery({
    queryKey: qk.subtaskImages(slug, subtaskId ?? -1),
    queryFn: () => api<SubtaskImageMeta[]>(`${t(slug)}/subtasks/${subtaskId}/images`),
    enabled: !!slug && subtaskId != null && subtaskId > 0,
  })
}

export async function uploadSubtaskImage(slug: string, subtaskId: number, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`/api/t/${slug}/subtasks/${subtaskId}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getAccessToken()}` },
    body: form,
  })
  if (!res.ok) throw new Error(`upload failed: ${res.status}`)
}

export async function fetchSubtaskImageUrl(slug: string, imageId: number): Promise<string> {
  const res = await fetch(`/api/t/${slug}/subtask-images/${imageId}`, {
    headers: { Authorization: `Bearer ${getAccessToken()}` },
  })
  if (!res.ok) throw new Error(`image fetch failed: ${res.status}`)
  return URL.createObjectURL(await res.blob())
}

/** 删除单个子任务附件（传错不必删整个子任务） */
export function useDeleteSubtaskImage(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (imageId: number) =>
      api(`${t(slug)}/subtask-images/${imageId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

// ---------- 项目删除 ----------

/** 删除项目（仅 ADMIN）：级联删除项目下全部任务/Sprint/Epic/评论/历史。 */
export function useDeleteProject(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => api(`${t(slug)}/projects/${key}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

export function useActivities(slug: string, taskId: number | null | undefined) {
  return useQuery({
    queryKey: qk.activities(slug, taskId ?? -1),
    queryFn: () => api<Activity[]>(`${t(slug)}/tasks/${taskId}/activities`),
    enabled: !!slug && taskId != null,
  })
}

// ---------- 邀请 / 成员 ----------

export function useCreateInvite(slug: string) {
  return useMutation({
    mutationFn: (input: CreateInviteInput) =>
      api<Invite>(`${t(slug)}/invites`, { method: 'POST', body: JSON.stringify(input) }),
  })
}

export function useMembers(slug: string) {
  return useQuery({
    queryKey: qk.members(slug),
    queryFn: () => api<Member[]>(`${t(slug)}/members`),
    enabled: !!slug,
  })
}

/** 移出租户成员（仅 ADMIN）：DELETE /api/t/{slug}/members/{userId}。
 *  409 code：CANNOT_REMOVE_SELF / LAST_ADMIN。被移出者未完成任务转未指派，故失效整租户缓存。 */
export function useRemoveMember(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: number) => api<void>(`${t(slug)}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [slug] }),
  })
}

/** 改成员角色（仅 ADMIN）；成功后刷新成员列表与本人权限 */
export function useChangeMemberRole(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: Role }) =>
      api<Member>(`${t(slug)}/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ role }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.members(slug) })
      qc.invalidateQueries({ queryKey: qk.myTenants })
    },
  })
}

/** 成员权限：管理员为“成员”开放的操作（仅 ADMIN 可读写） */
export function useMemberPermissions(slug: string, enabled = true) {
  return useQuery({
    queryKey: qk.memberPermissions(slug),
    enabled,
    queryFn: () => api<{ permissions: MemberPermission[] }>(`${t(slug)}/member-permissions`),
  })
}

export function useUpdateMemberPermissions(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (permissions: MemberPermission[]) =>
      api<{ permissions: MemberPermission[] }>(`${t(slug)}/member-permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      }),
    // 勾选立即生效（乐观更新），失败时恢复原样
    onMutate: async (permissions) => {
      await qc.cancelQueries({ queryKey: qk.memberPermissions(slug) })
      const previous = qc.getQueryData<{ permissions: MemberPermission[] }>(qk.memberPermissions(slug))
      qc.setQueryData(qk.memberPermissions(slug), { permissions })
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(qk.memberPermissions(slug), ctx.previous)
    },
    onSuccess: (data) => qc.setQueryData(qk.memberPermissions(slug), data),
  })
}

/** 改租户名（仅 ADMIN）；成功后刷新 /api/me/tenants 让顶栏租户名同步 */
export function useRenameTenant(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) =>
      api<{ slug: string; name: string }>(`${t(slug)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.myTenants }),
  })
}

// ---------- PAT ----------

export function useTokens() {
  return useQuery({
    queryKey: qk.myTokens,
    queryFn: () => api<ApiToken[]>('/api/me/tokens'),
  })
}

export function useCreateToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateTokenInput) =>
      api<CreatedApiToken>('/api/me/tokens', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.myTokens }),
  })
}

export function useRevokeToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/me/tokens/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.myTokens }),
  })
}

// ---------- 记录模块 ----------

export function useRecords(slug: string, key: string) {
  return useQuery({
    queryKey: qk.records(slug, key),
    queryFn: () => api<Task[]>(`${t(slug)}/projects/${key}/records`),
    enabled: !!slug && !!key,
  })
}

/** 到期未关闭的提醒：30s 轮询，非空即在右上角弹框（手动关闭前一直弹） */
export function useDueRecords(slug: string) {
  return useQuery({
    queryKey: qk.dueRecords(slug),
    queryFn: () => api<DueRecord[]>(`${t(slug)}/records/due`),
    enabled: !!slug,
    refetchInterval: 30_000,
  })
}

export function useDismissReminder(slug: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (taskId: number) =>
      api(`${t(slug)}/records/${taskId}/dismiss`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.dueRecords(slug) })
      qc.invalidateQueries({ queryKey: [slug, 'projects'] })
    },
  })
}

export function useTaskImages(slug: string, taskId: number | null) {
  return useQuery({
    queryKey: qk.taskImages(slug, taskId ?? -1),
    queryFn: () => api<TaskImageMeta[]>(`${t(slug)}/tasks/${taskId}/images`),
    enabled: !!slug && taskId != null,
  })
}

/** 图片上传（multipart，不走 api() 的 JSON 封装） */
export async function uploadTaskImage(slug: string, taskId: number, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`/api/t/${slug}/tasks/${taskId}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getAccessToken()}` },
    body: form,
  })
  if (!res.ok) throw new Error(`upload failed: ${res.status}`)
}

/** 图片字节流 → object URL（带鉴权头，img src 用不了 Authorization，故走 fetch+blob） */
export async function fetchImageUrl(slug: string, imageId: number): Promise<string> {
  const res = await fetch(`/api/t/${slug}/images/${imageId}`, {
    headers: { Authorization: `Bearer ${getAccessToken()}` },
  })
  if (!res.ok) throw new Error(`image fetch failed: ${res.status}`)
  return URL.createObjectURL(await res.blob())
}

// ---------- 操作日志 ----------

export const AUDIT_PAGE_SIZE = 50

/** 操作日志：最新在前，按 id 往前翻页。projectKey 为空 = 全部。 */
export function useAuditLogs(slug: string, projectKey: string, enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: qk.auditLogs(slug, projectKey),
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(AUDIT_PAGE_SIZE) })
      if (projectKey) params.set('project', projectKey)
      if (pageParam != null) params.set('before', String(pageParam))
      return api<AuditLog[]>(`${t(slug)}/audit-logs?${params}`)
    },
    getNextPageParam: (last) => (last.length < AUDIT_PAGE_SIZE ? null : last[last.length - 1].id),
  })
}
