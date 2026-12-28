import { it, expect } from 'vitest'
import { cuts } from '../src/renderer/uiScene'
import { fillChoice, patternScale, tooNarrow, barClip, splitUi, tailGap, tailOverlap, tailShowsThrough, matchTail, guides, uneven } from '../src/core/ui'
import { piece, dimensions, type Piece } from '../src/shared/ui'

function solid(key: Piece) {
  const [w, h] = dimensions[key]
  return new Uint8ClampedArray(w * h * 4).fill(255)
}

it('keeps the W305 minimum visible inside a rounded fill and never fills an empty bar', () => {
  expect(barClip(152, 0, 12)).toEqual({ cut: 0, offset: 0 })
  expect(barClip(152, 1, 12)).toEqual({ cut: 4, offset: 74 })
  expect(barClip(152, 50, 12)).toEqual({ cut: 76, offset: 0 })
  expect(barClip(152, 100, 12)).toEqual({ cut: 152, offset: 0 })
  expect(barClip(3, 1, 12)).toEqual({ cut: 3, offset: 0 })
})

it('reports the gap after moving the bottom guide and joins on request only', () => {
  const body = solid('bubble'),
    tail = solid('bubble-tail')
  tail.fill(0, 0, 34 * 84 * 4)
  expect(tailGap(body, tail, 40)).toBe(0)
  expect(tailGap(body, tail, 10)).toBe(24)
  expect(tailGap(body, matchTail(body, tail, 10), 10)).toBe(0)
  expect(tailGap(body, tail, 10)).toBe(24)
})

it('avoids a one-pixel step even at a partial repeat, flags a manual cut through it', () => {
  const data = solid('bubble')
  for (let y = 116; y < 144; y++) data[(y * 288 + 287) * 4 + 3] = 0
  const slice = guides('bubble', data)
  expect(uneven('bubble', data, slice)).toEqual([-1, -1])
  expect(uneven('bubble', data, [40, 40, 40, 20])[1]).toBe(116)
  expect(fillChoice('bubble', data, [40, 40, 40, 20]).stretch).toBe(true)
})

it('cuts three columns by shape, leaves the source intact and rejects a merged sheet', () => {
  const width = 90,
    height = 120,
    data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < 12; i++) {
    const x = (i % 3) * 30 + 4,
      y = Math.floor(i / 3) * 30 + 5
    for (let j = 0; j < 20; j++) data.fill(251, 4 * ((y + j) * width + x), 4 * ((y + j) * width + x + 20))
  }
  const source = { width, height, data }
  const parts = splitUi(source, 'all')
  expect(parts.map((p) => p.name)).toEqual(piece.options)
  for (const p of parts) expect([p.width, p.height]).toEqual(dimensions[p.name])
  expect(parts[0].data[3]).toBe(251)
  expect(parts[0].data[4 * (100 * 288 + 100) + 3]).toBe(255)
  expect(data.includes(255)).toBe(false)
  data.fill(255)
  expect(() => splitUi(source, 'all')).toThrow('투명하지')
  expect(() => splitUi(source, 'heart-empty')).toThrow('투명하지')
})

function sheet(width: number, height: number, boxes: number[][]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (const [x, y, w, h, alpha = 255] of boxes)
    for (let j = y; j < y + h; j++) data.fill(alpha, 4 * (j * width + x), 4 * (j * width + x + w))
  return { width, height, data }
}
const grid = Array.from({ length: 12 }, (_, i) => [(i % 3) * 100 + 20, Math.floor(i / 3) * 100 + 20, 60, 60])

it('names a missing or merged piece and refuses another grid', () => {
  expect(() => splitUi(sheet(300, 400, []), 'all')).toThrow('창 그림이')
  // A stray mark elsewhere must not make up for the missing fill.
  const missing = [...grid.filter((_, i) => i !== 7), [2, 2, 10, 10]]
  expect(() => splitUi(sheet(300, 400, missing), 'all')).toThrow('채움 그림이')
  expect(() => splitUi(sheet(300, 400, [...grid, [60, 40, 80, 4]]), 'all')).toThrow('빠졌거나')
  const wide = Array.from({ length: 12 }, (_, i) => [(i % 4) * 100 + 20, Math.floor(i / 4) * 100 + 20, 60, 60])
  expect(() => splitUi(sheet(400, 300, wide), 'all')).toThrow('빠졌거나')
})

