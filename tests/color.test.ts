import { it, expect } from 'vitest'
import { palette, toHSV, toHex } from '../src/core/color'
it('round-trips swatches, grey and hue boundaries', () => {
  for (const color of ['#000000', '#ffffff', '#787878', '#010203', '#fe4532', '#cceec7', '#74b2fa', '#ff00fe']) {
    expect(toHex(toHSV(color))).toBe(color)
  }
  expect(toHex({ h: 360, s: 1, v: 1 })).toBe('#ff0000')
})
it('ranks swatches by frequency and skips transparent pixels and similar tones', () => {
  expect(
    palette(Uint8ClampedArray.of(0, 255, 0, 1, 20, 40, 190, 255, 130, 2, 0, 255, 131, 4, 0, 255, 145, 0, 0, 255))
  ).toEqual(['#820200', '#1428be'])
})
