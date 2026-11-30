// 分段进度条：已完成 / 待验收 / 进行中 / 待办，四态颜色与看板一致（已完成始终在最左）。
import type { TaskStatus } from '../api/types'
import { statusColor, statusLabel } from './ui'
import { useT } from '../i18n'
import { donePercent } from '../utils/sprints'

/** 由完成到未开始的展示顺序 */
export const PROGRESS_ORDER: TaskStatus[] = ['DONE', 'COMPLETED', 'IN_PROGRESS', 'TODO']

export type StatusCounts = Record<TaskStatus, number>

export function StatusProgressBar({ counts, height = 8 }: { counts: StatusCounts; height?: number }) {
  const labels = statusLabel(useT())
  const total = PROGRESS_ORDER.reduce((n, s) => n + counts[s], 0)
  const pct = donePercent(counts.DONE, total)
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={PROGRESS_ORDER.map((s) => `${labels[s]} ${counts[s]}`).join(' · ')}
      style={{
        display: 'flex',
        gap: 2,
        height,
        borderRadius: height / 2,
        overflow: 'hidden',
        background: 'var(--card-2)',
      }}
    >
      {total > 0 &&
        PROGRESS_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <span
            key={s}
            data-status={s}
            title={`${labels[s]} ${counts[s]}`}
            style={{
              flex: `${counts[s]} 0 0`,
              minWidth: 3,
              background: statusColor(s),
              opacity: s === 'TODO' ? 0.35 : 1,
              transition: 'flex .2s',
            }}
          />
        ))}
    </div>
  )
}

/** 只有「完成 / 总数」两个数时用的细进度条 */
export function SimpleProgressBar({
  done,
  total,
  color = 'var(--done)',
  height = 5,
}: {
  done: number
  total: number
  color?: string
  height?: number
}) {
  const pct = donePercent(done, total)
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{ height, borderRadius: height / 2, background: 'var(--card-2)', overflow: 'hidden' }}
    >
      <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: color, borderRadius: height / 2 }} />
    </div>
  )
}
