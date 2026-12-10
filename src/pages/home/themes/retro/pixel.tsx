// Pixel art for the retro scroll home: small bitmaps drawn as crisp SVG rects (no image files, no fonts to load).
// Rows are strings; each character is a palette key, '.' is transparent. Everything here is decoration (aria-hidden).

import { ART, PAL, WORD_COLS, WORD_D } from './pixelData'

export function Px({ art, pal = PAL, className }: { art: readonly string[]; pal?: Record<string, string>; className?: string }) {
  const w = art[0].length
  const paths: Record<string, string> = {}
  art.forEach((row, y) => {
    let x = 0
    while (x < w) {
      const c = row[x]
      if (c === '.') { x += 1; continue }
      let e = x
      while (e < w && row[e] === c) e += 1
      paths[c] = `${paths[c] ?? ''}M${x} ${y}h${e - x}v1h-${e - x}z`
      x = e
    }
  })
  return (
    <svg className={className} viewBox={`0 0 ${w} ${art.length}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {Object.entries(paths).map(([c, d]) => <path key={c} d={d} fill={pal[c] ?? '#000'} />)}
    </svg>
  )
}

export function Wordmark() {
  const pad = 3
  return (
    <svg className="rs-word" viewBox={`0 0 ${WORD_COLS + pad} ${7 + pad}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="rs-dither" width="0.25" height="0.25" patternUnits="userSpaceOnUse"><rect width="0.125" height="0.125" /><rect x="0.125" y="0.125" width="0.125" height="0.125" /></pattern>
      </defs>
      <path className="rs-word__dither" d={WORD_D} fill="url(#rs-dither)" />
      <path className="rs-word__shadow" d={WORD_D} />
      <path className="rs-word__face" d={WORD_D} />
    </svg>
  )
}
