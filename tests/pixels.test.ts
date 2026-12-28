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
