import { createPortal } from 'react-dom'
import { addressRows, termRows, type BookletMember, type BookletTerm } from './rosterBooklet'
import '../../styles/roster-booklet.css'

// 화면에는 보이지 않고 인쇄할 때만 나타난다. body 바로 아래에 붙여 앱의 나머지(메뉴·푸터·떠 있는 버튼)를
// 인쇄 CSS 한 줄로 통째로 숨긴다.
export default function RosterBooklet({ members, terms }: { members: BookletMember[]; terms: BookletTerm[] }) {
  return createPortal(
    <div className="coms-booklet" data-testid="roster-booklet">
      <section>
        <h1>역대 회장단</h1>
        <table aria-label="역대 회장단">
          <thead><tr><th>연도</th><th>회장</th><th>부회장</th></tr></thead>
          <tbody>
            {termRows(terms).map((row, index) => (
              <tr key={index}><td className="y">{row.year}</td><td>{row.presidents}</td><td>{row.vices}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <p className="sub">광운대학교 컴퓨터 연구회</p>
        <h1>COM's 주소록</h1>
        <table aria-label="COM's 주소록">
          <thead><tr><th>이름</th><th>기수</th><th>이메일</th><th>전화</th></tr></thead>
          <tbody>
            {addressRows(members).map((row, index) => (
              <tr key={index}><td className="n">{row.name}</td><td className="g">{row.generation}</td><td className="e">{row.email}</td><td className="p">{row.phone}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>,
    document.body,
  )
}
