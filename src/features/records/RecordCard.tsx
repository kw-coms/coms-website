import { Link } from 'react-router-dom'
import MemberLink from '../../components/MemberLink'
import { ExternalLink } from 'lucide-react'
import { RECORD_CATEGORIES, recordPhotoUrl, type ClubRecord } from '../../services/clubRecordApi'
import { memberProfilePath } from '../../utils/memberProfile'
import { CategoryEmblem, MedalIcon } from './RecordEmblem'

const categoryLabel = (value: string) => RECORD_CATEGORIES.find((item) => item.value === value)?.label ?? value

const STATUS_LABEL = { PENDING: '승인 대기', APPROVED: '공개', REJECTED: '반려' } as const

/** One result: the photo (or the category's emblem), what was won, and who won it. */
export default function RecordCard({ record, showStatus = false, children }: { record: ClubRecord; showStatus?: boolean; children?: React.ReactNode }) {
  return (
    <article className={`record-card is-${record.medal.toLowerCase()}`}>
      <span className="record-thumb">
        {record.hasPhoto
          ? <a href={recordPhotoUrl(record.id, false, record.photoRev)} target="_blank" rel="noreferrer" aria-label={`${record.title} 사진 크게 보기`}>
            <img src={recordPhotoUrl(record.id, true, record.photoRev)} alt="" loading="lazy" decoding="async" width={96} height={96} />
          </a>
          : <CategoryEmblem category={record.category} />}
      </span>
      <div className="record-body">
        <div className="record-head">
          <h3 className="record-title">{record.title}</h3>
          {record.linkUrl && (
            <a href={record.linkUrl} target="_blank" rel="noreferrer noopener" className="record-link" aria-label={`${record.title} 링크 열기`}>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>
        <p className="record-award">
          <MedalIcon medal={record.medal} />
          <strong>{record.award}</strong>
          <span className="record-chip">{categoryLabel(record.category)}</span>
          {showStatus && <span className={`record-chip is-status-${record.status.toLowerCase()}`}>{STATUS_LABEL[record.status]}</span>}
        </p>
        <p className="record-meta">
          <time dateTime={record.awardedOn}>{record.awardedOn.replaceAll('-', '.')}</time>
          {record.teamName && <span>팀 {record.teamName}</span>}
        </p>
        {record.members.length > 0 && (
          <ul className="record-members" aria-label="팀원">
            {record.members.map((member, index) => (
              <li key={`${member.name}-${index}`}>
                <MemberLink profileId={member.profileId} name={member.name} generation={member.generation} />
              </li>
            ))}
          </ul>
        )}
        {record.status === 'REJECTED' && record.rejectReason && <p className="record-reject">반려 사유: {record.rejectReason}</p>}
        {children}
      </div>
    </article>
  )
}
