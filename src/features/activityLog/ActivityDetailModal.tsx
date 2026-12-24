import { useState } from 'react'
import MemberLink from '../../components/MemberLink'
import { Download, ThumbsUp, X } from 'lucide-react'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import {
  deleteClubActivity,
  voteClubActivity,
} from '../../services/clubActivityApi'
import { categoryLabel, formatActivityDate } from '../../shared/homeUi'
import { RichTextContent } from '../../shared/RichText'
import { activityImagesFor } from './activityLogUtils'
import ActivityAlbumLink from '../albums/ActivityAlbumLink'

function ActivityDetailModal({
  activity,
  user,
  isAdmin,
  modalRef,
  onClose,
  onEdit,
  mergeActivity,
  removeActivity,
  setSubmitError,
  setActivityNotice,
}) {
  const [votingId, setVotingId] = useState(null)
  const [deletingActivity, setDeletingActivity] = useState(false)

  const deleteSelectedActivity = async () => {
    if (!activity || deletingActivity) return
    if (!(await confirmDialog({ message: '이 활동 기록을 삭제할까요?', tone: 'danger' }))) return
    setDeletingActivity(true)
    setSubmitError('')
    try {
      await deleteClubActivity(activity.id)
      removeActivity(activity.id)
      onClose()
      setActivityNotice('활동 기록을 삭제했습니다.')
    } catch (err) {
      setSubmitError(err.message || '활동 기록을 삭제하지 못했습니다.')
    } finally {
      setDeletingActivity(false)
    }
  }

  const handleActivityVote = async (item) => {
    if (!user || votingId) return
    setVotingId(item.id)
    try {
      const updated = await voteClubActivity(item.id, item.myVote === 1 ? 0 : 1)
      mergeActivity(updated)
    } catch (err) {
      setSubmitError(err.message || '추천 중 오류가 발생했습니다.')
    } finally {
      setVotingId(null)
    }
  }

  return (
    <div className="activity-detail-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <article
        ref={modalRef}
        className="activity-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-detail-title"
      >
        <header className="activity-detail-header">
          <div>
            <p className="activity-detail-eyebrow">
              {categoryLabel(activity.category, activity.categoryName)} · {formatActivityDate(activity.eventDate)}
            </p>
            <h3 id="activity-detail-title">{activity.title}</h3>
            <p>{activity.createdByName ? <MemberLink profileId={activity.createdByProfileId} name={activity.createdByName} generation={activity.createdByGeneration} /> : 'COM\'s'} 작성</p>
          </div>
          <button type="button" className="activity-detail-close" onClick={onClose} aria-label="활동 기록 닫기">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {activityImagesFor(activity).length > 0 && (
          <div className="activity-detail-gallery" aria-label="활동 사진">
            {activityImagesFor(activity).map((image, index) => (
              <img key={image.id || image.url || index} src={image.url} alt={image.originalName || `활동 사진 ${index + 1}`} loading="lazy" decoding="async" />
            ))}
          </div>
        )}
        {activity.description && (
          <RichTextContent value={activity.description} className="activity-detail-description" />
        )}
        {(activity.fileInfos?.length ?? 0) > 0 && (
          <ul className="activity-detail-files">
            {activity.fileInfos.map((file) => (
              <li key={file.id}>
                <a href={file.url}>
                  <Download size={14} aria-hidden="true" />
                  {file.originalName || '첨부파일'}
                </a>
              </li>
            ))}
          </ul>
        )}
        {activity.id != null && <ActivityAlbumLink activityId={activity.id} canManage={Boolean(isAdmin)} />}
        <div className="activity-detail-actions">
          <span>조회 {activity.viewCount ?? 0}</span>
          <button
            type="button"
            onClick={() => handleActivityVote(activity)}
            disabled={votingId === activity.id}
            className={activity.myVote === 1 ? 'is-active' : ''}
          >
            <ThumbsUp size={15} aria-hidden="true" />
            추천 {activity.upvotes ?? 0}
          </button>
          {isAdmin && (
            <div className="activity-detail-admin-actions">
              <button type="button" onClick={onEdit}>수정</button>
              <button type="button" onClick={deleteSelectedActivity} disabled={deletingActivity}>
                {deletingActivity ? '삭제 중...' : '삭제'}
              </button>
            </div>
          )}
        </div>
      </article>
    </div>
  )
}

export default ActivityDetailModal
