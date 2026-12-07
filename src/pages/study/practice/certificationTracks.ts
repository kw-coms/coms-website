import { sqld } from './certs/sqld'
import { engineer } from './certs/engineer'
import { computer2 } from './certs/computer-2'
import { computer1 } from './certs/computer-1'
import { securityEngineer } from './certs/security-engineer'
import type { CertificationTrack } from './certificationTypes'

export const primaryCertificationTracks: Record<string, CertificationTrack> = { sqld, engineer, 'computer-2': computer2, 'computer-1': computer1, 'security-engineer': securityEngineer }
