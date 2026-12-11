import { Link } from 'react-router-dom'
import { Cpu, Database, FileSpreadsheet, Layers, Network, ShieldCheck, Shield, SquareTerminal, Table2, CodeXml } from 'lucide-react'
import type { ComponentType } from 'react'
import { certificationCards, certificationFields } from './certificationDirectory'
import { useCertProgressMap } from './certificationProgress'

const ICONS: Record<string, ComponentType<{ size?: number; 'aria-hidden'?: boolean }>> = {
  engineer: Layers, 'it-industrial': Cpu, 'it-technician': CodeXml, sqld: Database,
  'security-engineer': ShieldCheck, 'security-industrial': Shield,
  'network-2': Network, 'linux-2': SquareTerminal, 'computer-1': Table2, 'computer-2': FileSpreadsheet,
}

/** Hub: certifications grouped by field, one link per card, the member's own progress on each. */
export function CertificationHub({ owner }: { owner: string }) {
  const progress = useCertProgressMap(owner, certificationCards.map((card) => card.id))
  const totalsOf = (id: string, written: number, practical: number) => {
    const stored = progress[id]
    // The track data is not loaded here, so cap by the card's counts instead of reading each question.
    const correct = Math.min(written, Object.values(stored.q).filter((value) => value === 1).length)
    return { correct, solved: Math.min(practical, new Set(stored.p).size) }
  }
  return <div className="cert-catalog">
    <p className="cert-intro">자격증을 골라 주제별 자료를 읽고, 필기와 실무형 문제를 풀어 보세요. 푼 기록은 이 브라우저에 저장돼요.</p>
    {certificationFields.map((field) => {
      const cards = certificationCards.filter((card) => card.field === field.id)
      return <section key={field.id} className="cert-group" data-field={field.id} aria-labelledby={`cert-group-${field.id}`}>
        <div className="cert-group-head"><h2 id={`cert-group-${field.id}`}>{field.label}</h2><span>{cards.length}개 · {field.note}</span></div>
        <ul>{cards.map((card) => {
          const Icon = ICONS[card.id] ?? Layers
          const { correct, solved } = totalsOf(card.id, card.written, card.practical)
          const done = correct + solved
          const total = card.written + card.practical
          return <li key={card.id} className="cert-card">
            <span className="cert-tile" aria-hidden="true"><Icon size={22} aria-hidden /></span>
            <div className="cert-card-body">
              <h3><Link className="cert-card-link" to={`/study/certifications/${card.id}`}>{card.title}</Link></h3>
              <p className="cert-card-provider">{card.provider}</p>
              <p className="cert-card-focus">{card.focus}</p>
              <p className="cert-chips"><span>학습 주제 {card.topics}</span><span>필기 {card.written}문항</span><span>실무 {card.practical}문항</span></p>
              <div className="cert-card-progress">
                {done > 0 && <progress max={total} value={done} aria-label={`${card.title} 진행률`} />}
                <span>{done === 0 ? '아직 시작 전' : `필기 ${correct}/${card.written} · 실무 ${solved}/${card.practical}`}</span>
              </div>
            </div>
          </li>
        })}</ul>
      </section>
    })}
  </div>
}
