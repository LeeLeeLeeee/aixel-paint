import { it, expect } from 'vitest'
import { barClip, splitUi, tailGap, matchTail, guides, uneven } from '../src/core/ui'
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
