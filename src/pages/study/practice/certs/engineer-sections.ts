import type { CertificationSection } from '../certificationTypes'
import { designSections } from './engineer-sections-design'
import { processSections } from './engineer-sections-process'
import { dbSections } from './engineer-sections-db'
import { langSections } from './engineer-sections-lang'
import { opsSections } from './engineer-sections-ops'
import { practicalSections } from './engineer-sections-practical'

// 2027 출제기준 순서: 소프트웨어 개발 → 데이터베이스 구축 → 프로그래밍 언어 활용 → 정보시스템 구축관리 → 실기 전용
export const engineerSections: CertificationSection[] = [...designSections, ...processSections, ...dbSections, ...langSections, ...opsSections, ...practicalSections]
