/**
 * The study hub's certification cards. Kept apart from the tracks so /study does not download every
 * question and explanation; tests/certificationDirectory.test.mjs keeps the ids in step with certificationCatalog.
 */
export interface CertificationCard {
  id: string
  title: string
  provider: string
  /** Two or three characters shown on the card tile. */
  mark: string
  focus: string
  /** Hub group, see certificationFields. */
  field: CertificationField
  /** Counts shown on the card; tests/certificationDirectory.test.mjs keeps them equal to the track data. */
  topics: number
  written: number
  practical: number
}

export type CertificationField = 'dev' | 'security' | 'network' | 'office'

export const certificationFields: { id: CertificationField; label: string; note: string }[] = [
  { id: 'dev', label: '개발·데이터', note: '프로그래밍, 소프트웨어 개발, 데이터베이스' },
  { id: 'security', label: '보안', note: '시스템·네트워크·애플리케이션 보안' },
  { id: 'network', label: '네트워크·리눅스', note: '네트워크 구축, 서버 운영' },
  { id: 'office', label: '사무', note: '스프레드시트와 데이터베이스 활용' },
]

export const certificationCards: CertificationCard[] = [
  { id: 'engineer', title: '정보처리기사', provider: '한국산업인력공단', mark: '정처', focus: '소프트웨어 설계·개발, 데이터베이스 구축, 프로그래밍 언어 활용, 정보시스템 구축관리', field: 'dev', topics: 49, written: 234, practical: 32 },
  { id: 'it-industrial', title: '정보처리산업기사', provider: '한국산업인력공단', mark: '산기', focus: '정보시스템 기반 기술, 프로그래밍 언어 활용, 데이터베이스 활용', field: 'dev', topics: 11, written: 86, practical: 26 },
  { id: 'it-technician', title: '프로그래밍기능사', provider: '한국산업인력공단', mark: '기능', focus: '프로그래밍 언어, 응용SW기초기술, SQL 활용, 작업형 실기', field: 'dev', topics: 13, written: 75, practical: 20 },
  { id: 'sqld', title: 'SQLD', provider: '한국데이터산업진흥원', mark: 'SQL', focus: '데이터 모델링과 SQL 기본·활용', field: 'dev', topics: 32, written: 141, practical: 17 },
  { id: 'security-engineer', title: '정보보안기사', provider: '한국방송통신전파진흥원', mark: '보안', focus: '시스템·네트워크·애플리케이션 보안, 정보보안 일반, 관리 및 법규', field: 'security', topics: 45, written: 223, practical: 27 },
  { id: 'security-industrial', title: '정보보안산업기사', provider: '한국방송통신전파진흥원', mark: '보안', focus: '시스템·네트워크·애플리케이션 보안, 암호와 무결성, 탐지와 대응', field: 'security', topics: 12, written: 83, practical: 21 },
  { id: 'network-2', title: '네트워크관리사 2급', provider: '한국정보통신자격협회', mark: 'Net', focus: '네트워크 일반, TCP/IP 서브넷·라우팅, NOS 서비스, 운용기기', field: 'network', topics: 11, written: 86, practical: 27 },
  { id: 'linux-2', title: '리눅스마스터 2급', provider: '한국정보통신진흥협회', mark: '$_', focus: '리눅스 일반, 파일 시스템·권한·Shell, 프로세스·패키지, 인터넷 서비스', field: 'network', topics: 15, written: 117, practical: 24 },
  { id: 'computer-1', title: '컴퓨터활용능력 1급', provider: '대한상공회의소', mark: '컴활', focus: '컴퓨터 일반, 스프레드시트 함수·분석, 데이터베이스 쿼리·폼·보고서', field: 'office', topics: 13, written: 102, practical: 28 },
  { id: 'computer-2', title: '컴퓨터활용능력 2급', provider: '대한상공회의소', mark: '컴활', focus: '컴퓨터 일반, 스프레드시트 셀·함수·데이터 분석', field: 'office', topics: 20, written: 136, practical: 41 },
]
