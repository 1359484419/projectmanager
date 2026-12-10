// Sprint 规划：左 Backlog 拖入右侧 Sprint，成员容量条（超载红斜纹）+ 容量行内编辑
// 视觉真源：docs/design/mock/markup.html PLANNING 节 + logic.jsx memberLoad()
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  useBacklog,
  useCapacity,
  useProjects,
  useSetCapacity,
  useSprints,
  useUpdateTask,
} from '../api/hooks'
import type { SprintWithTasks, Task, TaskBrief } from '../api/types'
import TaskCard from '../components/TaskCard'
import TaskDrawer from '../components/TaskDrawer'
import CapacityBar from '../components/CapacityBar'
import NoProjectEmpty from '../components/NoProjectEmpty'
import CreateSprintDialog from '../components/CreateSprintDialog'
import { useTenantAdmin } from '../state/useTenantAdmin'
import { currentUserId } from '../api/client'
import { useIsMobile } from '../hooks/useMediaQuery'
import { Icon } from '../components/icons'
import { SelectWrap, btnPrimary, btnSecondary, cardStyle, pageTitleStyle, selStyle, useToast } from '../components/ui'
import { resolveProjectKey, setSelectedProjectKey, useSelectedProjectKey } from '../state/selectedProject'
import { fmtPoints } from '../utils/points'
import { bizToday, planWindow } from '../utils/sprints'
import { useOpenSteps, type OpenSteps } from '../state/openSteps'
import { useT } from '../i18n'

const BACKLOG_ZONE = 'backlog'
const sprintZone = (id: number) => `sprint-${id}`

function toBrief(t: Task): TaskBrief {
  return {
    id: t.id,
    seq: t.seq,
    type: t.type,
    title: t.title,
    status: t.status,
    points: t.points,
    assigneeId: t.assigneeId,
    assigneeName: t.assigneeName,
    // 不带 description：待办接口返回全文，左侧简表只看标题和「下一步」
    subtaskDone: t.subtaskDone,
    subtaskTotal: t.subtaskTotal,
    nextSubtask: t.nextSubtask,
  }
}

// ---------------- 样式常量（PLANNING 节） ----------------

/** 面板卡片：card 底 + 圆角 12 + 纵向弹性布局 */
const panelStyle: CSSProperties = {
  ...cardStyle,
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'hidden',
}

/** 面板头（12px 14px + soft 分隔线） */
const panelHeadStyle: CSSProperties = {
  padding: '12px 14px',
  borderBottom: '1px solid var(--border-soft)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flex: 'none',
}

const emptyHintStyle: CSSProperties = {
  fontSize: 12.5,
  color: 'var(--faint)',
  padding: '18px 0',
  textAlign: 'center',
}

/** 38px 任务行骨架（mock hint-size 100%,38px） */
function RowSkeletons({ count = 5 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="sk" style={{ height: 38, margin: '0 0 4px' }} />
      ))}
    </>
  )
}

/** 可拖拽的任务行（原地点击开抽屉，移动超过 4px 才触发拖拽） */
function DraggableTask({
  task,
  projectKey,
  steps,
  onOpen,
}: {
  task: TaskBrief
  projectKey?: string
  steps: OpenSteps
  onOpen: (task: TaskBrief) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `task-${task.id}`,
    data: { taskId: task.id },
  })
  const stepsOpen = steps.isOpen(task.id)
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      // 展开后允许上下滑动（清单里不能拖拽，否则手指按在清单上没有反应）；横向仍可拖拽
      style={{ opacity: isDragging ? 0.4 : 1, cursor: 'grab', touchAction: stepsOpen ? 'pan-y' : 'none' }}
    >
      <TaskCard
        task={task}
        projectKey={projectKey}
        variant="row"
        showStatus={false}
        stepsOpen={stepsOpen}
        onToggleSteps={() => steps.toggle(task.id)}
        onClick={onOpen}
      />
    </div>
  )
}

