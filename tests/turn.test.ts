import { expect, it } from 'vitest'
import { centreQuarterWalk, quarterStep, quarterStand, preparationHeight, turnMark, turnSeam, headSpan } from '../src/core/turn'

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

it('centres a quarter stand between the two soles, even when one hides the other at the ankle', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 0; y < 90; y++) data.fill(255, 4 * (100 * y + 30), 4 * (100 * y + 70))
  for (let y = 90; y < 100; y++) data.fill(255, 4 * (100 * y + 45), 4 * (100 * y + 60))
  data.fill(255, 4 * 9140, 4 * 9143)
  data.fill(255, 4 * 9039, 4 * 9044)
  const mark = turnMark(data, 100)
  expect(mark.y).toBe(99)
  expect(quarterStand(data, 100, mark)).toMatchObject({ x: 47, y: 95 })
})

it('moves the support sole back along a 2:1 diamond in all four directions', () => {
  for (const dir of ['s', 'e', 'n', 'w'] as const) {
    const right = dir === 's' || dir === 'e'
    const pair = [50, right ? 42 : 58].map(x => {
      const data = new Uint8ClampedArray(100 * 100 * 4)
      for (let y = 0; y < 100; y++) data.fill(255, 4 * (100 * y + x - 5), 4 * (100 * y + x + 6))
      return { data, width: 100, mark: { ...turnMark(data, 100), x: 50 } }
    })
    const centre = quarterStep(pair, dir, Math.sqrt(125))
    centreQuarterWalk(pair.map(p => p.mark), [undefined, centre])
    const [a, b] = pair.map(p => p.mark)
    expect(50 - a.x + (right ? 42 : 58) - b.x).toBeCloseTo(0)
    expect((right ? -8 : 8) + a.x - b.x).toBeCloseTo(right ? -10 : 10)
    expect(a.y - b.y).toBeCloseTo(dir === 's' || dir === 'w' ? -5 : 5)
  }
})
