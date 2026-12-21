import { useEffect } from 'react'

// 저장하지 않은 편집이 있는 운영 패널의 목록. 탭 전환은 Admin 이 묻고, 새로고침·창 닫기는 여기서 브라우저가 묻는다.
const dirtyPanels = new Map<symbol, boolean>()

/** 탭을 바꾸면 사라지는 편집이 하나라도 있는가. */
export const hasUnsavedAdminEdits = () => [...dirtyPanels.values()].some(Boolean)

/** `survivesTabSwitch`: 다른 탭에 다녀와도 글이 남는 패널은 탭 전환을 막지 않고 새로고침만 막는다. */
export function useUnsavedGuard(dirty: boolean, survivesTabSwitch = false) {
  useEffect(() => {
    if (!dirty) return undefined
    const id = Symbol('unsaved-admin-panel')
    dirtyPanels.set(id, !survivesTabSwitch)
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => {
      dirtyPanels.delete(id)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, survivesTabSwitch])
}