/** 成员容量卡（每人 assigned/capacity，行内编辑 override） */
function SprintCapacity({ slug, sprintId, title }: { slug: string; sprintId: number; title: string }) {
  const t = useT()
  // 管理员能改所有人；成员在开放了“修改自己的容量”时只能改自己
  const { isAdmin, can } = useTenantAdmin(slug)
  const me = currentUserId()
  const editable = (userId: number) => isAdmin || (userId === me && can('CAPACITY_SELF'))
  const { data: entries, isLoading, isError } = useCapacity(slug, sprintId)
  const setCapacity = useSetCapacity(slug, sprintId)
  const toast = useToast()

  let body: ReactNode
  if (isLoading) {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="sk" style={{ height: 24 }} />
        ))}
      </div>
    )
  } else if (isError) {
    body = <div style={{ fontSize: 12.5, color: 'var(--over)' }}>{t.capacityLoadFailed}</div>
  } else if (!entries || entries.length === 0) {
    body = <div style={{ fontSize: 12.5, color: 'var(--faint)' }}>{t.noCapacityData}</div>
  } else {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {entries.map((e) => (
          <CapacityBar
            key={e.userId}
            name={e.displayName}
            assigned={e.assignedPoints}
            capacity={e.capacity}
            onCapacityChange={!editable(e.userId) ? undefined : (capacity) =>
              setCapacity.mutate(
                { userId: e.userId, capacity },
                {
                  onSuccess: () => toast.show(t.capacityUpdated),
                  onError: () => toast.show(t.capacityUpdateFailed, 'info'),
                },
              )
            }
          />
        ))}
      </div>
    )
  }

  return (
    <div style={{ ...cardStyle, padding: '13px 15px', flex: 'none' }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 3 }}>{title}</div>
      <div style={{ fontSize: 12, color: 'var(--faint)', marginBottom: 12 }}>
        {t.capacityHint}
      </div>
      {body}
    </div>
  )
}

/** 右侧单个 Sprint：任务面板（可放置目标）+ 成员容量卡 */
function SprintSection({
  slug,
  sprint,
  projectKey,
  showSprintName,
  onMoveToBacklog,
  onOpenTask,
}: {
  slug: string
  sprint: SprintWithTasks
  projectKey?: string
  /** 多个 Sprint 时容量卡标题带 Sprint 名 */
  showSprintName: boolean
  onMoveToBacklog: (taskId: number) => void
  onOpenTask: (task: TaskBrief) => void
}) {
  const t = useT()
  const { setNodeRef, isOver } = useDroppable({ id: sprintZone(sprint.id) })
  const totalPoints = sprint.tasks.reduce((sum, t) => sum + (t.points ?? 0), 0)
  const active = sprint.status === 'ACTIVE'

  return (
    <>
      <section
        ref={setNodeRef}
        style={{
          ...panelStyle,
          // 不用 flex:1：多成员时容量卡很高，会把任务面板压缩到 0（回归 bug）
          flex: 'none',
          minHeight: 150,
          maxHeight: 360,
          background: isOver ? 'var(--accent-soft)' : 'var(--card)',
          borderColor: isOver ? 'var(--accent)' : 'var(--border)',
          transition: 'background .12s, border-color .12s',
        }}
      >
        <div style={panelHeadStyle}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: active ? 'var(--prog)' : 'var(--todo)',
              animation: active ? 'pulse 1.6s infinite' : undefined,
              flex: 'none',
            }}
          />
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>{sprint.name}</span>
          <span style={{ fontSize: 11, color: 'var(--faint)', fontFamily: 'var(--font-mono)' }}>
            {fmtPoints(totalPoints)} {t.ptsUnit}
          </span>
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 11, color: 'var(--faint)', fontFamily: 'var(--font-mono)' }}>
            {sprint.startDate} ~ {sprint.endDate}
          </span>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 6 }}>
          {sprint.tasks.length === 0 ? (
            <div style={emptyHintStyle}>{t.dragFromBacklog}</div>
          ) : (
            sprint.tasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                projectKey={projectKey}
                variant="row"
                showStatus={false}
                onClick={onOpenTask}
                trailing={
                  <button
                    className="hover-accent"
                    title={t.moveBackBacklog}
                    aria-label={t.moveBackBacklogAria(`${projectKey}-${task.seq}`)}
                    onClick={() => onMoveToBacklog(task.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      height: 26,
                      padding: '0 9px',
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                      background: 'transparent',
                      color: 'var(--dim)',
                      fontSize: 11.5,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flex: 'none',
                      transition: '.1s',
                    }}
                  >
                    <Icon name="arrowRight" size={12} style={{ transform: 'rotate(180deg)', display: 'flex' }} />
                    {t.moveBack}
                  </button>
                }
              />
            ))
          )}
        </div>
      </section>
      <SprintCapacity
        slug={slug}
        sprintId={sprint.id}
        title={showSprintName ? t.memberCapacity(sprint.name) : t.memberCapacityShort}
      />
    </>
  )
}

