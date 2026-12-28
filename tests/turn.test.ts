import { expect, it } from 'vitest'
import { preparationHeight, turnMark, turnSeam, headSpan } from '../src/core/turn'

it('keeps a raised prop out of the preparation scale and ignores outlying rows when estimating head width', () => {
  expect(preparationHeight(400, 390)).toBe(400)
  expect(preparationHeight(500, 390)).toBe(390)
  expect(preparationHeight(400)).toBe(400)
  const data = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 0; y < 85; y++) data.fill(255, 4 * (100 * y + 30), 4 * (100 * y + 70))
  data.fill(255, 4 * 2000, 4 * 2100)
  for (let y = 85; y < 100; y++) data.fill(255, 4 * (100 * y + 88), 4 * (100 * y + 96))
  expect(headSpan(data, 100)).toBe(40)
  expect(turnMark(data, 100, true).y).toBe(84)
  expect(turnMark(data, 100).y).toBe(99)
})

it('moves the cut only on the row where the swing protrudes', () => {
  const data = new Uint8ClampedArray(300 * 20 * 4)
  data.fill(255, 4 * 92, 4 * 108)
  expect(turnSeam(data, 300, 0, 10, 1)).toBeGreaterThan(107)
  expect(turnSeam(data, 300, 10, 10, 1)).toBe(100)
})
