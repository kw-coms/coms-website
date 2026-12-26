import { lazy, useEffect } from 'react'
import { Navigate, useNavigate, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../contexts/useAuth'
import { companionReturnTo } from './companionReturnTo'
import PageShell from '../components/PageShell'
import { memberProfilePath } from '../utils/memberProfile'
import { ROOM_CHECK_IN_ENABLED } from '../hooks/useRoomPresence'

const Archive = lazy(() => import('../pages/Archive'))
const RoomCheckIn = lazy(() => import('../pages/RoomCheckIn'))
const RoomQr = lazy(() => import('../pages/RoomQr'))
const Booking = lazy(() => import('../pages/Booking'))
const Login = lazy(() => import('../pages/Login'))
const Signup = lazy(() => import('../pages/Signup'))
const Notices = lazy(() => import('../pages/Notices'))
const Gatherings = lazy(() => import('../pages/Gatherings'))
const Albums = lazy(() => import('../pages/Albums'))
const ClubRecords = lazy(() => import('../pages/ClubRecords'))
const ClubCohorts = lazy(() => import('../pages/ClubCohorts'))
const Admin = lazy(() => import('../pages/Admin'))
const Community = lazy(() => import('../pages/Community'))
const CommunityBookmarks = lazy(() => import('../pages/community/CommunityBookmarks'))
const MemberIntros = lazy(() => import('../pages/members/MemberIntros'))
const ClubChannels = lazy(() => import('../pages/members/ClubChannels'))
const MemberProfile = lazy(() => import('../pages/members/MemberProfile'))
const Rewards = lazy(() => import('../features/rewards/RewardsPage'))
const ChangePassword = lazy(() => import('../pages/ChangePassword'))
const Dues = lazy(() => import('../pages/Dues'))
const RecruitApply = lazy(() => import('../pages/RecruitApply'))
const RecruitNotice = lazy(() => import('../pages/RecruitNotice'))
const Sponsors = lazy(() => import('../pages/Sponsors'))
const Privacy = lazy(() => import('../pages/Privacy'))
const UpdateNotes = lazy(() => import('../pages/UpdateNotes'))
const EmailUnsubscribe = lazy(() => import('../pages/EmailUnsubscribe'))
const RecruitAlertLink = lazy(() => import('../pages/RecruitAlertLink'))
const Draw = lazy(() => import('../pages/Draw'))
const MeetingPolls = lazy(() => import('../pages/MeetingPolls'))
const Attendance = lazy(() => import('../pages/Attendance'))

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, loading } = useAuth()
  const returnTo = companionReturnTo(location.search, location.hash)
  useEffect(() => {
    if (returnTo && !loading && user) window.location.assign(returnTo)
  }, [returnTo, loading, user])
  const fromLocation = location.state?.from
  const successPath = fromLocation
    ? `${fromLocation.pathname || '/'}${fromLocation.search || ''}${fromLocation.hash || ''}`
    : '/'
  return (
    <PageShell>
      <Login
        onCancel={() => navigate('/', { replace: true })}
        onSuccess={() => returnTo ? window.location.assign(returnTo) : navigate(successPath, { replace: true })}
        goSignup={() => navigate(returnTo?.startsWith('/companion/') ? `/signup?returnTo=%2Fcompanion%2Frespond${location.hash}` : '/signup')}
      />
    </PageShell>
  )
}

export function SignupPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = companionReturnTo(location.search, location.hash)
  return (
    <PageShell wide full>
      <Signup onBack={() => navigate(returnTo ? `/login?returnTo=%2Fcompanion%2Frespond${location.hash}` : '/login')} />
    </PageShell>
  )
}

export function NoticesPage() {
  return (
    <PageShell wide full>
      <Notices />
    </PageShell>
  )
}

export function GatheringsPage() {
  return (
    <PageShell wide full>
      <Gatherings />
    </PageShell>
  )
}

export function AlbumsPage() {
  return (
    <PageShell wide full>
      <Albums />
    </PageShell>
  )
}

export function ClubRecordsPage() {
  return (
    <PageShell wide full>
      <ClubRecords />
    </PageShell>
  )
}

