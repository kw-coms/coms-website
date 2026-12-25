import { lazy, Suspense } from 'react'
import type { UploadLimits } from './validateUploadBlock'

type EditorBlock = { type?: string; options?: unknown[]; [key: string]: unknown }

const TiptapTextEditor = lazy(() => import('./TiptapTextEditor'))

export default function RichEditor(props: {
  initialBlocks: EditorBlock[]
  apiRef?: { current: unknown } | null
  onReady?: () => void
  onError?: (message: string) => void
  isAllowedFile?: (file: File) => boolean
  uploadLimits?: UploadLimits
}) {
  return (
    <Suspense fallback={<div className="min-h-[420px] w-full bg-[var(--app-surface)] px-4 py-5 text-sm text-[var(--theme-body-muted)] sm:px-5" />}>
      <TiptapTextEditor {...props} />
    </Suspense>
  )
}
