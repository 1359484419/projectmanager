// 路线图顶部：项目总进度（大号百分比 + 四态分段条）+ 迭代进度带（历史 ← 当前 → 未来 6 个月）。
// 百分比按任务数算，天数只作补充；「待验收」不算完成。
import { useEffect, useRef, useState } from 'react'
import type { ProjectProgress as Progress, SprintProgress } from '../api/types'
import { useT } from '../i18n'
import { donePercent } from '../utils/sprints'
import { fmtPoints } from '../utils/points'
import { PROGRESS_ORDER, SimpleProgressBar, StatusProgressBar } from './ProgressBar'
import SprintResultPanel from './SprintResultPanel'
import { cardStyle, statusColor, statusLabel } from './ui'

const sectionTitle = { fontSize: 12.5, fontWeight: 600, color: 'var(--dim)', margin: '0 0 10px' } as const

function SprintChip({ sprint, selected, onClick }: { sprint: SprintProgress; selected: boolean; onClick: () => void }) {
  const t = useT()
  const active = sprint.status === 'ACTIVE'
  const planned = sprint.status === 'PLANNED'
  const state = active ? t.sprintInProgress : planned ? t.sprintNotStarted : t.sprintEnded
  return (
    <button
      type="button"
      data-sprint-status={sprint.status}
      aria-pressed={selected}
      onClick={onClick}
      className="hover-card"
      style={{
        flex: 'none',
        width: 148,
        textAlign: 'left',
        padding: '10px 12px',
        borderRadius: 10,
        cursor: 'pointer',
        fontFamily: 'inherit',
        color: 'var(--text)',
        background: active ? 'var(--accent-soft)' : 'var(--card)',
        border: `1px ${planned ? 'dashed' : 'solid'} ${selected || active ? 'var(--accent)' : 'var(--border)'}`,
      }}
    >
      <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {sprint.name}
      </div>
      <div style={{ fontSize: 10.5, color: 'var(--faint)', fontFamily: 'var(--font-mono)', margin: '3px 0 8px' }}>
        {sprint.startDate.slice(5)} → {sprint.endDate.slice(5)}
      </div>
      <SimpleProgressBar done={sprint.done} total={sprint.total} color={active ? 'var(--accent)' : 'var(--done)'} />
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11, color: 'var(--dim)' }}>
        <span>{state}</span>
        <span style={{ fontFamily: 'var(--font-mono)' }}>
          {sprint.done}/{sprint.total}
        </span>
      </div>
    </button>
  )
}

export default function ProjectProgress({
  slug,
  projectKey,
  progress,
}: {
  slug: string
  projectKey: string
  progress: Progress
}) {
  const t = useT()
  const labels = statusLabel(t)
  const pct = donePercent(progress.done, progress.total)
  const stripRef = useRef<HTMLDivElement>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = progress.sprints.find((s) => s.id === selectedId)

  // 初次进入 / 切项目：把当前迭代滚到中间，左边能看到历史、右边能看到未来
  useEffect(() => {
    const strip = stripRef.current
    const current = strip?.querySelector<HTMLElement>('[data-sprint-status="ACTIVE"]')
    if (strip && current) {
      strip.scrollLeft = current.offsetLeft - strip.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2
    }
  }, [projectKey])

  return (
    <>
      <section data-testid="project-progress" style={{ ...cardStyle, padding: '18px 20px', marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <span style={{ fontSize: 34, fontWeight: 700, lineHeight: 1, letterSpacing: '-.02em' }}>{pct}%</span>
          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{t.progressTasksDone(progress.done, progress.total)}</span>
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 12, color: 'var(--dim)' }}>
            {t.progressPointsDone(fmtPoints(progress.donePoints), fmtPoints(progress.totalPoints))}
          </span>
        </div>
        <StatusProgressBar counts={progress.counts} height={14} />
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 12 }}>
          {PROGRESS_ORDER.map((s) => (
            <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--dim)' }}>
              <span
                aria-hidden
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 3,
                  background: statusColor(s),
                  opacity: s === 'TODO' ? 0.35 : 1,
                }}
              />
              {labels[s]}
              <b style={{ color: 'var(--text)', fontFamily: 'var(--font-mono)' }}>{progress.counts[s]}</b>
            </span>
          ))}
        </div>
      </section>

      {progress.sprints.length > 0 && (
        <section style={{ marginBottom: 22 }}>
          <h2 style={sectionTitle}>{t.progressSprints}</h2>
          <div
            ref={stripRef}
            data-testid="sprint-strip"
            style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 8 }}
          >
            {progress.sprints.map((s) => (
              <SprintChip
                key={s.id}
                sprint={s}
                selected={s.id === selectedId}
                onClick={() => setSelectedId(s.id === selectedId ? null : s.id)}
              />
            ))}
          </div>
          {selected && (
            <div style={{ ...cardStyle, marginTop: 8 }}>
              <div style={{ padding: '12px 16px 0', fontSize: 13, fontWeight: 650 }}>{selected.name}</div>
              <SprintResultPanel slug={slug} sprintId={selected.id} projectKey={projectKey} />
            </div>
          )}
        </section>
      )}
    </>
  )
}
