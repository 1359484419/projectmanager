// Dashboard：当前 ACTIVE Sprint 四状态概览（只读）。
// 数据：GET /api/t/{slug}/projects/{key}/dashboard（useDashboard）。
// 项目选择：?project=KEY 查询参数，缺省取项目列表第一个。
// 点任务卡打开 TaskDrawer 查看/编辑详情。
// 视觉真源：docs/design/mock/markup.html DASHBOARD 节 + logic.jsx donutSvg。
import { apiErrorMessage } from '../api/errors'
import { useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useDashboard, useProjects } from '../api/hooks'
import type { Dashboard as DashboardData, TaskBrief, TaskStatus } from '../api/types'
import AssigneeFilterCompact from '../components/AssigneeFilterCompact'
import TaskCard from '../components/TaskCard'
import TaskDrawer from '../components/TaskDrawer'
import NoProjectEmpty from '../components/NoProjectEmpty'
import CreateSprintDialog from '../components/CreateSprintDialog'
import { useTenantAdmin } from '../state/useTenantAdmin'
import { Icon } from '../components/icons'
import { btnPrimary, pageTitleStyle, statusColor, statusLabel } from '../components/ui'
import { useT } from '../i18n'
import { taskMatchesFilter, useAssigneeFilter, type AssigneeFilter } from '../state/assigneeFilter'
import { resolveProjectKey, useSelectedProjectKey } from '../state/selectedProject'

const STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'COMPLETED', 'DONE']

/** 状态色点（8px 圆） */
function Dot({ status }: { status: TaskStatus }) {
  return (
    <span
      style={{
        width: 8,
        height: 8,
        borderRadius: '50%',
        background: statusColor(status),
        flex: 'none',
      }}
    />
  )
}

/** 完成度 donut（74px，R=30，stroke 7，算法同 logic.jsx donutSvg） */
function Donut({ pct }: { pct: number }) {
  const t = useT()
  const clamped = Math.max(0, Math.min(100, pct))
  const R = 30
  const C = 2 * Math.PI * R
  const off = C * (1 - clamped / 100)
  return (
    <div style={{ position: 'relative', width: 74, height: 74, flex: 'none' }}>
      <svg
        viewBox="0 0 74 74"
        width={74}
        height={74}
        style={{ display: 'block' }}
        role="img"
        aria-label={t.completionPct(clamped)}
      >
        <circle cx="37" cy="37" r={R} fill="none" stroke="var(--card-2)" strokeWidth={7} />
        <circle
          cx="37"
          cy="37"
          r={R}
          fill="none"
          stroke="var(--done)"
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={off}
          transform="rotate(-90 37 37)"
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          lineHeight: 1,
        }}
      >
        <b style={{ fontSize: 18 }}>{clamped}%</b>
        <span style={{ fontSize: 9.5, color: 'var(--faint)', marginTop: 2 }}>{t.done}</span>
      </div>
    </div>
  )
}

/** 统计卡行：完成度 donut + Sprint 信息卡 + 四状态计数卡 */
function StatsRow({ data }: { data: DashboardData }) {
  const t = useT()
  const sprint = data.sprint
  return (
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 22 }}>
      <div
        style={{
          flex: 1,
          minWidth: 230,
          background: 'var(--card)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '16px 18px',
          display: 'flex',
          alignItems: 'center',
          gap: 18,
        }}
      >
        <Donut pct={data.donePct} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 12, color: 'var(--dim)' }}>{t.currentSprintLabel}</span>
          <span style={{ fontSize: 16, fontWeight: 650 }}>{sprint?.name}</span>
          {sprint && (
            <span style={{ fontSize: 12, color: 'var(--dim)' }}>
              {t.remaining}{' '}
              <b style={{ color: 'var(--comp)', fontFamily: 'var(--font-mono)' }}>
                {sprint.daysLeft}
              </b>{' '}
              {t.daysUntil(sprint.endDate)}
            </span>
          )}
        </div>
      </div>
      {STATUSES.map((s) => (
        <div
          key={s}
          style={{
            width: 150,
            background: 'var(--card)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 9,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Dot status={s} />
            <span style={{ fontSize: 12, color: 'var(--dim)' }}>{statusLabel(t)[s]}</span>
          </div>
          <span
            style={{
              fontSize: 26,
              fontWeight: 700,
              fontFamily: 'var(--font-mono)',
              lineHeight: 1,
            }}
          >
            {data.counts[s] ?? 0}
          </span>
        </div>
      ))}
    </div>
  )
}

