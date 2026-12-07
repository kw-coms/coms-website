import type { CertificationTrack } from './certificationTypes'

/**
 * One chunk per track, so a certification page downloads only the track it shows (all ten together are
 * ~400 KB gzipped). tests/certificationDirectory.test.mjs keeps these ids in step with certificationCatalog.
 */
export const certificationLoaders: Record<string, () => Promise<CertificationTrack>> = {
  sqld: () => import('./certs/sqld').then((module) => module.sqld),
  engineer: () => import('./certs/engineer').then((module) => module.engineer),
  'computer-2': () => import('./certs/computer-2').then((module) => module.computer2),
  'computer-1': () => import('./certs/computer-1').then((module) => module.computer1),
  'security-engineer': () => import('./certs/security-engineer').then((module) => module.securityEngineer),
  'it-technician': () => import('./certs/it-technician').then((module) => module.itTechnician),
  'it-industrial': () => import('./certs/it-industrial').then((module) => module.itIndustrial),
  'security-industrial': () => import('./certs/security-industrial').then((module) => module.securityIndustrial),
  'network-2': () => import('./certs/network-2').then((module) => module.network2),
  'linux-2': () => import('./certs/linux-2').then((module) => module.linux2),
}
