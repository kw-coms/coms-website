import type { CtfCategory, CtfDifficulty } from '../../services/ctfApi'

export const CTF_CATEGORIES: Record<CtfCategory, string> = {
  WEB: '웹 해킹', APP: '앱 해킹', REVERSING: '리버싱',
  CRYPTO: '암호학', FORENSICS: '디지털 포렌식', NETWORK: '네트워크', LOGS: '로그 분석',
  STEGO: '스테가노그래피', MISC: '기타',
}

/** `lesson` links to the study material for the category when one exists. */
export const CTF_CATEGORY_GUIDES: Record<CtfCategory, { summary: string; lesson?: string }> = {
  WEB: { summary: 'HTTP 요청과 응답, 세션, 권한 적용 기록을 점검합니다.', lesson: '/study/web-hacking' },
  APP: { summary: '앱 권한 선언, 로컬 저장소, 배포 구성을 점검합니다.', lesson: '/study/app-hacking' },
  REVERSING: { summary: '디스어셈블리, 바이트코드, 난독화된 코드를 읽고 프로그램이 하는 일을 거꾸로 밝혀냅니다.', lesson: '/study/pwnable#reversing' },
  CRYPTO: { summary: '고전 암호부터 현대 암호의 잘못된 사용까지, 키와 평문을 되찾습니다.', lesson: '/study/security#crypto_basics' },
  FORENSICS: { summary: '파일 해시, 메타데이터와 타임라인을 비교해 증거를 정리합니다.', lesson: '/study/forensics' },
  NETWORK: { summary: 'DNS, TLS, 패킷과 네트워크 흐름 기록을 해석합니다.', lesson: '/study/security#network_records' },
  LOGS: { summary: '로그인과 접근 기록을 대조해 이벤트의 시간 순서를 맞춥니다.', lesson: '/study/log-analysis' },
  STEGO: { summary: '글자, 공백, 픽셀 값 속에 숨긴 메시지를 찾아 꺼냅니다.', lesson: '/study/forensics#stego' },
  MISC: { summary: '파일 형식, 문자 인코딩, 서로 다른 표의 값을 분석합니다.', lesson: '/study/misc' },
}
export const CTF_DIFFICULTIES: Record<CtfDifficulty, string> = {
  BEGINNER: '입문', INTERMEDIATE: '중급', ADVANCED: '심화',
}
