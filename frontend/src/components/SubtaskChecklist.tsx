// 卡片内展开的步骤清单：只看标题、直接打勾。改名、排序、负责人、到期日等仍在任务详情里做。
import { apiErrorMessage } from '../api/errors'
import { useSubtasks, useUpdateSubtask } from '../api/hooks'
import type { Subtask } from '../api/types'
import { useT } from '../i18n'
import { stopCardEvents } from '../utils/cardEvents'
import { Icon, useToast } from './ui'

/** 每行各用自己的 mutation：连续勾选不同步骤不会互相锁住；提交中先显示目标状态，失败自动恢复 */
function StepRow({ slug, taskId, step }: { slug: string; taskId: number; step: Subtask }) {
  const t = useT()
  const toast = useToast()
  const update = useUpdateSubtask(slug, taskId)
  const done = update.isPending ? (update.variables.done ?? step.done) : step.done

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      // 不用 disabled：会丢键盘焦点；只拦住本行的重复提交
      aria-disabled={update.isPending}
      onClick={() => {
        if (update.isPending) return
        update.mutate(
          { id: step.id, done: !step.done },
          { onError: (err) => toast.show(apiErrorMessage(err, t), 'info') },
        )
      }}
      className="task-row"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: '4px 5px',
        border: 'none',
        borderRadius: 6,
        background: 'transparent',
        textAlign: 'left',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: 12.5,
        lineHeight: 1.45,
        color: done ? 'var(--faint)' : 'var(--text)',
      }}
    >
      <span
        style={{
          width: 14,
          height: 14,
          marginTop: 2,
          flex: 'none',
          boxSizing: 'border-box',
          borderRadius: '50%',
          border: `1.5px solid ${done ? 'var(--accent)' : 'var(--border-strong)'}`,
          background: done ? 'var(--accent)' : 'transparent',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {done && <Icon name="check" size={9} />}
      </span>
      <span
        style={{
          minWidth: 0,
          wordBreak: 'break-word',
          textDecoration: done ? 'line-through' : 'none',
        }}
      >
        {step.title}
      </span>
    </button>
  )
}

export default function SubtaskChecklist({ slug, taskId }: { slug: string; taskId: number }) {
  const t = useT()
  const subtasks = useSubtasks(slug, taskId)

  return (
    <div
      {...stopCardEvents}
      data-testid="subtask-checklist"
      style={{ display: 'flex', flexDirection: 'column', gap: 1, cursor: 'default' }}
    >
      {subtasks.isLoading && <div className="sk" style={{ height: 24 }} />}
      {subtasks.isError && (
        <span style={{ fontSize: 12, color: 'var(--over)' }}>{apiErrorMessage(subtasks.error, t)}</span>
      )}
      {(subtasks.data ?? []).map((s) => (
        <StepRow key={s.id} slug={slug} taskId={taskId} step={s} />
      ))}
    </div>
  )
}
