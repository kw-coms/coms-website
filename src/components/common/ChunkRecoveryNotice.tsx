import { useSyncExternalStore } from 'react'
import { chunkRecovery } from '../../pwaAutoUpdate'
import ErrorState from './ErrorState'

export default function ChunkRecoveryNotice() {
  const status = useSyncExternalStore(chunkRecovery.subscribe, chunkRecovery.getStatus)
  if (status === 'recovering') {
    return <p className="p-6 text-center text-[var(--app-text)]" role="status">새 버전으로 바꾸는 중…</p>
  }
  return (
    <ErrorState
      title="새 버전을 불러오지 못했어요."
      message="연결 상태를 확인한 뒤 페이지를 새로고침해 주세요."
      retryLabel="새로고침"
      onRetry={chunkRecovery.reloadManually}
    />
  )
}
