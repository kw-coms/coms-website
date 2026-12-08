// Imported first by main.tsx so the check-in code leaves the address before anything reads it.
import { captureRoomCodeFromAddress } from './utils/roomCode'

captureRoomCodeFromAddress()
window.addEventListener('hashchange', captureRoomCodeFromAddress)
