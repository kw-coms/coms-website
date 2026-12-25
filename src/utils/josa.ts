// Digits by how they are read: 영 일 삼 육 칠 팔 end in a consonant.
const DIGIT_FINAL: Record<string, string> = { 0: 'ㅇ', 1: 'ㄹ', 3: 'ㅁ', 6: 'ㄱ', 7: 'ㄹ', 8: 'ㄹ' }

/**
 * The particle that fits the word: josa('합', '을', '를') is '을'. Quotes and brackets at the end are skipped.
 * A word that ends in a foreign letter has no certain reading, so it gets both: '을(를)'.
 */
export function josa(word: string, afterConsonant: '을' | '이' | '은' | '과' | '으로', afterVowel: '를' | '가' | '는' | '와' | '로') {
  const last = word.replace(/[\s'"’”)\]}>.,!?…]+$/, '').at(-1) ?? ''
  const both = afterConsonant === '으로' ? '(으)로' : `${afterConsonant}(${afterVowel})`
  const code = last.charCodeAt(0) - 0xac00
  if (code >= 0 && code < 11172) {
    const final = code % 28
    // 'ㄹ' takes 로, as in 서울로.
    return final === 0 || (afterConsonant === '으로' && final === 8) ? afterVowel : afterConsonant
  }
  if (!/\d/.test(last)) return both
  const final = DIGIT_FINAL[last]
  return !final || (afterConsonant === '으로' && final === 'ㄹ') ? afterVowel : afterConsonant
}
