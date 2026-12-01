// 单测：评论作者/变更历史操作人的显示名。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personName } from '../../src/utils/personName.ts'
import zh from '../../src/i18n/zh.ts'
import en from '../../src/i18n/en.ts'

test('有姓名就直接显示姓名', () => {
  assert.equal(personName('林小禾', 1, zh), '林小禾')
})

test('没有操作人是系统自动操作，不能显示成「用户 #null」', () => {
  assert.equal(personName(null, null, zh), '系统')
  assert.equal(personName(undefined, null, en), 'System')
})

test('有 id 但查不到姓名时才退回编号', () => {
  assert.equal(personName(null, 7, zh), '用户 #7')
  assert.equal(personName('', 7, zh), '用户 #7')
})
