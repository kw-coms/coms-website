import { CTF_CATEGORIES, CTF_CATEGORY_GUIDES } from '../../ctf/ctfLabels'
import type { CtfCategory } from '../../../services/ctfApi'

/** The CTF room category whose guide points at this lesson (read from ctfLabels), or null when the lesson has none. */
export function ctfLinkFor(studyId: string): { to: string; label: string } | null {
  const category = (Object.keys(CTF_CATEGORY_GUIDES) as CtfCategory[]).find((key) => CTF_CATEGORY_GUIDES[key].lesson?.split('#')[0] === `/study/${studyId}`)
  return category ? { to: `/study/ctf?category=${category}`, label: CTF_CATEGORIES[category] } : null
}
