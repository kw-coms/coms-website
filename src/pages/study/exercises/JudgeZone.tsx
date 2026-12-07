import { Outlet } from 'react-router-dom'
import './judge-zone.css'

/** Layout route of the algorithm and CTF section: the A4 tokens apply to everything inside, nothing outside. */
export default function JudgeZone() {
  return <div className="judge-zone"><Outlet /></div>
}
