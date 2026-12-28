import { expect, it } from 'vitest'
import { fillRegion, limitFill } from '../src/core/pixels'
it('fills four-connected tones inside tolerance without wrapping or crossing diagonal gaps', () => {
  const p = Uint8ClampedArray.from([12, 10, 30, 30, 14, 30, 12, 30, 12].flatMap((r) => [r, 0, 0, 255]))
  expect(fillRegion(p, 3, 0, 2, [90, 0, 0], 1)).toBe(true)
  expect([...p.filter((_, i) => i % 4 === 0)]).toEqual([90, 90, 30, 30, 90, 30, 12, 30, 12])
  expect(fillRegion(p, 3, 0, 0, [90, 0, 0], 1)).toBe(false)
})
it('treats empty pixels as one color and alpha edges as a boundary', () => {
  const p = Uint8ClampedArray.of(0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 1)
  fillRegion(p, 3, 0, 0, [2, 4, 6], 0.5)
  expect([...p]).toEqual([2, 4, 6, 128, 2, 4, 6, 128, 0, 0, 0, 1])
})
it('blends only once even when replacement falls within tolerance', () => {
  const p = new Uint8ClampedArray(16).fill(255)
  fillRegion(p, 2, 1, 120, [55, 55, 55], 0.5)
  expect([...p]).toEqual(Array(4).fill([155, 155, 155, 255]).flat())
})
it('paints behind faint residue up to tolerance and stops at the foreground', () => {
  const p = Uint8ClampedArray.of(0, 0, 0, 0, 255, 0, 0, 10, 0, 0, 255, 80, 0, 0, 0, 0)
  fillRegion(p, 4, 0, 10, [0, 255, 0], 1)
  expect([...p]).toEqual([0, 255, 0, 255, 10, 245, 0, 255, 0, 0, 255, 80, 0, 0, 0, 0])
})
it('changes the cloth contribution in a soft edge without altering the line or crossing it', () => {
  const p = Uint8ClampedArray.from(
    [
      [100, 180, 240],
      [80, 144, 192],
      [60, 110, 140],
      [20, 40, 40],
      [100, 180, 240]
    ].flatMap((c) => [...c, 253])
  )
  fillRegion(p, 5, 0, 26, [220, 60, 40], 1)
  expect([...p.slice(0, 8)]).toEqual([220, 60, 40, 255, 176, 48, 32, 255])
  expect([...p.slice(8, 12)]).toEqual([120, 50, 40, 253])
  expect([...p.slice(12)]).toEqual([20, 40, 40, 253, 100, 180, 240, 253])
})
it('recolors disconnected pieces and their shadows in a different cut, excluding its background', () => {
  const seed = Uint8ClampedArray.of(100, 180, 240, 255)
  const p = Uint8ClampedArray.of(80, 144, 192, 255, 20, 40, 40, 255, 100, 180, 240, 0, 104, 180, 238, 255)
  expect(fillRegion(p, 4, seed, 26, [220, 60, 40], 1)).toBe(true)
  expect([...p]).toEqual([176, 48, 32, 255, 20, 40, 40, 255, 100, 180, 240, 0, 218, 60, 40, 255])
  expect(fillRegion(p, 4, seed, 26, [220, 60, 40], 1)).toBe(false)
  expect(fillRegion(p, 4, new Uint8ClampedArray(4), 26, [220, 60, 40], 1)).toBe(false)
})
it('closes a transparent seam inside matching pen ink without crossing the edge', () => {
  const p = Uint8ClampedArray.of(0, 0, 0, 0, 230, 80, 50, 140, 230, 80, 50, 255, 0, 0, 0, 0)
  fillRegion(p, 4, 0, 26, [230, 80, 50], 1)
  expect([...p]).toEqual([230, 80, 50, 255, 230, 80, 50, 255, 230, 80, 50, 255, 0, 0, 0, 0])
})
it('keeps the old color outside a lasso, including holes and cuts with different padding', () => {
  const mask = Uint8ClampedArray.from([255, 0, 128, 127, 255, 0].flatMap(a => [0, 0, 0, a]))
  const before = Uint32Array.from({ length: 12 }, (_, i) => i + 1)
  const next = new Uint32Array(12)
  limitFill(next, before, 4, { x: 1, y: 1, w: 3, h: 2, mask })
  expect([...next]).toEqual([1, 2, 3, 4, 5, 0, 7, 0, 9, 10, 0, 12])
  next.fill(0)
  limitFill(next, before, 4, { x: -1, y: 0, w: 3, h: 2, mask })
  expect([...next]).toEqual([1, 0, 3, 4, 0, 6, 7, 8, 9, 10, 11, 12])
})
it('reads the visible outline but writes only the chosen layer', () => {
  const lines = new Uint8ClampedArray(5 * 5 * 4)
  for (const i of [7, 11, 13, 17]) lines[i * 4 + 3] = 255
  const paint = new Uint8ClampedArray(lines.length)
  expect(fillRegion(lines, 5, 0, 20, [220, 20, 20], 1, paint)).toBe(false)
  expect(paint.some(Boolean)).toBe(false)
  expect(fillRegion(lines, 5, 12, 20, [220, 20, 20], 1, paint)).toBe(true)
  expect(lines[51]).toBe(0)
  expect([...paint.slice(48, 52)]).toEqual([220, 20, 20, 255])
  expect(paint[47]).toBe(0)
  lines.fill(255)
  expect(fillRegion(lines, 5, 12, 20, [90, 80, 70], 1, paint)).toBe(false)
})