/** 负责人筛选后的派生视图：groups 过滤、counts 重数、donePct 按 points 同口径重算 */
function applyAssigneeFilter(data: DashboardData, filter: AssigneeFilter): DashboardData {
  if (filter === 'all' || data.sprint == null) return data
  const groups = {} as Record<TaskStatus, TaskBrief[]>
  const counts = {} as Record<TaskStatus, number>
  for (const s of STATUSES) {
    groups[s] = (data.groups[s] ?? []).filter((t) => taskMatchesFilter(t.assigneeId, filter))
    counts[s] = groups[s].length
  }
  const sum = (list: TaskBrief[]) => list.reduce((acc, t) => acc + (t.points ?? 0), 0)
  const total = STATUSES.reduce((acc, s) => acc + sum(groups[s]), 0)
  const donePct = total > 0 ? Math.round((sum(groups.DONE) / total) * 100) : 0
  return { ...data, groups, counts, donePct }
}

/** 四状态分组列表（点行开抽屉） */
function StatusGroups({
  data,
  projectKey,
  unassignedTag,
  onOpen,
}: {
  data: DashboardData
  projectKey: string
  unassignedTag?: boolean
  onOpen: (task: TaskBrief) => void
}) {
  const t = useT()
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
        gap: 16,
        alignItems: 'start',
      }}
    >
      {STATUSES.map((s) => {
        const tasks = data.groups[s] ?? []
        return (
          <section
            key={s}
            style={{
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              overflow: 'hidden',
            }}
          >
            <header
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '11px 14px',
                borderBottom: '1px solid var(--border-soft)',
              }}
            >
              <Dot status={s} />
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>{statusLabel(t)[s]}</span>
              <span
                style={{ fontSize: 11, color: 'var(--faint)', fontFamily: 'var(--font-mono)' }}
              >
                {tasks.length}
              </span>
            </header>
            <div style={{ padding: 5 }}>
              {tasks.length === 0 ? (
                <div
                  style={{
                    padding: 14,
                    textAlign: 'center',
                    fontSize: 12,
                    color: 'var(--faint)',
                  }}
                >
                  {t.noData}
                </div>
              ) : (
                tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    projectKey={projectKey}
                    variant="row"
                    showStatus={false}
                    unassignedTag={unassignedTag}
                    onClick={onOpen}
                  />
                ))
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/** loading 骨架：统计卡行 + 两块分组占位（.sk 见 styles.css） */
function DashboardSkeleton() {
  return (
    <>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 22 }}>
        <div className="sk" style={{ flex: 1, minWidth: 230, height: 106, borderRadius: 12 }} />
        {STATUSES.map((s) => (
          <div key={s} className="sk" style={{ width: 150, height: 106, borderRadius: 12 }} />
        ))}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 16,
        }}
      >
        <div className="sk" style={{ height: 180, borderRadius: 12 }} />
        <div className="sk" style={{ height: 180, borderRadius: 12 }} />
      </div>
    </>
  )
}