export default function Planning() {
  const { slug = '' } = useParams<{ slug: string }>()
  const { data: projects, isLoading: projectsLoading } = useProjects(slug)
  // 与顶栏项目切换器共享的选中项目（localStorage 按租户记忆）
  const storedProjectKey = useSelectedProjectKey(slug)
  const key = resolveProjectKey(null, storedProjectKey, projects)

  const { data: backlog, isLoading: backlogLoading } = useBacklog(slug, key)
  // 记录（RECORD）不参与迭代规划
  const planBacklog = backlog?.filter((tk) => tk.type !== 'RECORD')
  const { data: sprints, isLoading: sprintsLoading } = useSprints(slug, key, true)
  const updateTask = useUpdateTask(slug)
  const toast = useToast()
  const t = useT()
  const { can } = useTenantAdmin(slug)

  const [activeTask, setActiveTask] = useState<TaskBrief | null>(null)
  const [drawerTask, setDrawerTask] = useState<TaskBrief | null>(null)
  const [createSprintOpen, setCreateSprintOpen] = useState(false)
  const steps = useOpenSteps()
  // 移动端：左右两栏改为上下堆叠，整页滚动
  const isMobile = useIsMobile()
  const gridStyle: CSSProperties = isMobile
    ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 16, padding: '0 16px 20px', overflowY: 'auto' }
    : { flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, padding: '0 24px 20px' }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  // 规划目标：默认当前 + 后两个迭代；自动排期有约 13 个，其余点按钮展开
  const [showAllSprints, setShowAllSprints] = useState(false)
  const { visible: planSprints, hidden: hiddenSprints } = useMemo(
    () => planWindow((sprints ?? []) as SprintWithTasks[], bizToday(), showAllSprints),
    [sprints, showAllSprints],
  )

  const backlogBriefs = useMemo(() => (planBacklog ?? []).map(toBrief), [planBacklog])

  const { setNodeRef: setBacklogRef, isOver: overBacklog } = useDroppable({ id: BACKLOG_ZONE })

  function handleDragStart(event: DragStartEvent) {
    const taskId = event.active.data.current?.taskId as number | undefined
    setActiveTask(backlogBriefs.find((t) => t.id === taskId) ?? null)
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveTask(null)
    const taskId = event.active.data.current?.taskId as number | undefined
    const overId = event.over?.id
    if (taskId == null || overId == null) return
    if (typeof overId === 'string' && overId.startsWith('sprint-')) {
      const sprintId = Number(overId.slice('sprint-'.length))
      updateTask.mutate(
        { id: taskId, sprintId },
        {
          onSuccess: () => toast.show(t.movedToSprintPlanning),
          onError: () => toast.show(t.moveFailedPlanning, 'info'),
        },
      )
    }
  }

  function moveToBacklog(taskId: number) {
    updateTask.mutate(
      { id: taskId, sprintId: null },
      {
        onSuccess: () => toast.show(t.movedToBacklog),
        onError: () => toast.show(t.moveFailedPlanning, 'info'),
      },
    )
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <div
        style={{
          padding: isMobile ? '16px 16px 12px' : '20px 24px 12px',
          flex: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <h1 style={pageTitleStyle}>{t.sprintPlanning}</h1>
        {projects && projects.length > 0 && (
          <SelectWrap chevronTop={9} style={{ width: 200, maxWidth: '55vw' }}>
            <select value={key} onChange={(e) => setSelectedProjectKey(slug, e.target.value)} style={selStyle}>
              {projects.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.key} · {p.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        )}
      </div>

      {projectsLoading ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 16,
            padding: '0 24px 20px',
          }}
        >
          <div className="sk" style={{ borderRadius: 12 }} />
          <div className="sk" style={{ borderRadius: 12 }} />
        </div>
      ) : !projects || projects.length === 0 ? (
        <div style={{ padding: '0 24px 24px' }}>
          <NoProjectEmpty slug={slug} />
        </div>
      ) : (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div style={gridStyle}>
            {/* 左：Backlog 简表（可放置：拖回 Backlog） */}
            <section
              ref={setBacklogRef}
              style={{
                ...panelStyle,
                ...(isMobile ? { flex: 'none', maxHeight: 320 } : {}),
                background: overBacklog ? 'var(--accent-soft)' : 'var(--card)',
                borderColor: overBacklog ? 'var(--accent)' : 'var(--border)',
                transition: 'background .12s, border-color .12s',
              }}
            >
              <div style={{ ...panelHeadStyle, fontSize: 12.5, fontWeight: 600, color: 'var(--dim)' }}>
                {t.backlog}{' '}
                <span style={{ color: 'var(--faint)', fontWeight: 400 }}>
                  {planBacklog ? t.nItemsDragRight(planBacklog.length) : t.dragRight}
                </span>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: 6 }}>
                {backlogLoading ? (
                  <RowSkeletons count={5} />
                ) : backlogBriefs.length === 0 ? (
                  <div style={emptyHintStyle}>{t.backlogEmptyPlanning}</div>
                ) : (
                  backlogBriefs.map((task) => (
                    <DraggableTask
                      key={task.id}
                      task={task}
                      projectKey={key}
                      steps={steps}
                      onOpen={setDrawerTask}
                    />
                  ))
                )}
              </div>
            </section>

            {/* 右：当前 / 下个 Sprint + 成员容量（内容超高时整列滚动） */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 0, overflowY: isMobile ? 'visible' : 'auto', paddingRight: 2 }}>
              {sprintsLoading ? (
                <>
                  <div className="sk" style={{ flex: 1, borderRadius: 12 }} />
                  <div className="sk" style={{ height: 140, borderRadius: 12, flex: 'none' }} />
                </>
              ) : planSprints.length === 0 ? (
                <div style={{ ...panelStyle, justifyContent: 'center', alignItems: 'center', flex: 1, minHeight: 160, gap: 4 }}>
                  <div style={emptyHintStyle}>{t.noSprintPlanning}</div>
                  {can('SPRINT_CREATE') ? (
                    <button type="button" className="btn-primary" style={btnPrimary} onClick={() => setCreateSprintOpen(true)}>
                      <Icon name="plus" size={14} />
                      {t.createSprint}
                    </button>
                  ) : (
                    <div style={emptyHintStyle}>{t.askAdminForSprint}</div>
                  )}
                </div>
              ) : (
                planSprints.map((s) => (
                  <SprintSection
                    key={s.id}
                    slug={slug}
                    sprint={s}
                    projectKey={key}
                    showSprintName={planSprints.length > 1}
                    onMoveToBacklog={moveToBacklog}
                    onOpenTask={setDrawerTask}
                  />
                ))
              )}
              {!sprintsLoading && (hiddenSprints > 0 || showAllSprints) && (
                <button
                  type="button"
                  className="hover-card"
                  onClick={() => setShowAllSprints((v) => !v)}
                  style={{ ...btnSecondary, justifyContent: 'center', flex: 'none' }}
                >
                  {showAllSprints ? t.showFewerSprints : t.showAllSprints(hiddenSprints)}
                </button>
              )}
            </div>
          </div>

          <DragOverlay>
            {activeTask ? (
              <TaskCard
                task={activeTask}
                projectKey={key}
                variant="row"
                showStatus={false}
                stepsOpen={steps.isOpen(activeTask.id)}
                style={{
                  background: 'var(--card)',
                  border: '1px solid var(--accent)',
                  boxShadow: 'var(--shadow)',
                }}
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
      {drawerTask && (
        <TaskDrawer
          slug={slug}
          projectKey={key}
          task={drawerTask}
          onClose={() => setDrawerTask(null)}
        />
      )}
      {createSprintOpen && key && (
        <CreateSprintDialog slug={slug} projectKey={key} onClose={() => setCreateSprintOpen(false)} />
      )}
    </div>
  )
}