it('keeps a detached ornament, the soft rim and a small single piece', () => {
  const star = splitUi(sheet(300, 400, [...grid, [4, 4, 10, 10]]), 'all')[0]
  expect(star.data[3]).toBe(255)
  expect(star.data[4 * 100 + 3]).toBe(0)
  const rim = splitUi(sheet(200, 200, [[39, 39, 58, 58, 60], [40, 40, 56, 56]]), 'heart-full')[0]
  expect(rim.data[4 * 28 + 3]).toBeLessThan(255)
  expect(splitUi(sheet(1254, 1254, [[590, 590, 70, 70]]), 'pointer')).toHaveLength(1)
})

it('does not squash a wide heart or a tall pointer', () => {
  const heart = splitUi(sheet(300, 300, [[40, 60, 200, 100]]), 'heart-full')[0].data
  expect([13, 14, 41, 42].map((y) => heart[4 * (y * 56 + 28) + 3])).toEqual([0, 255, 255, 0])
})

it('repeats a plain strip when a corner ornament reaches past the centre', () => {
  const data = solid('window')
  for (let y = 0; y < 50; y++)
    for (let x = 0; x < 170; x++) if ((x + y) % 7 < 4) data.fill(40, 4 * (y * 288 + x), 4 * (y * 288 + x) + 3)
  const [left, , right] = guides('window', data)
  expect(left).toBeGreaterThanOrEqual(168)
  expect(288 - left - right).toBeGreaterThan(80)
})

it('stretches a gradient, repeats flat paper with textured trim and ignores transparent RGB', () => {
  const data = solid('window')
  for (let x = 0; x < 288; x++) data[4 * x] = x % 32
  expect(fillChoice('window', data, [124, 112, 52, 76]).stretch).toBe(false)
  for (let i = 0; i < data.length; i += 4) data[i] = Math.floor(i / 4 / 288 / 4)
  expect(fillChoice('window', data, [132, 116, 116, 96]).stretch).toBe(true)
  for (let i = 3; i < data.length; i += 4) data[i] = 0
  expect(fillChoice('window', data, [132, 116, 116, 96]).stretch).toBe(false)
})

it('keeps the corners pixel for pixel in both modes and clips a short end', () => {
  expect(cuts(10, 2, 3, 13)).toEqual([
    [0, 0, 2, 2],
    [2, 2, 5, 5],
    [2, 7, 3, 3],
    [7, 10, 3, 3]
  ])
  expect(cuts(10, 2, 3, 13, true)).toEqual([
    [0, 0, 2, 2],
    [2, 2, 5, 8],
    [7, 10, 3, 3]
  ])
  for (const stretch of [false, true])
    expect(cuts(10, 2, 3, 4, stretch)).toEqual([
      [0, 0, 2, 2],
      [8, 2, 2, 2]
    ])
})

it('covers the measured outline with paper while leaving the edge ink translucent', () => {
  const body = solid('bubble'),
    tail = solid('bubble-tail')
  const [w, h] = dimensions.bubble
  for (let i = 4 * w * (h - 8); i < body.length; i += 4) body.set([30, 10, 5, 255], i)
  const bottom = tailOverlap(body)
  expect(bottom).toBe(9)
  tail.set([30, 10, 5, 170], 0)
  tail.set([246, 240, 221, 50], 42 * 4)
  expect(tailShowsThrough(body, tail, bottom)).toBe(false)
  for (let x = 40; x <= 44; x++) tail[4 * (84 + x) + 3] = 163
  expect(tailGap(body, tail, bottom)).toBe(0)
  expect(tailShowsThrough(body, tail, bottom)).toBe(true)
  const joined = matchTail(body, tail, bottom)
  expect(tailShowsThrough(body, joined, bottom)).toBe(false)
  expect(joined[3]).toBe(170)
  expect(joined[42 * 4 + 3]).toBe(255)
  expect(tail[42 * 4 + 3]).toBe(50)
})

