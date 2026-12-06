import { primaryCertificationTracks } from './certificationTracks'
import { foundationTracks } from './certificationFoundationTracks'
import type { CertificationTrack } from './certificationTypes'

export const certificationTracks: Record<string, CertificationTrack> = { ...primaryCertificationTracks, ...foundationTracks }
