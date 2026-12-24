// Bitmap data for the retro home (icons and the wallpaper wordmark); drawn by pixel.tsx.

export const PAL: Record<string, string> = { k: '#10161d', w: '#ffffff', y: '#ffd54a', Y: '#b8860b', b: '#2c63b8', c: '#34a3a8', m: '#8794a3', g: '#33e08a', r: '#d8412f' }

export const ART = {
  folder: [
    '.kkkkkk.........', 'kwyyyyyk........', 'kwyyyyyykkkkkkk.', 'kwyyyyyyyyyyyyyk', 'kwyyyyyyyyyyyyYk', 'kwyyyyyyyyyyyyYk',
    'kwyyyyyyyyyyyyYk', 'kwyyyyyyyyyyyyYk', 'kwyyyyyyyyyyyyYk', 'kwyyyyyyyyyyyyYk', 'kYYYYYYYYYYYYYYk', '.kkkkkkkkkkkkkk.',
  ],
  app: [
    'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbwbk', 'kkkkkkkkkkkkkkkk', 'kwwwwwwwwwwwwwwk', 'kwcccwwwwwwwwwwk', 'kwcccwwmmmmmmwwk',
    'kwcccwwwwwwwwwwk', 'kwwwwwwmmmmmwwwk', 'kwwwwwwwwwwwwwwk', 'kwwwwwwwwwwwwwwk', 'kkkkkkkkkkkkkkkk',
  ],
  doc: [
    '.kkkkkkkkkk...', '.kwwwwwwwwkk..', '.kwwwwwwwwkwk.', '.kwbbbbbbwkkkk', '.kwwwwwwwwwwwk', '.kwbbbbbbbbwwk',
    '.kwwwwwwwwwwwk', '.kwbbbbbbbbwwk', '.kwwwwwwwwwwwk', '.kwbbbbbbwwwwk', '.kwwwwwwwwwwwk', '.kkkkkkkkkkkkk',
  ],
  term: [
    'kkkkkkkkkkkkkkkk', 'kwwwwwwwwwwwwwwk', 'kwkkkkkkkkkkkkwk', 'kwkgkkkkkkkkkkwk', 'kwkkgkkkkkkkkkwk', 'kwkgkkggggkkkkwk',
    'kwkkkkkkkkkkkkwk', 'kwkkkkkkkkkkkkwk', 'kwwwwwwwwwwwwwwk', 'kkkkkkkkkkkkkkkk',
  ],
  book: [
    'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbwk', 'kbyyyybbbbbbbbwk', 'kbyyyybbbbbbbbwk', 'kbbbbbbbbbbbbbwk', 'kbwwwwwwwwwwbbwk',
    'kbbbbbbbbbbbbbwk', 'kbwwwwwwwbbbbbwk', 'kbbbbbbbbbbbbbwk', 'kbbbbbbbbbbbbbwk', 'kwwwwwwwwwwwwwwk', 'kkkkkkkkkkkkkkkk',
  ],
  glass: ['kkkkkkkk', 'kwwwwwwk', '.kwwwwk.', '..kwwk..', '...kk...', '...kk...', '..kYYk..', '.kYYYYk.', 'kYYYYYYk', 'kkkkkkkk'],
} as const

// The wallpaper wordmark: COM's in a 5x7 bitmap face, three layers (letters, hard shadow, dithered shadow) that move apart with scroll and pointer.
const GLYPH: Record<string, string[]> = {
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  "'": ['.#', '.#', '#.', '..', '..', '..', '..'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
}
const WORD = ['C', 'O', 'M', "'", 's']
export const WORD_COLS = WORD.reduce((n, ch) => n + GLYPH[ch][0].length + 1, -1)

function wordPath() {
  let d = ''
  let x0 = 0
  for (const ch of WORD) {
    GLYPH[ch].forEach((row, y) => { for (let x = 0; x < row.length; x += 1) if (row[x] === '#') d += `M${x0 + x} ${y}h1v1h-1z` })
    x0 += GLYPH[ch][0].length + 1
  }
  return d
}
export const WORD_D = wordPath()

