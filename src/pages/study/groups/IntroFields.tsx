import type { GroupWrite } from '../../../services/studyGroupApi'
import { levelLabels } from './studyGroupHelpers'

/** What a study says about itself before anyone applies; shared by the proposal and the edit form. */
export default function IntroFields({ value, onChange }: { value: GroupWrite; onChange: (patch: Partial<GroupWrite>) => void }) {
  return <>
    <label>난이도 <select value={value.level ?? 'NONE'} onChange={event => onChange({ level: event.target.value as GroupWrite['level'] })}><option value="NONE">제한 없음</option>{Object.entries(levelLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>추천 대상 <textarea rows={2} maxLength={500} value={value.audience ?? ''} onChange={event => onChange({ audience: event.target.value })} placeholder="예: 파이썬 문법은 알지만 알고리즘은 처음인 분" /></label>
    <label>참여 준비 <textarea rows={2} maxLength={1000} value={value.preparation ?? ''} onChange={event => onChange({ preparation: event.target.value })} placeholder="예: 노트북, 백준 계정" /></label>
  </>
}
