import { useState } from 'react'
import { Download } from 'lucide-react'
import CopyButton from '../pages/study/exercises/CopyButton'
import './problem-attachments.css'

/** `sha256` is shown when the server hashed the file; `preview` is a text file's content, shown on demand. */
export type ProblemAttachment = { name: string; size: number; sha256?: string; preview?: string }

const EXECUTABLE = /\.(elf|exe|dll|bin|out|so|apk|msi|dmg|jar)$/i

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Downloadable files that ship with a problem. `fetchFile` loads one file with the member's session, so any problem kind can reuse it. */
export default function ProblemAttachments({ files, fetchFile }: { files: ProblemAttachment[]; fetchFile: (name: string) => Promise<Blob> }) {
  const [error, setError] = useState('')
  if (!files.length) return null
  async function save(name: string) {
    setError('')
    try {
      const url = URL.createObjectURL(await fetchFile(name))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '파일을 내려받지 못했습니다. 다시 시도해 주세요.')
    }
  }
  const executable = files.some((file) => EXECUTABLE.test(file.name))
  return <section className="pj-attachments" aria-label="첨부 파일">
    <h3>첨부 파일</h3>
    {executable && <p className="pj-attachments-warn" role="note">동아리가 만든 문제용 파일입니다. 신뢰할 수 없는 환경에서 실행하지 마세요.</p>}
    <ul>{files.map((file) => <li key={file.name}>
      <div className="pj-attachments-main">
        <strong>{file.name}</strong><span>{formatFileSize(file.size)}</span>
        <button type="button" className="pj-attachments-download" onClick={() => void save(file.name)} aria-label={`${file.name} 내려받기`}><Download size={16} aria-hidden="true" /><span>내려받기</span></button>
      </div>
      {file.sha256 && <div className="pj-attachments-hash"><span>SHA-256</span><code>{file.sha256}</code><CopyButton name={`${file.name} SHA-256`} text={file.sha256} /></div>}
      {file.preview !== undefined && <details className="pj-attachments-preview">
        <summary>미리 보기<span className="sr-only"> {file.name}</span></summary>
        <pre tabIndex={0} role="region" aria-label={`${file.name} 내용`}>{file.preview}</pre>
      </details>}
    </li>)}</ul>
    {error && <p role="alert" className="pj-attachments-warn">{error}</p>}
  </section>
}
