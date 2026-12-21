import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import PageHeading from '../components/PageHeading'

// Every statement here mirrors what the code does today (retention jobs, withdrawal, cookies,
// third parties). Change the code and this page together.
const EFFECTIVE_DATE = '2026년 12월 21일'
const CONTACT = 'kwcoms69@gmail.com'

type Row = [string, ReactNode]

const COLLECTED: Row[] = [
  ['회원가입', '학번, 이름, 이메일, 비밀번호(복원할 수 없게 암호화), 학과, 기수, 전화번호, 관심 분야, 포부. 졸업생은 졸업 확인 정보.'],
  ['지원하기', '이름, 학번, 학과, 학년, 전화번호, 이메일, 관심 분야, 지원 동기, 관련 경험, 기대하는 활동, 접속 IP.'],
  ['모집 알림 신청', '이메일, 이름(선택), 신청·확인 시각. 신청 횟수를 제한하는 데 접속 IP를 잠시 쓰지만 저장하지 않습니다. 모집 알림 신청은 동아리 회원 가입과 별개이며, 회원 정보와 연결하지 않습니다.'],
  ['협업 제안', '이름(비회원), 소속(선택), 회신 이메일, 제안 내용.'],
  ['해커톤 평가', '기수, 이름, 점수와 피드백, 중복 평가를 막기 위한 접속 정보.'],
  ['회원 활동', '커뮤니티 글·댓글과 작성 시 접속 IP, 출석 기록, 일정 조율 응답, 모임 신청, 알림 설정, 푸시 알림 기기 토큰, 알림 메일 발송 기록(받는 사람 학번, 분야, 제목·본문, 발송 상태), 알고리즘 풀이 기록(푼 문제와 시각, 제출 결과, 이름).'],
  ['자동 수집', '마지막 로그인 시각과 IP, 로그인 실패 기록(학번, IP, 시각), 계정 보안을 위한 로그인 기록(성공·실패, 학번, 이름, IP, 브라우저 정보(User-Agent), 시각), 운영 작업 기록(운영진 학번·이름, IP).'],
]

const RETENTION: Row[] = [
  ['회원 정보', '탈퇴할 때까지. 탈퇴하면 회원 정보와 커뮤니티 글·댓글, 출석, 일정 조율, 모임, 스터디, 알림, 지원서를 함께 삭제합니다.'],
  ['탈퇴 뒤에도 남는 기록', '분쟁과 부정 이용에 대응하기 위해 운영진이 삭제한 커뮤니티 글의 보관본(작성자 학번·이름, 내용), 지원 결정 기록, 해커톤 평가, 운영 작업 기록, 이용 제한 기록, 로그인 기록, 알고리즘 풀이 기록은 탈퇴해도 지우지 않습니다. 각 보관 기간은 아래와 같습니다.'],
  ['모집 알림 신청', '이메일 확인 링크를 누르지 않은 신청은 3일 뒤 삭제합니다. 확인한 신청은 다음 모집 알림 메일을 보내는 즉시 삭제하며, 알림이 나가지 않더라도 신청 1년 뒤에는 삭제합니다. 메일의 삭제 링크나 운영진 요청으로 언제든 삭제할 수 있습니다.'],
  ['가입 대기 정보', '이메일 인증을 마치지 않으면 24시간 뒤 만료되고, 매일 새벽 삭제합니다.'],
  ['지원서', '합격·불합격이 정해지면 삭제하고, 정해지지 않으면 접수 1년 뒤 삭제합니다. 접속 IP는 30일 뒤 지웁니다.'],
  ['지원 결정 기록', '이름·학번·학과와 운영진 메모를 남깁니다. 합격 기록의 전화번호와 이메일은 1년 뒤 지우고, 불합격 기록에는 연락처를 남기지 않습니다.'],
  ['알고리즘 풀이 기록', '코드 실행기에 푼 문제와 시각, 제출 결과, 문제별 "푼 사람" 목록에 보이는 이름을 남깁니다. 실행기는 회원 정보와 따로 있어 탈퇴해도 자동으로 지워지지 않습니다. 삭제를 요청하면 운영진이 지웁니다.'],
  ['해커톤 평가', '행사 기록으로 보관하며 자동으로 지우지 않고, 탈퇴해도 남습니다. 삭제를 요청하면 운영진이 확인한 뒤 직접 지웁니다.'],
  ['삭제된 글 보관본', '운영진이 삭제한 글에 대한 이의 제기와 분쟁 대응을 위해 보관하며 자동으로 지우지 않습니다.'],
  ['이용 제한 기록', '학번과 제한 기간을 보관하고, 제한이 끝난 뒤 시스템이 그 기록을 다시 확인할 때 지웁니다.'],
  ['로그인 실패 기록', '30일 뒤 삭제합니다.'],
  ['로그인 기록', '계정 도용과 비밀번호 대입을 확인하기 위해 보관하며, 탈퇴해도 남습니다. IP와 브라우저 정보(User-Agent)는 180일 뒤 지우고, 학번·이름과 시각은 남깁니다.'],
  ['알림 메일 대기열', '알림 메일을 보내고 실패 시 다시 보내기 위해 받는 사람 학번, 제목·본문, 발송 상태를 남기고 7일 뒤 삭제합니다. 탈퇴하면 바로 함께 삭제합니다.'],
  ['운영 작업 기록', '부정 이용 확인을 위해 보관합니다. IP는 180일 뒤 지우고, 이름과 학번은 남깁니다.'],
  ['백업', '장애 복구용 데이터베이스 백업은 매일 만든 것은 14일, 배포 직전 것은 최근 10개만 남깁니다. 삭제한 정보도 이 기간 동안 백업에 남을 수 있습니다.'],
  ['메일함', '지원서와 협업 제안은 동아리 공식 메일로도 전달되며, 이 사본은 위 기간과 별도로 메일함에 남을 수 있습니다.'],
]

