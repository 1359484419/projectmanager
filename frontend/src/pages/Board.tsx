// Sprint 看板：TODO / IN_PROGRESS / COMPLETED / DONE 四列，dnd-kit 拖拽改状态（乐观更新，失败回滚）
// 视觉真源：docs/design/mock/markup.html（BOARD 节）+ logic.jsx（boardColumns 列样式）
import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useQueryClient } from '@tanstack/react-query'
import { api, currentUserId } from '../api/client'
import { qk, useBoard, useMembers, useProjects, useSprints } from '../api/hooks'
import type { Board as BoardData, TaskBrief, TaskStatus } from '../api/types'
import CreateTaskDialog from '../components/CreateTaskDialog'
import { Icon } from '../components/icons'
import TaskCard, { Avatar } from '../components/TaskCard'
import TaskDrawer from '../components/TaskDrawer'
import NoProjectEmpty from '../components/NoProjectEmpty'
import { useIsMobile } from '../hooks/useMediaQuery'
import { STATUS_VAR, btnPrimary, statusLabel, useToast } from '../components/ui'
import { useOpenSteps, type OpenSteps } from '../state/openSteps'
import { taskMatchesFilter, useAssigneeFilter } from '../state/assigneeFilter'
import { resolveProjectKey, useSelectedProjectKey } from '../state/selectedProject'
import { useT } from '../i18n'

// 设计稿列定义：色点用状态 CSS 变量（var(--todo)/--prog/--comp/--done）
const COLUMNS: { status: TaskStatus; dot: string }[] = (
  ['TODO', 'IN_PROGRESS', 'COMPLETED', 'DONE'] as TaskStatus[]
).map((status) => ({
  status,
  dot: `var(--${STATUS_VAR[status]})`,
}))

const EMPTY_COLUMNS: Record<TaskStatus, TaskBrief[]> = {
  TODO: [],
  IN_PROGRESS: [],
  COMPLETED: [],
  DONE: [],
}

function DraggableCard({
  task,
  projectKey,
  unassignedTag,
  steps,
  onOpen,
}: {
  task: TaskBrief
  projectKey?: string
  unassignedTag?: boolean
  steps: OpenSteps
  onOpen: (task: TaskBrief) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  })
  const stepsOpen = steps.isOpen(task.id)
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      // 展开后允许上下滑动（清单里不能拖拽，否则手指按在清单上没有反应）；横向仍可拖拽
      style={{ opacity: isDragging ? 0.35 : 1, touchAction: stepsOpen ? 'pan-y' : 'none', cursor: 'grab' }}
    >
      {/* PointerSensor distance=4：原地点击不会触发拖拽，click 正常冒泡开抽屉 */}
      <TaskCard
        task={task}
        projectKey={projectKey}
        showStatus={false}
        unassignedTag={unassignedTag}
        stepsOpen={stepsOpen}
        onToggleSteps={() => steps.toggle(task.id)}
        onClick={onOpen}
      />
    </div>
  )
}

/** 顶部成员筛选行：「全部」胶囊 + 每成员 Avatar（自己排最前，点自己 = 只看我的）+ 任务数徽标 */
function AssigneeFilterRow({
  slug,
  columns,
}: {
  slug: string
  columns: Record<TaskStatus, TaskBrief[]>
}) {
  const members = useMembers(slug)
  const [filter, setFilter] = useAssigneeFilter()
  const me = currentUserId()
  const t = useT()

  const all = useMemo(() => Object.values(columns).flat(), [columns])
  // 自己排最前：「只看我的」即点自己头像
  const sorted = useMemo(() => {
    const list = members.data ?? []
    return [...list].sort((a, b) => Number(b.userId === me) - Number(a.userId === me))
  }, [members.data, me])

  if (sorted.length === 0) return null

  const allOn = filter === 'all'
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '0 20px 12px',
        flexWrap: 'wrap',
        flex: 'none',
      }}
    >
      <span
        role="button"
        aria-pressed={allOn}
        onClick={() => setFilter('all')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 12px',
          borderRadius: 20,
          fontSize: 12,
          cursor: 'pointer',
          border: `1px solid ${allOn ? 'var(--accent)' : 'var(--border)'}`,
          background: allOn ? 'var(--accent)' : 'var(--card)',
          color: allOn ? '#fff' : 'var(--dim)',
          fontWeight: allOn ? 600 : 450,
          transition: '.1s',
        }}
      >
        {t.allMembers}
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{all.length}</span>
      </span>
      {sorted.map((m) => {
        const isMe = m.userId === me
        const on = isMe ? filter === 'me' : filter === m.userId
        const count = all.filter((t) => t.assigneeId === m.userId).length
        return (
          <span
            key={m.userId}
            role="button"
            aria-pressed={on}
            title={isMe ? t.onlyMe(m.displayName) : m.displayName}
            onClick={() => setFilter(isMe ? 'me' : m.userId)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer',
              flex: 'none',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                borderRadius: '50%',
                padding: 2,
                boxShadow: on ? '0 0 0 2px var(--accent)' : 'none',
                transition: 'box-shadow .1s',
              }}
            >
              <Avatar name={m.displayName} size={24} />
            </span>
            <span
              style={{
                fontSize: 11,
                fontFamily: 'var(--font-mono)',
                color: on ? 'var(--accent)' : 'var(--faint)',
                background: on ? 'var(--accent-soft)' : 'var(--card-2)',
                borderRadius: 20,
                padding: '1px 7px',
              }}
            >
              {count}
            </span>
          </span>
        )
      })}
      {filter === 'me' && (
        <span style={{ fontSize: 11, color: 'var(--faint)' }}>{t.onlyMeWithUnassigned}</span>
      )}
    </div>
  )
}

