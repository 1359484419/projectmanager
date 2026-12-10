// 全链路冒烟（plan Task 26）：
// 注册（随机 slug）→ 建项目 → Backlog 建 3 任务 → 核对自动排期 → 任务移入当前 Sprint
// → 看板拖到 DONE → Dashboard 计数正确 → 报表燃尽图 SVG 存在 → All Sprints 出现该 Sprint。
// 选择器对齐 UI 重刷后的高保真设计稿 DOM（docs/design/mock/markup.html）与 i18n/zh.ts 的中文文案。
import { expect, test, type Page } from '@playwright/test'

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`
const slug = `smoke-${runId}`.slice(0, 32)
const email = `smoke-${runId}@example.com`
const password = 'secret123'
const PROJECT_KEY = 'SMK'

// points 走 0.5-5 小数估点（0.5 步进）；总和保持 6，使 donePct = 3/6 = 50% 断言不变
const TASKS = [
  { title: '冒烟任务一', points: '3' },
  { title: '冒烟任务二', points: '2.5' },
  { title: '冒烟任务三', points: '0.5' },
]

async function nav(page: Page, label: string) {
  // 侧边栏导航项可能带计数 badge（如 "Backlog 3"），按前缀匹配
  await page.getByRole('link', { name: new RegExp(`^${label}`) }).click()
}

test('注册到报表全链路冒烟', async ({ page }) => {
  // ---------- 1. 注册（随机 slug） ----------
  await page.goto('/login')
  await page.getByText('注册', { exact: true }).click()
  await page.getByPlaceholder('张三').fill('冒烟用户')
  await page.getByPlaceholder('如 卧龙科技').fill('冒烟租户')
  await page.getByPlaceholder('acme', { exact: true }).fill(slug)
  await page.getByPlaceholder('you@acme.io').fill(email)
  await page.getByPlaceholder('••••••••').fill(password)
  await page.getByPlaceholder('再次输入密码').fill(password)
  await page.getByRole('button', { name: '创建团队' }).click()
  await page.waitForURL(`**/t/${slug}/dashboard`)
  await expect(page.getByText('还没有项目，请先创建项目')).toBeVisible()
  // 顶栏「新建」在无项目时禁用（P1：以前是死按钮）
  await expect(page.getByRole('button', { name: '新建', exact: true })).toBeDisabled()

  // ---------- 2. 空态主按钮「创建第一个项目」直接弹建项目对话框 ----------
  await page.getByRole('button', { name: '创建第一个项目' }).click()
  const projDialog = page.getByRole('dialog', { name: '新建项目' })
  await projDialog.getByLabel('项目键').fill(PROJECT_KEY)
  await projDialog.getByLabel('项目名称').fill('冒烟项目')
  await projDialog.getByRole('button', { name: '创建', exact: true }).click()
  await expect(page.getByText('项目已创建')).toBeVisible()
  await expect(page.getByRole('button', { name: '新建', exact: true })).toBeEnabled()

  // ---------- 3. Backlog 建 3 任务 ----------
  await nav(page, '待办')

  // 估点校验：points=6 超出 0.5-5 范围被前端拒绝（toast 提示 + 不创建）
  await page.getByLabel('任务标题').fill('非法估点任务')
  await page.getByLabel('天数').fill('6')
  await page.getByRole('button', { name: '添加', exact: true }).click()
  await expect(page.getByText('单任务估算天数 0.5-5，过大请拆分').first()).toBeVisible()
  await expect(page.getByText('非法估点任务')).toHaveCount(0)

  // points=0.5 成功（冒烟任务三即 0.5，见 TASKS）
  for (const t of TASKS) {
    await page.getByLabel('任务标题').fill(t.title)
    await page.getByLabel('天数').fill(t.points)
    await page.getByRole('button', { name: '添加', exact: true }).click()
    await expect(page.getByText(t.title)).toBeVisible()
  }

  // ---------- 4. 新项目已自动开始迭代 1，并排好未来 6 个月 ----------
  await nav(page, '所有迭代')
  await expect(page.getByText('迭代 1', { exact: true })).toBeVisible()
  await expect(page.getByText('进行中', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('迭代 13', { exact: true })).toBeVisible()
  // 已有进行中的迭代时，启动别的迭代会提示「请先关闭」且启动键禁用（P1）
  await page.getByRole('button', { name: '启动', exact: true }).first().click()
  const startDialog = page.getByRole('dialog', { name: '启动该迭代？' })
  await expect(startDialog.getByText('已有进行中的迭代「迭代 1」')).toBeVisible()
  await expect(startDialog.getByRole('button', { name: '启动', exact: true })).toBeDisabled()
  await startDialog.getByRole('button', { name: '取消' }).click()

  // ---------- 5. Backlog 三任务移入当前 Sprint ----------
  await nav(page, '待办')
  for (let i = 0; i < TASKS.length; i++) {
    // 每次移走一个后 backlog 重新渲染，始终操作第一行的「移入迭代」按钮
    const moveBtn = page.getByLabel(/^移入迭代（/).first()
    await expect(moveBtn).toBeVisible()
    await moveBtn.click()
    // 移入后该任务从 backlog 消失
    await expect(page.getByLabel(/^移入迭代（/)).toHaveCount(TASKS.length - 1 - i)
  }
  await expect(page.getByText('待办列表是空的', { exact: false })).toBeVisible()

  // ---------- 6. 看板拖「冒烟任务一」到 DONE ----------
  await nav(page, '看板')
  await expect(page.getByRole('heading', { name: '看板' })).toBeVisible()
  await expect(page.getByText('迭代 1')).toBeVisible()
  const card = page.getByText('冒烟任务一')
  await expect(card).toBeVisible()
  const cardBox = (await card.boundingBox())!
  const doneHeader = page.getByText('已完成', { exact: true })
  const doneBox = (await doneHeader.boundingBox())!

  const patchDone = page.waitForResponse(
    (res) => res.url().includes('/api/t/') && res.url().includes('/tasks/')
      && res.request().method() === 'PATCH' && res.ok(),
  )
  await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2)
  await page.mouse.down()
  // dnd-kit PointerSensor distance=4：分步移动触发拖拽
  await page.mouse.move(cardBox.x + cardBox.width / 2 + 20, cardBox.y + cardBox.height / 2, { steps: 5 })
  await page.mouse.move(doneBox.x + doneBox.width / 2, doneBox.y + 100, { steps: 15 })
  await page.mouse.up()
  await patchDone

  // ---------- 7. Dashboard 计数正确 ----------
  await nav(page, '概览')
  await expect(page.getByText(/剩余/)).toBeVisible()
  // API 真值校验：TODO=2, DONE=1；donePct = 3/6 = 50%
  const dashboard = await page.evaluate(async (args) => {
    const res = await fetch(`/api/t/${args.slug}/projects/${args.key}/dashboard`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` },
    })
    return res.json()
  }, { slug, key: PROJECT_KEY })
  expect(dashboard.counts.TODO).toBe(2)
  expect(dashboard.counts.IN_PROGRESS).toBe(0)
  expect(dashboard.counts.COMPLETED).toBe(0)
  expect(dashboard.counts.DONE).toBe(1)
  expect(dashboard.donePct).toBe(50)
  // UI：已完成分组里能看到任务一
  const doneGroup = page.locator('section').filter({ has: page.getByText('已完成', { exact: true }) })
  await expect(doneGroup.getByText('冒烟任务一')).toBeVisible()

  // ---------- 8. 报表燃尽图 SVG 存在 ----------
  await nav(page, '报表')
  await expect(page.getByRole('img', { name: '燃尽图' })).toBeVisible({ timeout: 15_000 })

  // ---------- 9. All Sprints 出现该 Sprint（含任务） ----------
  await nav(page, '所有迭代')
  await expect(page.getByText('迭代 1', { exact: true })).toBeVisible()
  await expect(page.getByText('冒烟任务二')).toBeVisible()

  // ---------- 10. 路线图：项目总进度 ----------
  await nav(page, '路线图')
  const progress = page.getByTestId('project-progress')
  await expect(progress.getByText('33%')).toBeVisible()
  await expect(progress.getByText('已完成 1 / 3 个任务')).toBeVisible()
  // 进度条每一段都必须真的有颜色（不能是透明）
  for (const status of ['DONE', 'TODO']) {
    await expect(progress.locator(`[role=progressbar] [data-status=${status}]`))
      .not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  }
  await page.screenshot({ path: 'test-results/roadmap-before-close.png' })

  // ---------- 11. 关闭迭代 1：未完成的全部移到迭代 2，且迭代 2 自动开始 ----------
  await nav(page, '所有迭代')
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('dialog', { name: '关闭该迭代？' }).getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.getByText('迭代已关闭')).toBeVisible()
  await expect(page.getByText('迭代 2', { exact: true })).toBeVisible()
  await expect(page.getByText('冒烟任务二')).toBeVisible()
  await expect(page.getByText('冒烟任务一')).toHaveCount(0)

  // ---------- 12. 历史：仍能看到当时的 3 个任务 ----------
  await page.getByRole('tab', { name: /^历史/ }).click()
  await page.getByText('迭代 1', { exact: true }).click()
  await expect(page.getByText('完成 1 / 3（33%）')).toBeVisible()
  await expect(page.getByText('移到后续迭代 2 个')).toBeVisible()
  await expect(page.getByText('→ 迭代 2')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/sprint-history.png' })

  await nav(page, '路线图')
  await page.getByTestId('sprint-strip').getByRole('button', { name: /^迭代 1 / }).click()
  await expect(page.getByText('完成 1 / 3（33%）')).toBeVisible()
  await page.screenshot({ path: 'test-results/roadmap-after-close.png' })

  // ---------- 评论和变更历史直接显示姓名，不显示「用户 #id」 ----------
  await nav(page, '看板')
  await page.getByText('冒烟任务二').click()
  await page.getByLabel('评论内容').fill('这是一条评论')
  await page.getByLabel('评论内容').press('Enter')
  await expect(page.getByText('这是一条评论', { exact: true })).toBeVisible()
  const drawer = page.getByRole('dialog', { name: /^任务详情/ })
  await expect(drawer.locator('span', { hasText: /^冒烟用户$/ })).toBeVisible()
  await expect(drawer.getByText(/用户 #/)).toHaveCount(0)
  await page.screenshot({ path: 'test-results/comment-author.png' })
  await drawer.getByText('变更历史', { exact: true }).click()
  await expect(drawer.getByText(/创建了任务/)).toBeVisible()
  await expect(drawer.locator(':not(option):not(select)', { hasText: /^冒烟用户/ }).last()).toBeVisible()
  await expect(drawer.getByText(/用户 #/)).toHaveCount(0)
  await page.screenshot({ path: 'test-results/activity-actor.png' })
  await drawer.getByLabel('关闭').click()

  // ---------- 看板里新建任务：默认当前迭代，也可以改；不在看板上时说明去了哪里 ----------
  const todoColumn = page.locator('[data-column=TODO]')
  const taskDialog = page.getByRole('dialog', { name: '新建任务' })
  const target = taskDialog.getByLabel('挂载到')
  const createFromDialog = async (title: string) => {
    await taskDialog.getByPlaceholder('任务标题').fill(title)
    await taskDialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(taskDialog).toHaveCount(0)
  }
  await todoColumn.getByRole('button', { name: '新建任务', exact: true }).click()
  await expect(target.locator('option:checked')).toHaveText('迭代 2（当前）')
  await page.screenshot({ path: 'test-results/board-create.png' })
  await createFromDialog('看板新建任务')
  await expect(page.getByText('已创建 SMK-4', { exact: true })).toBeVisible()
  await expect(todoColumn.getByText('看板新建任务')).toBeVisible()
  // 改选后面的迭代
  await todoColumn.getByRole('button', { name: '新建任务', exact: true }).click()
  const later = await target.locator('option', { hasText: /^迭代 3（/ }).getAttribute('value')
  await target.selectOption(later!)
  await createFromDialog('放到下个迭代的任务')
  await expect(page.getByText('已创建 SMK-5，放在「迭代 3」')).toBeVisible()
  // 在看板页点顶栏「新建」也默认当前迭代；改选「待办」要尊重用户的选择
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await expect(target.locator('option:checked')).toHaveText('迭代 2（当前）')
  await target.selectOption('')
  await taskDialog.locator('select', { hasText: '未分配' }).selectOption({ label: '冒烟用户' })
  await createFromDialog('放到待办的任务')
  await expect(page.getByText('已创建 SMK-6，放在「待办」')).toBeVisible()
  await expect(page.locator('[data-column]').getByText(/放到(下个迭代|待办)的任务/)).toHaveCount(0)
  // 其他页面仍默认「待办」
  await nav(page, '待办')
  const assignedRow = page.locator('.task-row', { hasText: '放到待办的任务' })
  await expect(assignedRow).toBeVisible()
  // 待办列表要看得到指派给谁
  await expect(assignedRow.getByText('冒烟用户', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/backlog-assignee.png' })
  await expect(page.getByText('放到下个迭代的任务')).toHaveCount(0)
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await expect(target.locator('option:checked')).toHaveText('待办')
  await taskDialog.getByRole('button', { name: '取消' }).click()

  // ---------- 12.5 操作日志：迭代的开始、关闭都写明操作人；迭代卡片写明来源 ----------
  await nav(page, '所有迭代')
  await expect(page.getByTestId('sprint-creator').first()).toHaveText('自动排期')
  await nav(page, '操作日志')
  const auditRows = page.getByTestId('audit-row')
  await expect(auditRows.filter({ hasText: '关闭了迭代「迭代 1」，2 个未完成任务移到「迭代 2」' })
    .getByText('冒烟用户', { exact: true })).toBeVisible()
  await expect(auditRows.filter({ hasText: '开始了迭代「迭代 2」' })).toHaveCount(1)
  await expect(auditRows.filter({ hasText: '新建了项目' })).toHaveCount(1)
  await page.screenshot({ path: 'test-results/audit-log.png' })

  // ---------- 13. 帮助：左侧展开章节列表，正文和截图都能加载 ----------
  await page.getByRole('button', { name: '帮助', exact: true }).click()
  await page.locator('#side-help-list').getByRole('link', { name: '新建任务', exact: true }).click()
  await page.waitForURL(`**/t/${slug}/help/create-task`)
  await expect(page.getByRole('heading', { name: '新建任务', level: 1 })).toBeVisible()
  const helpImages = page.locator('.help-guide img')
  await expect(helpImages).toHaveCount(2)
  for (const img of await helpImages.all()) {
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  }
  // 换章节后回到页面顶部；未知章节回到第一章
  await page.getByRole('link', { name: '更新任务进度 →' }).click()
  await expect(page.getByRole('heading', { name: '更新任务进度', level: 1 })).toBeInViewport()
  await page.goto(`/t/${slug}/help/not-exist`)
  await page.waitForURL(`**/t/${slug}/help/intro`)
  await expect(page.getByRole('heading', { name: '跬步是什么', level: 1 })).toBeVisible()
})