export function ClubCohortsPage() {
  return (
    <PageShell wide full>
      <ClubCohorts />
    </PageShell>
  )
}

export function SponsorsPage() {
  return (
    <PageShell wide full>
      <Sponsors />
    </PageShell>
  )
}

export function PrivacyPage() {
  return (
    <PageShell wide full>
      <Privacy />
    </PageShell>
  )
}

export function UpdateNotesPage() {
  return <PageShell wide full><UpdateNotes /></PageShell>
}

export function EmailUnsubscribePage() {
  return (
    <PageShell wide full>
      <EmailUnsubscribe />
    </PageShell>
  )
}

export function RecruitAlertLinkPage({ kind }: { kind: 'confirm' | 'unsubscribe' }) {
  return (
    <PageShell wide full>
      <RecruitAlertLink kind={kind} />
    </PageShell>
  )
}

export function AttendancePage() {
  return (
    <PageShell wide full>
      <Attendance />
    </PageShell>
  )
}

export function RoomCheckInPage() {
  // Check-in is off for now: an old QR on the wall leads home instead of to a page that cannot be used.
  if (!ROOM_CHECK_IN_ENABLED) return <Navigate to="/" replace />
  return (
    <PageShell>
      <RoomCheckIn />
    </PageShell>
  )
}

export function RoomQrPage() {
  if (!ROOM_CHECK_IN_ENABLED) return <Navigate to="/" replace />
  return (
    <PageShell>
      <RoomQr />
    </PageShell>
  )
}

export function BookingPage() {
  return (
    <PageShell wide full>
      <Booking />
    </PageShell>
  )
}

export function MeetingPollsPage() {
  return (
    <PageShell wide full>
      <MeetingPolls />
    </PageShell>
  )
}

export function ArchivePage() {
  const navigate = useNavigate()
  return (
    <PageShell wide full>
      <Archive onBack={() => navigate('/')} />
    </PageShell>
  )
}

export function CommunityPage() {
  const navigate = useNavigate()
  return (
    <PageShell wide full>
      <Community onBack={() => navigate('/')} />
    </PageShell>
  )
}

export function CommunityBookmarksPage() {
  const navigate = useNavigate()
  return (
    <PageShell wide full>
      <CommunityBookmarks onBack={() => navigate('/community')} />
    </PageShell>
  )
}

export function MemberIntrosPage() {
  return (
    <PageShell wide full>
      <MemberIntros />
    </PageShell>
  )
}

export function ClubChannelsPage() {
  return (
    <PageShell wide full>
      <ClubChannels />
    </PageShell>
  )
}

export function MemberProfilePage() {
  return (
    <PageShell wide full>
      <MemberProfile />
    </PageShell>
  )
}

export function RewardsPage() {
  return (
    <PageShell wide full>
      <Rewards />
    </PageShell>
  )
}

/** The profile used to live under the community; old links and bookmarks land on the site-wide page. */
export function LegacyMemberProfileRedirect() {
  const { studentId = '' } = useParams()
  // A student id here is the old form; the profile page swaps it for the profile id.
  return <Navigate to={memberProfilePath(studentId)} replace />
}

export function AdminPage() {
  const navigate = useNavigate()
  return (
    <PageShell wide full frame={false}>
      <Admin onBack={() => navigate('/')} />
    </PageShell>
  )
}

export function SettingsPage() {
  const navigate = useNavigate()
  return (
    <PageShell wide>
      <ChangePassword onBack={() => navigate('/')} />
    </PageShell>
  )
}

export function DuesPage() {
  return (
    <PageShell wide>
      <Dues />
    </PageShell>
  )
}

export function RecruitPage() {
  const navigate = useNavigate()
  return (
    <PageShell wide full>
      <RecruitApply onBack={() => navigate('/')} />
    </PageShell>
  )
}

export function RecruitNoticePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from || '/'
  const goApply = () => navigate('/recruit')

  return (
    <PageShell wide full>
      <RecruitNotice onBack={() => navigate(from, { replace: true })} onApply={goApply} />
    </PageShell>
  )
}

export function DrawPage() {
  return (
    <PageShell wide full>
      <Draw />
    </PageShell>
  )
}
