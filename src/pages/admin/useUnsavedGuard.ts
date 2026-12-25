import { useEffect } from 'react'
import { useLeaveGuard } from '../../hooks/useLeaveGuard'

/**
 * 저장하지 않은 편집이 있는 운영 패널. 다른 탭이나 다른 화면으로 가거나 새로고침하면 먼저 묻는다.
 * `name`: 그 폼만 닫을 때 `confirmLeave(name)` 으로 묻기 위한 이름.
 * `survivesTabSwitch`: 다른 탭에 다녀와도 글이 남는 패널은 새로고침만 막는다.
 */
export function useUnsavedGuard(dirty: boolean, { name = '', survivesTabSwitch = false } = {}) {
  useEffect(() => {
    if (!dirty || !survivesTabSwitch) return undefined
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, survivesTabSwitch])
  return useLeaveGuard(dirty && !survivesTabSwitch, '저장하지 않은 변경이 있습니다. 떠나면 사라집니다.', name)
}
