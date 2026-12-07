import { Download } from 'lucide-react'
import CopyButton from '../pages/study/exercises/CopyButton'
import './problem-attachments.css'

export type ProblemAttachment = { name: string; size: number; sha256: string }

const EXECUTABLE = /\.(elf|exe|dll|bin|out|so|apk|msi|dmg|jar)$/i

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Downloadable files that ship with a problem. `href` builds the download URL, so any problem kind can reuse it. */
export default function ProblemAttachments({ files, href }: { files: ProblemAttachment[]; href: (name: string) => string }) {
  if (!files.length) return null
  const executable = files.some((file) => EXECUTABLE.test(file.name))
  return <section className="pj-attachments" aria-label="첨부 파일">
    <h3>첨부 파일</h3>
    {executable && <p className="pj-attachments-warn" role="note">동아리가 만든 문제용 파일입니다. 신뢰할 수 없는 환경에서 실행하지 마세요.</p>}
    <ul>{files.map((file) => <li key={file.name}>
      <div className="pj-attachments-main">
        <strong>{file.name}</strong><span>{formatFileSize(file.size)}</span>
        <a className="pj-attachments-download" href={href(file.name)} download={file.name}><Download size={16} aria-hidden="true" /><span>내려받기</span></a>
      </div>
      <div className="pj-attachments-hash"><span>SHA-256</span><code>{file.sha256}</code><CopyButton name={`${file.name} SHA-256`} text={file.sha256} /></div>
    </li>)}</ul>
  </section>
}
