import './verdict-badge.css'
import { PENDING_LABEL, SUBMISSION_VERDICTS, type SubmissionVerdict } from './submissions'

/** The colored verdict word. The dot repeats it for readers who cannot tell the colors apart: it is hollow while grading. */
export default function VerdictBadge({ verdict }: { verdict: SubmissionVerdict | 'pending' }) {
  return <span className="judge-badge" data-verdict={verdict}>{verdict === 'pending' ? PENDING_LABEL : SUBMISSION_VERDICTS[verdict]}</span>
}
