import { it, expect } from 'vitest'
import { cuts } from '../src/renderer/uiScene'
import { fillChoice, middleScale, barClip, splitUi, tailGap, matchTail, guides, uneven } from '../src/core/ui'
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
  expect(() => splitUi(source, 'all')).toThrow('그림 수')
  expect(splitUi(source, 'heart-empty')).toHaveLength(1)
})

it('stretches a gradient, repeats flat paper with textured trim and ignores transparent RGB', () => {
  const data = solid('window')
  for (let x = 0; x < 288; x++) data[4 * x] = x % 32
  expect(fillChoice('window', data, [124, 112, 52, 76]).stretch).toBe(false)
  for (let i = 0; i < data.length; i += 4) data[i] = Math.floor(i / 4 / 288 / 4)
  expect(fillChoice('window', data, [132, 116, 116, 96]).stretch).toBe(true)
  for (let i = 3; i < data.length; i += 4) data[i] = 0
  expect(fillChoice('window', data, [132, 116, 116, 96]).stretch).toBe(false)
  expect(middleScale('window', [132, 116, 116, 96], 864, 684)).toBe(15.4)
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
