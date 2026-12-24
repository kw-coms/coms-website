import type { CSSProperties } from 'react'

// 5x7 dot-matrix wordmark. Pure SVG: scales exactly, needs no font, and every lit dot can glow like a phosphor.
const GLYPH: Record<string, string[]> = {
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  "'": ['.#', '.#', '#.', '..', '..', '..', '..'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
}
const WORD = ['C', 'O', 'M', "'", 's']
const DOTS = (() => {
  const dots: { x: number; y: number }[] = []
  let x = 0
  for (const ch of WORD) {
    const g = GLYPH[ch]
    g.forEach((row, y) => [...row].forEach((c, i) => { if (c === '#') dots.push({ x: x + i, y }) }))
    x += g[0].length + 1
  }
  return { dots, cols: x - 1 }
})()

export function Wordmark({ outline = false }: { outline?: boolean }) {
  const { dots, cols } = DOTS
  return (
    <svg className={`tm-mark${outline ? ' tm-mark--outline' : ''}`} viewBox={`-0.5 -0.5 ${cols + 1} 8`} aria-hidden="true" focusable="false">
      {dots.map((d, k) => <rect key={k} x={d.x + 0.07} y={d.y + 0.07} width={0.86} height={0.86} rx={0.1} style={{ '--c': d.x } as CSSProperties} />)}
    </svg>
  )
}