function Column({
  status,
  label,
  dot,
  tasks,
  projectKey,
  unassignedTag,
  steps,
  onOpen,
  onCreate,
}: {
  status: TaskStatus
  label: string
  dot: string
  tasks: TaskBrief[]
  projectKey?: string
  unassignedTag?: boolean
  steps: OpenSteps
  onOpen: (task: TaskBrief) => void
  /** 传入时在列头下显示「新建任务」（新任务都从待办开始，只有待办列有） */
  onCreate?: () => void
}) {
  const t = useT()
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <div
      ref={setNodeRef}
      data-column={status}
      style={{
        flex: 1,
        minWidth: 240,
        display: 'flex',
        flexDirection: 'column',
        background: isOver ? 'var(--accent-soft)' : 'var(--panel)',
        border: `1px solid ${isOver ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 12,
        padding: '12px 10px 8px',
        minHeight: 0,
        transition: 'background .12s, border-color .12s',
      }}
    >
      {/* 列头：色点 + 中文名 + mono 计数胶囊 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '2px 4px 10px',
          flex: 'none',
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: dot }} />
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{label}</span>
        <span
          style={{
            fontSize: 11,
            color: 'var(--faint)',
            fontFamily: 'var(--font-mono)',
            background: 'var(--card-2)',
            borderRadius: 20,
            padding: '1px 7px',
          }}
        >
          {tasks.length}
        </span>
      </div>
      {onCreate && (
        <button
          type="button"
          onClick={onCreate}
          style={{
            flex: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            height: 32,
            margin: '0 1px 8px',
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--card)',
            color: 'var(--dim)',
            fontSize: 12.5,
            cursor: 'pointer',
          }}
        >
          <Icon name="plus" size={14} />
          {t.createTaskTitle}
        </button>
      )}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: '1px 1px 4px',
        }}
      >
        {tasks.map((task) => (
          <DraggableCard
            key={task.id}
            task={task}
            projectKey={projectKey}
            unassignedTag={unassignedTag}
            steps={steps}
            onOpen={onOpen}
          />
        ))}
        {tasks.length === 0 && (
          <div
            style={{
              border: '1.5px dashed var(--border-strong)',
              borderRadius: 9,
              minHeight: 64,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 12,
              color: 'var(--faint)',
            }}
          >
            {t.dropHere}
          </div>
        )}
      </div>
    </div>
  )
}

/** 看板骨架屏：四列 + 每列若干 .sk 卡片占位 */
function BoardSkeleton() {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        gap: 14,
        padding: '0 20px 20px',
        overflowX: 'auto',
      }}
    >
      {COLUMNS.map((col, i) => (
        <div
          key={col.status}
          style={{
            flex: 1,
            minWidth: 240,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '12px 10px 8px',
          }}
        >
          <div className="sk" style={{ height: 14, width: 90, marginBottom: 4 }} />
          {Array.from({ length: 3 - (i % 2) }).map((_, j) => (
            <div key={j} className="sk" style={{ height: 96, borderRadius: 10 }} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** 页面头部：标题 + Sprint 信息 + 右侧提示（设计稿 BOARD 头） */
function BoardHeader({ sub }: { sub?: React.ReactNode }) {
  const t = useT()
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '16px 20px 12px',
        flex: 'none',
      }}
    >
      <h1 style={{ fontSize: 16, fontWeight: 650, margin: 0, whiteSpace: 'nowrap' }}>{t.board}</h1>
      {sub}
      <span style={{ flex: 1 }} />
      <span className="hide-mobile" style={{ fontSize: 12, color: 'var(--faint)' }}>{t.boardDragHint}</span>
    </div>
  )
}

/** 空态/异常提示块（无活跃 Sprint / 加载失败），可带 CTA */
function EmptyHint({ text, cta }: { text: string; cta?: React.ReactNode }) {
  return (
    <div style={{ padding: '8px 20px' }}>
      <div
        style={{
          border: '1.5px dashed var(--border-strong)',
          borderRadius: 12,
          minHeight: 120,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 13,
          color: 'var(--faint)',
          padding: 20,
          textAlign: 'center',
        }}
      >
        {text}
        {cta}
      </div>
    </div>
  )
}

/** 移动端：四列改为状态 tab + 单列（拖拽换列在手机上不可用，改状态走抽屉的状态下拉） */
function StatusTabs({
  value,
  onChange,
  columns,
}: {
  value: TaskStatus
  onChange: (s: TaskStatus) => void
  columns: Record<TaskStatus, TaskBrief[]>
}) {
  const t = useT()
  return (
    <div role="tablist" style={{ display: 'flex', gap: 4, padding: '0 16px 10px', flex: 'none', overflowX: 'auto' }}>
      {COLUMNS.map((col) => {
        const on = col.status === value
        return (
          <button
            key={col.status}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => onChange(col.status)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 30,
              padding: '0 10px',
              borderRadius: 7,
              border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`,
              background: on ? 'var(--accent-soft)' : 'var(--card)',
              color: on ? 'var(--text)' : 'var(--dim)',
              fontSize: 12,
              fontWeight: on ? 600 : 450,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flex: 'none',
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: col.dot }} />
            {statusLabel(t)[col.status]}
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--faint)' }}>
              {(columns[col.status] ?? []).length}
            </span>
          </button>
        )
      })}
    </div>
  )
}


