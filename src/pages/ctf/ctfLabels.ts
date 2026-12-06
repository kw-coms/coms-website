import type { CtfCategory, CtfDifficulty } from '../../services/ctfApi'

export const CTF_CATEGORIES: Record<CtfCategory, string> = {
  WEB: '웹 해킹 기초', APP: '앱 해킹 기초', LOGS: '로그 분석', NETWORK: '네트워크 분석',
  FORENSICS: '디지털 포렌식', CRYPTO: '암호·해시', MISC: 'Misc · 기타 분석',
}

export const CTF_CATEGORY_GUIDES: Record<CtfCategory, { summary: string; chapter: string }> = {
  WEB: { summary: 'HTTP 요청과 응답, 세션, 권한 적용 기록을 점검합니다.', chapter: 'web_hacking' },
  APP: { summary: '앱 권한 선언, 로컬 저장소, 배포 구성을 점검합니다.', chapter: 'app_hacking' },
  LOGS: { summary: '로그인과 접근 기록을 대조해 이벤트의 시간 순서를 맞춥니다.', chapter: 'log_analysis' },
  NETWORK: { summary: 'DNS, TLS, 네트워크 흐름 기록을 해석합니다.', chapter: 'network_records' },
  FORENSICS: { summary: '파일 해시, 메타데이터와 타임라인을 비교해 증거를 정리합니다.', chapter: 'forensics' },
  CRYPTO: { summary: '고전 암호 퍼즐을 풀고 해시로 데이터 무결성을 확인합니다.', chapter: 'crypto_basics' },
  MISC: { summary: '파일 형식, 문자 인코딩, 서로 다른 표의 값을 분석합니다.', chapter: 'misc' },
}
export const CTF_DIFFICULTIES: Record<CtfDifficulty, string> = {
  BEGINNER: '입문', INTERMEDIATE: '중급', ADVANCED: '심화',
}
