import type { SyntheticEvent } from 'react'

const stop = (e: SyntheticEvent) => e.stopPropagation()

/** 任务卡整体可点击、可拖拽：卡片里的按钮用它拦住冒泡，避免变成「打开详情」或「开始拖拽」。
 *  不拦键盘：⌘/Ctrl+K、⌘/Ctrl+J 监听在 window 上，拦了就失效 */
export const stopCardEvents = {
  onClick: stop,
  onPointerDown: stop,
  onTouchStart: stop,
}
