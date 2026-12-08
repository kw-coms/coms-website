import { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import { useAuth } from '../contexts/useAuth'
import { roleAtLeast } from '../utils/roleAccess'
import RoomTab from './booking/RoomTab'
import EquipmentTab from './booking/EquipmentTab'
import '../styles/booking.css'

type Tab = 'room' | 'equipment'
const TABS: { key: Tab; label: string }[] = [
  { key: 'room', label: '403호 예약' },
  { key: 'equipment', label: '장비 대여' },
]

/** 예약·대여: book the club room and borrow club equipment, with the manager tools in the same page. */
export default function Booking() {
  const { user } = useAuth()
  // Booking management is for officers and above; borrowing is for full members.
  const manager = roleAtLeast(user?.role, 'OFFICER')
  const fullMember = roleAtLeast(user?.role, 'USER')
  const [tab, setTab] = useState<Tab>('room')

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <section className="apple-board-shell">
        <div className="apple-board-hero px-5 py-6 sm:px-8 sm:py-8">
          <span className="coms-icon coms-board-icon" aria-hidden="true"><CalendarClock size={22} strokeWidth={2} /></span>
          <PageHeading className="apple-display mt-2 text-4xl sm:text-5xl">예약·대여</PageHeading>
          <p className="apple-copy mt-3 max-w-2xl text-base sm:text-lg">동아리방(복지관 403호)을 예약하고, 동아리 장비를 빌립니다.</p>
        </div>
        <div role="tablist" aria-label="예약·대여" className="bk-tabs">
          {TABS.map((item) => (
            <button key={item.key} type="button" role="tab" id={`bk-tab-${item.key}`} aria-selected={tab === item.key} aria-controls={`bk-panel-${item.key}`}
              tabIndex={tab === item.key ? 0 : -1} onClick={() => setTab(item.key)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  const next = tab === 'room' ? 'equipment' : 'room'
                  setTab(next)
                  document.getElementById(`bk-tab-${next}`)?.focus()
                }
              }}>
              {item.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`bk-panel-${tab}`} aria-labelledby={`bk-tab-${tab}`} className="p-4 sm:p-6">
          {tab === 'room' ? <RoomTab manager={manager} /> : <EquipmentTab manager={manager} fullMember={fullMember} />}
        </div>
      </section>
    </div>
  )
}