export default function Board() {
  const { slug = '' } = useParams<{ slug: string }>()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const toast = useToast()
  const t = useT()

  const projectsQuery = useProjects(slug)
  const projects = projectsQuery.data ?? []
  // ?project=KEY 深链优先 → 顶栏切换器选中的项目 → 第一个项目
  const storedProjectKey = useSelectedProjectKey(slug)
  const projectKey = resolveProjectKey(searchParams.get('project'), storedProjectKey, projects)

  const sprintsQuery = useSprints(slug, projectKey)
  const activeSprint = sprintsQuery.data?.find((s) => s.status === 'ACTIVE') ?? null

  const boardQuery = useBoard(slug, activeSprint?.id)
  const boardKey = useMemo(
    () => qk.board(slug, activeSprint?.id ?? -1),
    [slug, activeSprint?.id],
  )
  const columns = boardQuery.data?.columns ?? EMPTY_COLUMNS

  // 成员筛选：作用于四列卡片（乐观更新仍写原始缓存，过滤只在渲染层）
  const [assigneeFilter] = useAssigneeFilter()
  const filteredColumns = useMemo(() => {
    const next = {} as Record<TaskStatus, TaskBrief[]>
    for (const { status } of COLUMNS) {
      next[status] = (columns[status] ?? []).filter((t) =>
        taskMatchesFilter(t.assigneeId, assigneeFilter),
      )
    }
    return next
  }, [columns, assigneeFilter])

  const [activeTask, setActiveTask] = useState<TaskBrief | null>(null)
  const [drawerTask, setDrawerTask] = useState<TaskBrief | null>(null)
  const [creating, setCreating] = useState(false)
  const steps = useOpenSteps()
  const isMobile = useIsMobile()
  const [mobileStatus, setMobileStatus] = useState<TaskStatus>('TODO')
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  )

  function handleDragStart(event: DragStartEvent) {
    const task = event.active.data.current?.task as TaskBrief | undefined
    setActiveTask(task ?? null)
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveTask(null)
    const { active, over } = event
    if (!over) return
    const task = active.data.current?.task as TaskBrief | undefined
    const toStatus = over.id as TaskStatus
    if (!task || task.status === toStatus) return

    // 乐观更新：先改本地缓存，PATCH 失败回滚
    await queryClient.cancelQueries({ queryKey: boardKey })
    const previous = queryClient.getQueryData<BoardData>(boardKey)
    queryClient.setQueryData<BoardData>(boardKey, (old) => {
      if (!old) return old
      const next: Record<TaskStatus, TaskBrief[]> = {
        TODO: old.columns.TODO.filter((t) => t.id !== task.id),
        IN_PROGRESS: old.columns.IN_PROGRESS.filter((t) => t.id !== task.id),
        COMPLETED: old.columns.COMPLETED.filter((t) => t.id !== task.id),
        DONE: old.columns.DONE.filter((t) => t.id !== task.id),
      }
      next[toStatus] = [...next[toStatus], { ...task, status: toStatus }]
      return { ...old, columns: next }
    })
    const displayId = projectKey ? `${projectKey}-${task.seq}` : `#${task.seq}`
    try {
      await api(`/api/t/${slug}/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: toStatus }),
      })
      // 成功后同步服务端真值（含 done_at 等衍生变化）
      queryClient.invalidateQueries({ queryKey: boardKey })
      toast.show(`${displayId} → ${statusLabel(t)[toStatus]}`)
    } catch {
      // 失败回滚
      if (previous) queryClient.setQueryData(boardKey, previous)
      else queryClient.invalidateQueries({ queryKey: boardKey })
      toast.show(t.statusUpdateFailed(displayId), 'info')
    }
  }

  // ---- 前置分支：加载 / 无项目 / 无活跃 Sprint ----
  if (projectsQuery.isLoading || sprintsQuery.isLoading) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        <BoardHeader sub={<span className="sk" style={{ width: 120, height: 12, display: 'inline-block' }} />} />
        <BoardSkeleton />
      </div>
    )
  }
  if (!projectKey) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto' }}>
        <BoardHeader />
        <div style={{ padding: '8px 20px' }}>
          <NoProjectEmpty slug={slug} />
        </div>
      </div>
    )
  }
  if (!activeSprint) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        <BoardHeader />
        <EmptyHint
          text={t.noActiveSprintBoard(projectKey)}
          cta={
            <Link to={`/t/${slug}/sprints`} style={{ ...btnPrimary, textDecoration: 'none' }}>
              {t.goToAllSprints}
            </Link>
          }
        />
      </div>
    )
  }

  // 剩余天数用后端权威值（BizTime/Asia-Shanghai 口径，与 Dashboard 一致）；board 未到位时暂缺
  const left = boardQuery.data?.daysLeft

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <BoardHeader
        sub={
          <span style={{ fontSize: 12, color: 'var(--dim)' }}>
            {activeSprint.name}
            {left != null && (
              <>
                {' · ' + t.daysLeft + ' '}
                <b style={{ color: 'var(--comp)' }}>{left}</b>{' ' + t.days}
              </>
            )}
          </span>
        }
      />
      {boardQuery.isLoading ? (
        <BoardSkeleton />
      ) : boardQuery.isError ? (
        <EmptyHint text={t.boardLoadFailed} />
      ) : (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <AssigneeFilterRow slug={slug} columns={columns} />
          {isMobile && <StatusTabs value={mobileStatus} onChange={setMobileStatus} columns={filteredColumns} />}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              gap: 14,
              padding: isMobile ? '0 16px 16px' : '0 20px 20px',
              overflowX: 'auto',
            }}
          >
            {(isMobile ? COLUMNS.filter((c) => c.status === mobileStatus) : COLUMNS).map((col) => (
              <Column
                key={col.status}
                status={col.status}
                label={statusLabel(t)[col.status]}
                dot={col.dot}
                tasks={filteredColumns[col.status] ?? []}
                projectKey={projectKey}
                unassignedTag={assigneeFilter === 'me'}
                steps={steps}
                onOpen={setDrawerTask}
                onCreate={col.status === 'TODO' ? () => setCreating(true) : undefined}
              />
            ))}
          </div>
          <DragOverlay>
            {activeTask ? (
              <TaskCard
                task={activeTask}
                projectKey={projectKey}
                showStatus={false}
                stepsOpen={steps.isOpen(activeTask.id)}
                style={{ boxShadow: 'var(--shadow)', transform: 'rotate(2deg)' }}
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
      {creating && (
        <CreateTaskDialog
          slug={slug}
          projectKey={projectKey}
          fromBoard
          onClose={() => setCreating(false)}
        />
      )}
      {drawerTask && (
        <TaskDrawer
          slug={slug}
          projectKey={projectKey}
          task={drawerTask}
          onClose={() => setDrawerTask(null)}
        />
      )}
    </div>
  )
}
