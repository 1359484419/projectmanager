// 单测：自动排期后的前端展示规则（未来 6 个月约 13 个迭代，不能挤满规划页/报表）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bizToday, donePercent, planWindow, reportSprints, splitSprints, upcomingSprints,
} from '../../src/utils/sprints.ts'

const s = (id: number, status: 'ACTIVE' | 'PLANNED' | 'CLOSED', startDate: string, endDate: string) =>
  ({ id, status, startDate, endDate })
const today = '2026-11-30'
const list = [
  s(9, 'PLANNED', '2027-01-04', '2027-01-17'),
  s(1, 'CLOSED', '2026-11-01', '2026-11-14'),
  s(3, 'ACTIVE', '2026-11-24', '2026-12-07'),
  s(5, 'PLANNED', '2026-12-08', '2026-12-21'),
  s(2, 'CLOSED', '2026-11-15', '2026-11-23'),
  s(7, 'PLANNED', '2026-12-22', '2027-01-03'),
  s(4, 'PLANNED', '2026-08-05', '2026-08-18'), // 早已过期却没启动
]
const ids = (xs: { id: number }[]) => xs.map((x) => x.id)

test('upcomingSprints: 升序，排除早已过期的计划迭代', () => {
  assert.deepEqual(ids(upcomingSprints(list, today)), [5, 7, 9])
  assert.deepEqual(upcomingSprints(undefined, today), [])
})

test('planWindow: 默认当前 + 后两个，可展开全部', () => {
  const w = planWindow(list, today, false)
  assert.deepEqual([ids(w.visible), w.hidden], [[3, 5, 7], 1])
  const all = planWindow(list, today, true)
  assert.deepEqual([ids(all.visible), all.hidden], [[3, 5, 7, 9], 0])
})

test('splitSprints: 当前与未来在前，历史新的在前，过期计划不丢失', () => {
  const r = splitSprints(list, today)
  assert.deepEqual(ids(r.upcoming), [3, 5, 7, 9, 4])
  assert.deepEqual(ids(r.history), [2, 1])
})

test('reportSprints: 不列未开始的；全都没开始时退回全部', () => {
  assert.deepEqual(ids(reportSprints(list)), [3, 2, 1])
  assert.deepEqual(ids(reportSprints([list[0], list[3]])), [9, 5])
})

test('donePercent: 边界', () => {
  assert.equal(donePercent(0, 0), 0)
  assert.equal(donePercent(12, 45), 27)
  assert.equal(donePercent(299, 300), 99)
  assert.equal(donePercent(5, 5), 100)
})

test('bizToday: 按上海时区取日期', () => {
  assert.equal(bizToday(new Date('2026-11-29T16:30:00Z')), '2026-11-30')
})
