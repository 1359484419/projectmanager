// 帮助章节清单（顺序即左侧列表与上一章/下一章的顺序）。
// 正文：chapters/<id>.html；截图：public/help/；标题：i18n 的 helpSections。三处由 tests/unit/help-guide.test.ts 核对。
export const HELP_SECTIONS = [
  'intro',
  'login',
  'interface',
  'create-task',
  'update-progress',
  'task-detail',
  'sprints',
  'progress',
  'assistant',
  'admin',
  'faq',
] as const

export type HelpSection = (typeof HELP_SECTIONS)[number]

export function isHelpSection(id: string | undefined): id is HelpSection {
  return (HELP_SECTIONS as readonly string[]).includes(id ?? '')
}

export function helpNeighbors(id: HelpSection): { prev?: HelpSection; next?: HelpSection } {
  const i = HELP_SECTIONS.indexOf(id)
  return { prev: HELP_SECTIONS[i - 1], next: HELP_SECTIONS[i + 1] }
}