it('tells a slow glow from grain and dots, and warns only when a pattern grows', () => {
  const slice: [number, number, number, number] = [28, 28, 28, 28]
  function paint(tone: (x: number, y: number) => number) {
    const data = solid('window')
    for (let i = 0; i < data.length; i += 4) data[i] = tone((i / 4) % 288, Math.floor(i / 4 / 288))
    return data
  }
  const glow = paint((x, y) => 250 - 24 * Math.hypot((x - 144) / 144, (y - 136) / 136))
  const dots = paint((x, y) => (Math.hypot((x % 20) - 10, (y % 20) - 10) < 5 ? 205 : 235))
  const grain = paint((x, y) => 230 + ((x * 7919 + y * 104729 + x * y * 31) % 21))
  const flat = paint(() => 230)
  expect(fillChoice('window', glow, slice).stretch).toBe(true)
  expect(fillChoice('window', dots, slice).stretch).toBe(false)
  expect(fillChoice('window', grain, slice).stretch).toBe(false)
  expect(patternScale('window', dots, slice, 752, 500)).toBe(3)
  expect(patternScale('window', glow, slice, 1420, 684)).toBe(1)
  expect(patternScale('window', flat, slice, 1420, 684)).toBe(1)
  expect(tooNarrow('window', [143, 101, 143, 168])).toBe(true)
  expect(tooNarrow('bar-frame', [108, 20, 119, 23])).toBe(false)
})

// Rows from the bottom edge up: ink, other colours or paper.
function lined(paint: (d: number, x: number, y: number) => number[]) {
  const [w, h] = dimensions.bubble,
    out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(paint(h - y, x, y), 4 * (y * w + x))
  return out
}
const paper = [218, 206, 251, 255],
  dark = [60, 28, 26, 255]

it.each([
  ['thick', 27, (d: number) => (d < 27 ? dark : paper)],
  ['double', 14, (d: number) => (d < 6 || (d > 10 && d < 14) ? dark : paper)],
  ['pale', 9, (d: number) => (d < 9 ? [196, 186, 232, 255] : paper)],
  ['dark paper', 9, (d: number) => (d < 9 ? [20, 18, 40, 255] : [38, 32, 62, 255])],
  ['dotted paper', 9, (d: number, x: number, y: number) => (d < 9 ? dark : (x % 24) + (y % 24) < 12 ? [90, 60, 160, 255] : paper)],
  ['striped paper', 9, (d: number, _x: number, y: number) => (d < 9 ? dark : y % 10 < 2 ? [150, 130, 200, 255] : paper)]
])('covers a %s outline', (_name, overlap, paint) => {
  expect(tailOverlap(lined(paint))).toBe(overlap)
})

it('joins a hollow, closed, leaning or low tail and warns before', () => {
  const body = lined((d) => (d < 9 ? dark : paper)),
    [w, h] = dimensions['bubble-tail']
  const make = (paint: (x: number, y: number) => number[] | null, lean = 0) => {
    const out = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const inside = (1 - y / h) * 41 - Math.abs(x + 0.5 - 42 - lean * y)
        if (inside > 0) out.set((inside < 5 ? dark : paint(x, y)) ?? [0, 0, 0, 0], 4 * (y * w + x))
      }
    return out
  }
  const hollow = (rows: number) => make((x, y) => (Math.abs(x - 42) < 30 && y < rows ? null : paper))
  const closed = make((_x, y) => (y < 4 ? dark : paper))
  const leaning = make((_x, y) => (y < 3 ? [...paper.slice(0, 3), 60] : paper), 1)
  const plain = make(() => paper)
  const low = new Uint8ClampedArray(plain.length)
  low.set(plain.subarray(0, plain.length - 6 * w * 4), 6 * w * 4)
  for (const tail of [hollow(4), hollow(14), closed, leaning, low]) {
    const before = tail.slice()
    expect(tailShowsThrough(body, tail, 9)).toBe(true)
    expect(tailShowsThrough(body, matchTail(body, tail, 9), 9)).toBe(false)
    expect(tail).toEqual(before)
  }
  expect(tailShowsThrough(body, plain, 9)).toBe(false)
})
