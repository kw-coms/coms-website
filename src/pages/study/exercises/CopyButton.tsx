import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** A copy button that says what it copied for a moment: the check mark and the status text go back after 2 seconds. */
export default function CopyButton({ name, text }: { name: string; text: string }) {
  const [state, setState] = useState<'' | 'done' | 'failed'>('')
  useEffect(() => {
    if (!state) return undefined
    const timer = window.setTimeout(() => setState(''), 2000)
    return () => window.clearTimeout(timer)
  }, [state])
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('done') } catch { setState('failed') }
  }
  return <>
    <button type="button" className="pj-copy" onClick={() => void copy()} aria-label={`${name} 복사`}>
      {state === 'done' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}<span>복사</span>
    </button>
    <span role="status" className="pj-copy-status">{state === 'done' ? '복사했습니다' : state === 'failed' ? '복사하지 못했습니다' : ''}</span>
  </>
}
