// 单测：卡片摘要规则（有子任务看「下一步」，没有子任务看描述）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardSummary } from '../../src/utils/subtasks.ts'

test('有没做完的子任务：只显示下一步，不显示描述', () => {
  assert.deepEqual(
    cardSummary({ description: '很长的描述', subtaskDone: 1, subtaskTotal: 3, nextSubtask: ' 打电话 ' }),
    { kind: 'next', text: '打电话' },
  )
})

test('子任务全部做完', () => {
  assert.deepEqual(
    cardSummary({ description: '描述', subtaskDone: 2, subtaskTotal: 2, nextSubtask: null }),
    { kind: 'allDone' },
  )
})

test('没有子任务：显示描述；描述为空则什么都不显示', () => {
  assert.deepEqual(cardSummary({ description: ' 描述 ', subtaskDone: 0, subtaskTotal: 0 }), {
    kind: 'description',
    text: '描述',
  })
  assert.equal(cardSummary({ description: '  ', subtaskTotal: 0 }), null)
  assert.equal(cardSummary({}), null)
})

test('响应没带下一步（旧接口）：退回描述，不误报全部完成', () => {
  assert.deepEqual(cardSummary({ description: '描述', subtaskDone: 1, subtaskTotal: 3 }), {
    kind: 'description',
    text: '描述',
  })
})

test('待验收、已完成的任务不显示下一步', () => {
  for (const status of ['COMPLETED', 'DONE']) {
    assert.deepEqual(
      cardSummary({ status, description: '描述', subtaskDone: 1, subtaskTotal: 3, nextSubtask: '打电话' }),
      { kind: 'description', text: '描述' },
    )
  }
  assert.equal(
    cardSummary({ status: 'IN_PROGRESS', subtaskDone: 1, subtaskTotal: 3, nextSubtask: '打电话' })?.kind,
    'next',
  )
})
