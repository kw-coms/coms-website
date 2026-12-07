import { itTechnician } from './certs/it-technician'
import { itIndustrial } from './certs/it-industrial'
import { securityIndustrial } from './certs/security-industrial'
import { network2 } from './certs/network-2'
import { linux2 } from './certs/linux-2'
import type { CertificationTrack } from './certificationTypes'

export const foundationTracks: Record<string, CertificationTrack> = { 'it-technician': itTechnician, 'it-industrial': itIndustrial, 'security-industrial': securityIndustrial, 'network-2': network2, 'linux-2': linux2 }