const THIRD_PARTIES: Row[] = [
  ['Sentry (Functional Software, Inc.)', '사이트 오류를 고치기 위해 오류 내용, 브라우저·기기 정보, 발생한 화면 주소, 내부 회원 번호를 보냅니다. 접속 IP가 함께 기록될 수 있습니다. 서버는 국외에 있습니다.'],
  ['Google (Gmail, Firebase Cloud Messaging)', '지원서와 협업 제안을 동아리 공식 메일(Gmail)로 전달합니다. 인증 코드와 알림 메일, 모집 알림 신청의 확인·안내 메일도 Gmail로 보내며, 이때 받는 사람 이메일 주소와 메일 제목·본문을 Google에 맡깁니다. 알림 메일은 이메일 인증을 마친 회원에게 설정에서 켠 분야만 보내고, 메일 아래 링크로 언제든 끌 수 있습니다. 푸시 알림을 켜면 알림 전송을 위해 기기 토큰을 보냅니다. 서버는 국외에 있습니다.'],
  ['글꼴·동영상 제공처', '화면 설정에서 외부 글꼴을 고르면 Google Fonts 또는 jsDelivr에서, 게시글의 YouTube 영상을 열면 YouTube에서 파일을 받습니다. 이때 접속 IP가 해당 제공처에 전달됩니다.'],
]

const STORAGE: Row[] = [
  ['로그인 쿠키', '로그인 상태 유지를 위해 token과 refreshToken을 씁니다. 스크립트가 읽을 수 없게(HttpOnly) 저장하고 HTTPS로만 보냅니다. 브라우저를 닫으면 사라지며, 로그인 유지를 고르면 refreshToken을 30일 동안 남깁니다. 쿠키 안의 인증 정보는 각각 2시간, 7일(로그인 유지 시 30일) 뒤 만료됩니다. comsSession은 로그인 여부만 표시하는 값(1)으로, 인증 정보가 없고 refreshToken과 같은 기간 동안 남습니다.'],
  ['브라우저 저장소', '화면 테마·글꼴, 읽은 공지, 둘러보기 진행 상태, 학습 진도 같은 설정을 이 기기에만 저장합니다. 서버로 보내지 않으며 브라우저 설정에서 지울 수 있습니다.'],
]

