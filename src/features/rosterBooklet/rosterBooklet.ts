// 회지(연간 소책자)에 싣는 두 표의 순수 로직: 주소록 정렬, 전화번호 표기, 임기를 표 행으로.
// 노드 테스트(tests/rosterBooklet.test.mjs)가 그대로 불러오므로 다른 모듈을 import 하지 않는다.

export type BookletMember = { name?: string | null; generation?: string | number | null; email?: string | null; phone?: string | null }
export type BookletTerm = { year: number; officers: { role: string; name: string }[] }
export type AddressRow = { name: string; generation: string; email: string; phone: string }
export type TermRow = { year: number; presidents: string; vices: string }

const generationNumber = (value: unknown): number => {
  const digits = /\d+/.exec(String(value ?? ''))?.[0] // 첫 숫자 덩어리만: '12기(편입3)' 은 12
  return digits ? Number(digits) : Infinity // 기수가 없는 사람은 맨 뒤
}

/** 숫자·공백·하이픈만으로 된 11자리 휴대전화는 010-XXXX-XXXX 로, 메모가 붙었거나 다른 형식이면 적힌 그대로. */
export function bookletPhone(value: string | null | undefined): string {
  const text = String(value ?? '').trim()
  const digits = text.replace(/\D/g, '')
  return /^[\d\s-]+$/.test(text) && /^01\d{9}$/.test(digits) ? `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}` : text
}

/** 기수 오름차순, 같은 기수는 이름순. 기수는 '50' 이든 50 이든 '50기' 든 같은 값으로 본다. */
export function addressRows(members: BookletMember[]): AddressRow[] {
  return members
    .map((member) => ({
      name: String(member.name ?? '').trim(),
      order: generationNumber(member.generation),
      email: String(member.email ?? '').trim(),
      phone: bookletPhone(member.phone),
    }))
    .sort((a, b) => (a.order === b.order ? 0 : a.order < b.order ? -1 : 1) || a.name.localeCompare(b.name, 'ko'))
    .map(({ name, order, email, phone }) => ({ name, generation: Number.isFinite(order) ? String(order) : '', email, phone }))
}

/** 서버가 준 순서(최신 임기 먼저)를 그대로 두고, 한 임기의 회장·부회장 여럿은 쉼표로 잇는다. */
export function termRows(terms: BookletTerm[]): TermRow[] {
  const names = (term: BookletTerm, role: string) => term.officers.filter((officer) => officer.role === role).map((officer) => officer.name).join(', ')
  return terms.map((term) => ({ year: term.year, presidents: names(term, 'PRESIDENT'), vices: names(term, 'VICE_PRESIDENT') }))
}
