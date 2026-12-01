// 哪些任务卡展开了子任务。拖拽页面把它放在页面层：列内卡片和拖动浮层共用，高度一致，浮层才不会偏离鼠标。
import { useState } from 'react'

export interface OpenSteps {
  isOpen: (taskId: number) => boolean
  toggle: (taskId: number) => void
}

export function useOpenSteps(): OpenSteps {
  const [ids, setIds] = useState<ReadonlySet<number>>(new Set())
  return {
    isOpen: (id) => ids.has(id),
    toggle: (id) =>
      setIds((prev) => {
        const next = new Set(prev)
        if (!next.delete(id)) next.add(id)
        return next
      }),
  }
}
