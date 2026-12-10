import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { photoUrl } from '../../../../services/albumApi'
import { sponsorImageSrc } from '../../../../services/sponsorApi'
import { FOUNDED_YEAR } from '../../kit/summaries'
import type { useHomeData } from '../../kit/useHomeData'

type Blocks = ReturnType<typeof useHomeData>['blocks']

// The sheet's own paperwork: a revision history table (cohorts, records, hackathon), general notes (notices) and reference photos (albums).
// Every row is a real record; a block that is null leaves no row, no heading and no gap.
export default function Notes({ blocks }: { blocks: Blocks }) {
  const { cohorts, records, hackathon, notices, albums } = blocks
  const revs: { when: string; text: string; to: string }[] = []
  if (cohorts) revs.push({ when: String(FOUNDED_YEAR), text: `창립 이후 ${cohorts.oldest}기부터 ${cohorts.newest}기까지, ${cohorts.generations}개 기수 · 부원 ${cohorts.members}명`, to: cohorts.to })
  if (records) for (const r of records.latest) revs.push({ when: r.date || '—', text: [r.kind, r.title].filter(Boolean).join(' · '), to: records.to })
  if (hackathon) revs.push({ when: '—', text: `해커톤 · ${hackathon.title}${hackathon.state ? ` (${hackathon.state})` : ''}`, to: hackathon.to })
  return (
    <div className="bp-notes">
      {revs.length > 0 && (
        <table className="bp-revs">
          <caption>개정 이력 REVISIONS</caption>
          <thead><tr><th scope="col">REV</th><th scope="col">일자</th><th scope="col">내용</th></tr></thead>
          <tbody>
            {revs.map((r, k) => (
              <tr key={k}><td>{String.fromCharCode(65 + k)}</td><td>{r.when}</td><td><Link to={r.to}>{r.text}</Link></td></tr>
            ))}
          </tbody>
        </table>
      )}
      {notices && (
        <div className="bp-gnotes">
          <h3>일반 주기 NOTES</h3>
          <ol>{notices.map((n) => <li key={n.id}><Link to={n.to}>{n.title}</Link>{n.date && <small>{n.date.slice(0, 10)}</small>}</li>)}</ol>
        </div>
      )}
      {albums && (
        <div className={`bp-refphotos${albums.photos.length === 1 ? ' bp-refphotos--one' : ''}`}>
          <h3>참고 사진 REFERENCE PHOTOS</h3>
          <ol style={{ '--n': Math.min(6, albums.photos.length) } as CSSProperties}>
            {albums.photos.slice(0, 6).map((p, k) => (
              <li key={`${p.albumId}-${p.photoId}`}>
                <Link to={p.to}><span className="bp-refphotos__n" aria-hidden="true">{k + 1}</span><img src={photoUrl(p.photoId, 'thumb')} alt={p.title} loading="lazy" decoding="async" width={240} height={180} /></Link>
                {albums.photos.length === 1 && <Link className="bp-refphotos__t" to={p.to}>{p.title}</Link>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

export function Approved({ blocks }: { blocks: Blocks }) {
  const s = blocks.sponsors
  if (!s) return null
  return (
    <>
      {s.sponsors.slice(0, 4).map((x, k) => {
        const logo = x.logoUrl ? sponsorImageSrc(x.logoUrl) : null
        const body = logo ? <img src={logo} alt={x.name} height={22} /> : x.name
        return <span key={k} className="bp-approved__s">{x.href ? <a href={x.href} target="_blank" rel="noreferrer noopener">{body}</a> : body}</span>
      })}
      {s.count > 4 && <Link to={s.to}>외 {s.count - 4}곳</Link>}
    </>
  )
}
