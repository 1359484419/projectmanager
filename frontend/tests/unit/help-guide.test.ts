// 单测：帮助章节、正文文件、截图和中英文标题必须一一对应（缺一个就会出现空白页或坏图）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { HELP_SECTIONS, helpNeighbors, isHelpSection } from '../../src/help/sections.ts'
import zh from '../../src/i18n/zh.ts'
import en from '../../src/i18n/en.ts'

const root = new URL('../../', import.meta.url)
const chapter = (id: string) => new URL(`src/help/chapters/${id}.html`, root)

test('每个章节都有正文和中英文标题，没有多余的正文文件', () => {
  const files = readdirSync(new URL('src/help/chapters/', root)).map((f) => f.replace(/\.html$/, '')).sort()
  assert.deepEqual(files, [...HELP_SECTIONS].sort())
  for (const id of HELP_SECTIONS) {
    assert.ok(zh.helpSections[id], `zh 缺标题：${id}`)
    assert.ok(en.helpSections[id], `en 缺标题：${id}`)
  }
})

test('正文引用的截图都存在，截图都被用到，且有文字说明', () => {
  const used = new Set<string>()
  for (const id of HELP_SECTIONS) {
    const html = readFileSync(chapter(id), 'utf8')
    for (const [tag] of html.matchAll(/<img [^>]+>/g)) {
      const src = /src="\/help\/([^"]+)"/.exec(tag)?.[1]
      assert.ok(src, `${id} 的图片地址必须以 /help/ 开头：${tag}`)
      assert.ok(existsSync(new URL(`public/help/${src}`, root)), `${id} 缺图片：${src}`)
      assert.match(tag, /alt="[^"]+"/)
      used.add(src)
    }
    assert.doesNotMatch(html, /<script|\son\w+=|javascript:/i, `${id} 只能是静态内容`)
  }
  assert.deepEqual(readdirSync(new URL('public/help/', root)).sort(), [...used].sort())
})

test('上一章/下一章与未知章节', () => {
  assert.deepEqual(helpNeighbors('intro'), { prev: undefined, next: 'login' })
  assert.deepEqual(helpNeighbors('faq'), { prev: 'admin', next: undefined })
  assert.equal(isHelpSection('intro'), true)
  assert.equal(isHelpSection('nope'), false)
  assert.equal(isHelpSection(undefined), false)
})
