// 单测：看板里新建任务——默认放进当前迭代；新任务不会出现在看板上时要说明去了哪里。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardPlacement, targetSprintValue } from '../../src/utils/createTask.ts'

test('targetSprintValue: 看板默认当前迭代，其他页面默认待办', () => {
  assert.equal(targetSprintValue(null, true, 3), '3')
  assert.equal(targetSprintValue(null, false, 3), '')
})

test('targetSprintValue: 迭代还没加载或没有当前迭代时为待办，加载后自动变为当前迭代', () => {
  assert.equal(targetSprintValue(null, true, undefined), '')
  assert.equal(targetSprintValue(null, true, 3), '3')
})

test('targetSprintValue: 用户选过就以用户为准，包括主动选「待办」', () => {
  assert.equal(targetSprintValue('5', true, 3), '5')
  assert.equal(targetSprintValue('', true, 3), '')
  assert.equal(targetSprintValue('5', false, 3), '5')
})

test('boardPlacement: 区分看得到、在别处、被负责人筛选隐藏', () => {
  assert.equal(boardPlacement({ sprintId: 3, assigneeId: null }, 3, 'me', 1), 'visible')
  assert.equal(boardPlacement({ sprintId: 3, assigneeId: 2 }, 3, 'all', 1), 'visible')
  assert.equal(boardPlacement({ sprintId: 5, assigneeId: 1 }, 3, 'all', 1), 'elsewhere')
  assert.equal(boardPlacement({ sprintId: null, assigneeId: null }, 3, 'me', 1), 'elsewhere')
  assert.equal(boardPlacement({ sprintId: 3, assigneeId: 2 }, 3, 'me', 1), 'filtered')
  // 正在看某位同事时，未指派的新任务也会被隐藏
  assert.equal(boardPlacement({ sprintId: 3, assigneeId: null }, 3, 2, 1), 'filtered')
})
