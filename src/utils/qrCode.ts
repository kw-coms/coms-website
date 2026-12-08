// A small QR Code encoder (byte mode, error correction level M, versions 1-10, so up to 213 bytes).
// Written here because the site has no QR dependency and the room QR is the only use. The layout,
// Reed-Solomon and mask rules follow ISO/IEC 18004; see tests/qrCode.test.mjs.

const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26] // level M, by version
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
const MAX_VERSION = 10
const FORMAT_M = 0

const bit = (value: number, index: number) => ((value >>> index) & 1) !== 0

function alignmentPositions(version: number): number[] {
  if (version === 1) return []
  const count = Math.floor(version / 7) + 2
  const size = version * 4 + 17
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
  const result = [6]
  for (let i = 0, pos = size - 7; i < count - 1; i++, pos -= step) result.splice(1, 0, pos)
  return result
}

function rawCodewords(version: number): number {
  let modules = (16 * version + 128) * version + 64
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2
    modules -= (25 * count - 10) * count - 55
    if (version >= 7) modules -= 36
  }
  return Math.floor(modules / 8)
}

const dataCapacity = (version: number) => rawCodewords(version) - ECC_PER_BLOCK[version] * BLOCKS[version]

function gfMultiply(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function rsDivisor(degree: number): number[] {
  const result: number[] = new Array(degree - 1).fill(0)
  result.push(1)
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j], root)
      if (j + 1 < result.length) result[j] ^= result[j + 1]
    }
    root = gfMultiply(root, 0x02)
  }
  return result
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result: number[] = new Array(divisor.length).fill(0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    divisor.forEach((coef, i) => { result[i] ^= gfMultiply(coef, factor) })
  }
  return result
}

function encodeData(bytes: number[], version: number): number[] {
  const bits: number[] = []
  const push = (value: number, length: number) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1) }
  push(0b0100, 4)
  push(bytes.length, version <= 9 ? 8 : 16)
  bytes.forEach((b) => push(b, 8))
  const capacityBits = dataCapacity(version) * 8
  push(0, Math.min(4, capacityBits - bits.length))
  push(0, (8 - (bits.length % 8)) % 8)
  const codewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) codewords.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let pad = 0xec; codewords.length < dataCapacity(version); pad ^= 0xec ^ 0x11) codewords.push(pad)
  return codewords
}

function interleave(data: number[], version: number): number[] {
  const numBlocks = BLOCKS[version]
  const eccLen = ECC_PER_BLOCK[version]
  const raw = rawCodewords(version)
  const shortBlocks = numBlocks - (raw % numBlocks)
  const shortLen = Math.floor(raw / numBlocks)
  const divisor = rsDivisor(eccLen)
  const blocks: number[][] = []
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < shortBlocks ? 0 : 1))
    k += dat.length
    const ecc = rsRemainder(dat, divisor)
    if (i < shortBlocks) dat.push(0)
    blocks.push(dat.concat(ecc))
  }
  const result: number[] = []
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((block, j) => { if (i !== shortLen - eccLen || j >= shortBlocks) result.push(block[i]) })
  }
  return result
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

function penalty(m: boolean[][]): number {
  const size = m.length
  let score = 0
  const lines: string[] = []
  for (let a = 0; a < size; a++) {
    for (const horizontal of [true, false]) {
      let run = 1
      let text = ''
      for (let b = 0; b < size; b++) {
        const v = horizontal ? m[a][b] : m[b][a]
        text += v ? '1' : '0'
        if (b > 0) {
          const prev = horizontal ? m[a][b - 1] : m[b - 1][a]
          if (v === prev) { run++; if (run === 5) score += 3; else if (run > 5) score++ } else run = 1
        }
      }
      lines.push(text)
    }
  }
  for (const text of lines) {
    for (const pattern of ['00001011101', '10111010000']) {
      for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) score += 40
    }
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const v = m[y][x]
    if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) score += 3
  }
  const dark = m.flat().filter(Boolean).length
  const total = size * size
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10
  return score
}

/** The modules of the QR code for `text` (true = dark), without the quiet zone. */
export function qrModules(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text))
  let version = 1
  while (version <= MAX_VERSION && 4 + (version <= 9 ? 8 : 16) + bytes.length * 8 > dataCapacity(version) * 8) version++
  if (version > MAX_VERSION) throw new Error('QR 코드에 담기에는 주소가 너무 깁니다.')
  const size = version * 4 + 17
  const codewords = interleave(encodeData(bytes, version), version)

  let modules: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false))
  const fixed: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false))
  const setFixed = (x: number, y: number, dark: boolean) => { modules[y][x] = dark; fixed[y][x] = true }

  for (let i = 0; i < size; i++) { setFixed(6, i, i % 2 === 0); setFixed(i, 6, i % 2 === 0) }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy))
      const x = cx + dx
      const y = cy + dy
      if (x >= 0 && x < size && y >= 0 && y < size) setFixed(x, y, dist !== 2 && dist !== 4)
    }
  }
  const align = alignmentPositions(version)
  align.forEach((ax, i) => align.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFixed(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
  }))

  const formatBits = (mask: number) => {
    const data = (FORMAT_M << 3) | mask
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    return ((data << 10) | rem) ^ 0x5412
  }
  const drawFormat = (mask: number, grid: boolean[][] = modules) => {
    const bits = formatBits(mask)
    const setFixed = (x: number, y: number, dark: boolean) => { grid[y][x] = dark; fixed[y][x] = true }
    for (let i = 0; i <= 5; i++) setFixed(8, i, bit(bits, i))
    setFixed(8, 7, bit(bits, 6))
    setFixed(8, 8, bit(bits, 7))
    setFixed(7, 8, bit(bits, 8))
    for (let i = 9; i < 15; i++) setFixed(14 - i, 8, bit(bits, i))
    for (let i = 0; i < 8; i++) setFixed(size - 1 - i, 8, bit(bits, i))
    for (let i = 8; i < 15; i++) setFixed(8, size - 15 + i, bit(bits, i))
    setFixed(8, size - 8, true)
  }
  drawFormat(0)
  if (version >= 7) {
    let rem = version
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const bits = (version << 12) | rem
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      setFixed(a, b, bit(bits, i))
      setFixed(b, a, bit(bits, i))
    }
  }

  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j
      const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert
      if (!fixed[y][x] && i < codewords.length * 8) {
        modules[y][x] = bit(codewords[i >>> 3], 7 - (i & 7))
        i++
      }
    }
  }

  let best: boolean[][] | null = null
  let bestMask = 0
  let bestScore = Infinity
  for (let mask = 0; mask < 8; mask++) {
    const trial = modules.map((row, y) => row.map((v, x) => (!fixed[y][x] && MASKS[mask](x, y) ? !v : v)))
    // Each candidate is scored with its own format bits in place, as the standard asks.
    drawFormat(mask, trial)
    const score = penalty(trial)
    if (score < bestScore) { best = trial; bestMask = mask; bestScore = score }
  }
  modules = best as boolean[][]
  drawFormat(bestMask)
  return modules
}