/** 页面容器 + 标题行（含负责人筛选与刷新按钮） */
function Page({
  onRefresh,
  filterBar,
  children,
}: {
  onRefresh?: () => void
  filterBar?: React.ReactNode
  children: React.ReactNode
}) {
  const t = useT()
  return (
    <div className="page-scroll" style={{ flex: 1, overflowY: 'auto', padding: '20px 24px 40px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <h1 style={pageTitleStyle}>{t.dashboardTitle}</h1>
        <span style={{ flex: 1 }} />
        {filterBar}
        {onRefresh && (
          <Icon
            name="refresh"
            size={15}
            title={t.refresh}
            onClick={onRefresh}
            style={{ color: 'var(--dim)', cursor: 'pointer' }}
          />
        )}
      </div>
      {children}
    </div>
  )
}

export default function Dashboard() {
  const { slug = '' } = useParams<{ slug: string }>()
  const [searchParams] = useSearchParams()
  const projects = useProjects(slug)
  // ?project=KEY 深链优先 → 顶栏切换器选中的项目 → 第一个项目
  const storedProjectKey = useSelectedProjectKey(slug)
  const projectKey = resolveProjectKey(searchParams.get('project'), storedProjectKey, projects.data)
  const dashboard = useDashboard(slug, projectKey)
  const [assigneeFilter] = useAssigneeFilter()
  const t = useT()
  const { can } = useTenantAdmin(slug)
  const [drawerTask, setDrawerTask] = useState<TaskBrief | null>(null)
  // 「去创建迭代」直接弹新建迭代对话框（以前跳到无法建迭代的规划页）
  const [createSprintOpen, setCreateSprintOpen] = useState(false)

  const filtered = useMemo(
    () => (dashboard.data ? applyAssigneeFilter(dashboard.data, assigneeFilter) : undefined),
    [dashboard.data, assigneeFilter],
  )

  if (projects.isLoading || (projectKey && dashboard.isLoading)) {
    return (
      <Page>
        <DashboardSkeleton />
      </Page>
    )
  }
  if (projects.isError) {
    return (
      <Page>
        <p style={{ fontSize: 13, color: 'var(--over)' }}>
          {t.projectListLoadFailed(apiErrorMessage(projects.error, t))}
        </p>
      </Page>
    )
  }
  if (!projectKey) {
    return (
      <Page>
        <NoProjectEmpty slug={slug} />
      </Page>
    )
  }
  if (dashboard.isError) {
    return (
      <Page>
        <p style={{ fontSize: 13, color: 'var(--over)' }}>
          {t.dashboardLoadFailed(apiErrorMessage(dashboard.error, t))}
        </p>
      </Page>
    )
  }

  const data = filtered
  return (
    <Page
      onRefresh={() => void dashboard.refetch()}
      filterBar={<AssigneeFilterCompact slug={slug} />}
    >
      {!data || data.sprint == null ? (
        <div
          style={{
            border: '1px dashed var(--border-strong)',
            borderRadius: 12,
            padding: '48px 24px',
            textAlign: 'center',
            color: 'var(--dim)',
          }}
        >
          <p style={{ fontSize: 13, marginBottom: 14 }}>{t.noActiveSprint}</p>
          {can('SPRINT_CREATE') ? (
            <button type="button" className="btn-primary" style={btnPrimary} onClick={() => setCreateSprintOpen(true)}>
              {t.goCreateSprint}
            </button>
          ) : (
            <p style={{ fontSize: 12.5, color: 'var(--faint)' }}>{t.askAdminForSprint}</p>
          )}
        </div>
      ) : (
        <>
          <StatsRow data={data} />
          <StatusGroups
            data={data}
            projectKey={projectKey}
            unassignedTag={assigneeFilter === 'me'}
            onOpen={setDrawerTask}
          />
        </>
      )}
      {drawerTask && (
        <TaskDrawer
          slug={slug}
          projectKey={projectKey}
          task={drawerTask}
          onClose={() => setDrawerTask(null)}
        />
      )}
      {createSprintOpen && (
        <CreateSprintDialog slug={slug} projectKey={projectKey} onClose={() => setCreateSprintOpen(false)} />
      )}
    </Page>
  )
}
