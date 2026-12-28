import { expect, it } from 'vitest'
import { fillRegion } from '../src/core/pixels'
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
