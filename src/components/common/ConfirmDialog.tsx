import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useModalFocus } from '../../hooks/useModalFocus'
import { isComposingKey } from '../../utils/composing'

// ─── Dependency-free confirm / prompt modal ──────────────────────────────────
// Promise-based replacement for window.confirm / window.prompt: non-blocking,
// theme-aware, accessible (role=dialog, aria-modal, Escape cancels, focus trap +
// focus return). Trigger imperatively from anywhere via confirmDialog(...) /
// promptDialog(...); mount a single <ConfirmHost /> near the app root.

type DialogTone = 'default' | 'danger'

type BaseRequest = {
  message: string
  title?: string
  confirmText?: string
  cancelText?: string
  tone?: DialogTone
}

type ConfirmState = BaseRequest & {
  id: number
  kind: 'confirm' | 'prompt'
  placeholder?: string
  defaultValue?: string
  maxLength?: number
  required?: boolean
  resolve: (value: boolean | string | null) => void
}

type Listener = (state: ConfirmState | null) => void

let current: ConfirmState | null = null
const listeners = new Set<Listener>()
let nextId = 1

function emit() {
  for (const listener of listeners) listener(current)
}

function settle(value: boolean | string | null) {
  if (!current) return
  const { resolve } = current
  current = null
  emit()
  resolve(value)
}

// eslint-disable-next-line react-refresh/only-export-components
export function confirmDialog(input: BaseRequest | string, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false)
  const req: BaseRequest = typeof input === 'string' ? { message: input } : input
  // If a dialog is already open, cancel it first (one modal at a time).
  if (current) settle(current.kind === 'prompt' ? null : false)
  return new Promise<boolean>((resolve) => {
    const id = nextId++
    const onAbort = () => { if (current?.id === id) settle(false) }
    current = { ...req, id, kind: 'confirm', resolve: (v) => {
      signal?.removeEventListener('abort', onAbort)
      resolve(v === true)
    } }
    signal?.addEventListener('abort', onAbort, { once: true })
    emit()
  })
}

// eslint-disable-next-line react-refresh/only-export-components
export function promptDialog(
  input: (BaseRequest & { placeholder?: string; defaultValue?: string; required?: boolean; maxLength?: number }) | string,
): Promise<string | null> {
  const req = typeof input === 'string' ? { message: input } : input
  if (current) settle(current.kind === 'prompt' ? null : false)
  return new Promise<string | null>((resolve) => {
    current = {
      ...req,
      id: nextId++,
      kind: 'prompt',
      defaultValue: req.defaultValue ?? '',
      resolve: (v) => resolve(typeof v === 'string' ? v : null),
    }
    emit()
  })
}

function DialogCard({ state }: { state: ConfirmState }) {
  const isPrompt = state.kind === 'prompt'
  const [value, setValue] = useState(() => state.defaultValue ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  const confirmDisabled = isPrompt && state.required === true && !value.trim()
  const onCancel = () => settle(isPrompt ? null : false)
  // Focus moves in on open (the field or the confirm button), Tab cycles inside, Escape cancels
  // from anywhere in the dialog, and focus returns to the opener on unmount.
  const dialogRef = useModalFocus(true, onCancel, { initialFocusRef: isPrompt ? inputRef : confirmRef })
  const onConfirm = () => {
    if (confirmDisabled) return
    settle(isPrompt ? value : true)
  }

  return (
    <div
      className="coms-confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div
        className="coms-confirm-card"
        role="dialog"
        aria-modal="true"
        aria-label={state.title || state.message}
        ref={dialogRef}
      >
        {state.title && <p className="coms-confirm-title">{state.title}</p>}
        <p className="coms-confirm-message">{state.message}</p>
        {isPrompt && (
          <input
            ref={inputRef}
            type="text"
            className="coms-confirm-input"
            value={value}
            placeholder={state.placeholder}
            maxLength={state.maxLength}
            aria-label={state.title || state.message}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !isComposingKey(event.nativeEvent)) {
                event.preventDefault()
                onConfirm()
              }
            }}
          />
        )}
        <div className="coms-confirm-actions">
          <button type="button" className="coms-confirm-cancel" onClick={onCancel}>
            {state.cancelText || '취소'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`coms-confirm-ok${state.tone === 'danger' ? ' is-danger' : ''}`}
            onClick={onConfirm}
            disabled={confirmDisabled}
          >
            {state.confirmText || '확인'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ConfirmHost() {
  const [state, setState] = useState<ConfirmState | null>(current)

  useEffect(() => {
    listeners.add(setState)
    // Back leaves the page the question was about: answer it with "cancel". Capture, so a question that
    // another popstate listener asks right after this stays open.
    const onBack = () => settle(current?.kind === 'prompt' ? null : false)
    window.addEventListener('popstate', onBack, true)
    return () => {
      listeners.delete(setState)
      window.removeEventListener('popstate', onBack, true)
    }
  }, [])

  if (typeof document === 'undefined' || !state) return null
  // key=id remounts the card per dialog so its input seeds from defaultValue
  // via a lazy useState initializer (no setState-in-effect).
  return createPortal(<DialogCard key={state.id} state={state} />, document.body)
}

export default ConfirmHost
