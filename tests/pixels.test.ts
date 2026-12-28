import { it, expect } from 'vitest'
import { clearBackground } from '../src/core/pixels'
it('keeps enclosed whites, diagonal gaps and row boundaries intact', () => {
  const src = Uint8ClampedArray.from(
    [250, 255, 255, 250, 0, 0, 0, 0, 255, 0, 250, 0, 0, 0, 0, 0].flatMap((v) => [v, v, v, 255])
  )
  expect(clearBackground(src, 4, 0, 5)).toBe(4)
  expect(clearBackground(src, 4, 0, 5)).toBe(0)
  expect(src[8 * 4 + 3]).toBe(255)
  expect(src[10 * 4 + 3]).toBe(255)
})
import { selectedChanges } from '../src/core/pixels'
it('merges only selected AI changes, giving a choice on simultaneous edits', () => {
  const base = Uint32Array.of(1, 2, 3, 4, 5, 6)
  const live = Uint32Array.of(8, 2, 7, 8, 9, 4)
  const ai = Uint32Array.of(0, 0, 0, 4, 9, 0)
  const mask = Uint8ClampedArray.from([0, 255, 128, 255, 255, 127].flatMap((a) => [255, 255, 255, a]))
  const mine = selectedChanges(base, live, ai, mask, false)
  expect(mine).toEqual({ pixels: Uint32Array.of(8, 0, 7, 8, 9, 4), conflicts: 1, changed: 1 })
  expect(selectedChanges(base, live, ai, mask, true)).toEqual({
    pixels: Uint32Array.of(8, 0, 0, 8, 9, 4),
    conflicts: 1,
    changed: 2
  })
})
