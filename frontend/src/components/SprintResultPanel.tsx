// 迭代完成情况：完成数 / 带到下一个迭代 / 任务明细。已结束的迭代读关闭时保存的结果，
// 之后任务改名、改状态或删除都不影响；estimated = 由操作记录补出来的旧数据。
import { apiErrorMessage } from '../api/errors'
import { useSprintResult } from '../api/hooks'
import { useT } from '../i18n'
import { donePercent } from '../utils/sprints'
import { fmtPoints } from '../utils/points'
import { SimpleProgressBar } from './ProgressBar'
import { Badge, StatusBadge, TypeIcon } from './ui'

export default function SprintResultPanel({
  slug,
  sprintId,
  projectKey,
}: {
  slug: string
  sprintId: number
  projectKey: string
}) {
  const t = useT()
  const { data, isLoading, isError, error } = useSprintResult(slug, sprintId)

  if (isLoading) return <div className="sk" style={{ height: 72, margin: 12 }} />
  if (isError || !data) {
    return (
      <div style={{ padding: 14, fontSize: 12.5, color: 'var(--type-bug)' }}>
        {t.sprintResultLoadFailed(apiErrorMessage(error, t))}
      </div>
    )
  }
  const returned = data.total - data.done - data.carried

  return (
    <div data-testid={`sprint-result-${sprintId}`} style={{ padding: '12px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>
          {t.sprintResultDone(data.done, data.total, donePercent(data.done, data.total))}
        </span>
        {data.closedAt && data.carried > 0 && (
          <span style={{ fontSize: 12, color: 'var(--dim)' }}>{t.sprintResultCarried(data.carried)}</span>
        )}
        {data.closedAt && returned > 0 && (
          <span style={{ fontSize: 12, color: 'var(--dim)' }}>{t.sprintResultReturned(returned)}</span>
        )}
        {data.estimated && (
          <span title={t.sprintResultEstimatedHint}>
            <Badge color="var(--comp)" soft="var(--comp-soft)">{t.sprintResultEstimated}</Badge>
          </span>
        )}
      </div>
      <SimpleProgressBar done={data.done} total={data.total} />
      {data.tasks.length === 0 ? (
        <div style={{ padding: '12px 0 2px', fontSize: 12.5, color: 'var(--faint)' }}>{t.noSprintTasks}</div>
      ) : (
        <div style={{ marginTop: 8 }}>
          {data.tasks.map((task) => (
            <div
              key={task.taskId}
              style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 34, fontSize: 12.5 }}
            >
              <TypeIcon type={task.type} size={14} />
              <span style={{ color: 'var(--faint)', fontFamily: 'var(--font-mono)', fontSize: 11, flex: 'none' }}>
                {projectKey}-{task.seq}
              </span>
              <span
                title={task.title}
                style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {task.title}
              </span>
              {task.movedToName && (
                <span style={{ fontSize: 11.5, color: 'var(--faint)', whiteSpace: 'nowrap' }}>→ {task.movedToName}</span>
              )}
              {task.points != null && (
                <span style={{ fontSize: 11.5, color: 'var(--dim)', fontFamily: 'var(--font-mono)' }}>
                  {fmtPoints(task.points)}
                </span>
              )}
              <StatusBadge status={task.status} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
