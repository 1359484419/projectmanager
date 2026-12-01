import type { Translations } from '../i18n'

/** 评论作者/变更历史操作人：姓名 → 没有操作人（自动轮转等）显示「系统」→ 查不到姓名才退回编号。 */
export function personName(
  name: string | null | undefined,
  id: number | null,
  t: Pick<Translations, 'systemActor' | 'userN'>,
): string {
  if (name) return name
  return id == null ? t.systemActor : t.userN(id)
}