function RowList({ rows }: { rows: Row[] }) {
  return (
    <dl className="grid gap-3">
      {rows.map(([term, text]) => (
        <div key={term} className="grid gap-1 sm:grid-cols-[11rem_1fr] sm:gap-4">
          <dt className="font-semibold text-[var(--app-text)]">{term}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold text-[var(--app-text)]">{title}</h2>
      <div className="space-y-3 text-[15px] leading-7 text-[var(--theme-body-mid)]">{children}</div>
    </section>
  )
}

const linkClass = 'font-semibold text-[var(--app-accent-text)] underline'

export default function Privacy() {
  return (
    <div className="w-full min-w-0">
      <section className="apple-board-shell">
        <div className="apple-board-hero px-6 py-8 sm:px-8 sm:py-10">
          <PageHeading className="apple-display privacy-title text-4xl sm:text-5xl">개인정보처리방침</PageHeading>
          <p className="apple-copy mt-4 max-w-3xl text-base">
            광운대학교 중앙 컴퓨터 학술동아리 COM&apos;s(이하 &lsquo;동아리&rsquo;)는 이 웹사이트에서 받는 개인정보를
            아래와 같이 처리합니다.
          </p>
        </div>

        <article className="min-w-0 space-y-10 p-5 sm:p-8">
          <Section title="1. 처리 목적">
            <p>
              회원 가입과 본인 확인, 신입 부원 모집과 연락, 동아리 활동 운영(공지, 커뮤니티, 출석, 일정 조율, 모임,
              스터디, 해커톤)과 그 알림(사이트, 푸시, 이메일) 발송, 모집 알림 메일 발송, 협업 제안 회신, 부정 이용 방지와 사이트 오류 수정에만 씁니다.
            </p>
          </Section>

          <Section title="2. 처리하는 항목">
            <RowList rows={COLLECTED} />
          </Section>

          <Section title="3. 보유 기간과 파기">
            <RowList rows={RETENTION} />
            <p>보유 기간이 지난 정보는 운영 데이터베이스에서 삭제합니다. 백업 및 공식 메일함에 남는 사본은 위 표를 따릅니다.</p>
          </Section>

          <Section title="4. 제3자 제공">
            <p>개인정보를 제3자에게 제공하지 않습니다. 5항의 외부 서비스 이용과 법령에 따라 요구받는 경우는 예외입니다.</p>
          </Section>

          <Section title="5. 외부 서비스 이용과 국외 이전">
            <RowList rows={THIRD_PARTIES} />
          </Section>

          <Section title="6. 쿠키와 브라우저 저장소">
            <RowList rows={STORAGE} />
          </Section>

          <Section title="7. 이용자의 권리">
            <p>
              언제든 자신의 개인정보를 열람·정정·삭제하거나 처리 정지를 요청할 수 있습니다. 회원 정보 일부는{' '}
              <Link to="/settings" className={linkClass}>설정</Link>에서 직접 고칠 수 있고, 탈퇴와 그 밖의 요청은{' '}
              <a href={`mailto:${CONTACT}`} className={linkClass}>{CONTACT}</a>로 보내 주세요. 본인 확인 뒤 지체 없이
              처리합니다.
            </p>
          </Section>

          <Section title="8. 안전성 확보 조치">
            <p>
              비밀번호와 인증 코드는 복원할 수 없게 암호화해 저장합니다. 모든 통신은 HTTPS로 암호화합니다. 연락처와
              지원서는 관리자 권한을 가진 운영진만 볼 수 있습니다. 이름과 활동 기록(글, 출석, 모임 등)은 로그인한
              회원 화면에서 다른 회원에게 보일 수 있습니다. 백업 파일은 서버 관리자만 읽을 수 있습니다.
            </p>
          </Section>

          <Section title="9. 개인정보 보호책임자">
            <p>
              동아리 회장이 개인정보 보호책임자를 맡습니다. 문의:{' '}
              <a href={`mailto:${CONTACT}`} className={linkClass}>{CONTACT}</a>
            </p>
            <p>
              개인정보 침해에 대한 상담은 개인정보침해신고센터(privacy.kisa.or.kr, 국번 없이 118)나
              개인정보분쟁조정위원회(www.kopico.go.kr, 1833-6972)에 할 수 있습니다.
            </p>
          </Section>

          <Section title="10. 시행일">
            <p>이 방침은 {EFFECTIVE_DATE}부터 적용합니다. 내용이 바뀌면 이 페이지와 공지사항으로 알립니다.</p>
          </Section>
        </article>
      </section>
    </div>
  )
}
