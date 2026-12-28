import { expect, it } from 'vitest'
import { coverage, penRadius, steady } from '../src/core/brush'
const a = { x: 0, y: 0, radius: 10 },
  b = { x: 10, y: 0, radius: 2 }
it('leaves a mouse at full size and interpolates pen width', () => {
  expect(penRadius(20, 0.2, false)).toBe(10)
  expect(penRadius(20, 0.2, true)).toBe(2)
  expect(coverage(a, b, 5, 5, 0)).toBe(1)
  expect(coverage(a, b, 5, 7, 0)).toBe(0)
})
it('keeps the core solid and fades a soft edge', () => {
  expect(coverage(a, a, 0, 0, 100)).toBe(1)
  expect(coverage(a, a, 5.5, 0, 100)).toBeCloseTo(0.5)
  expect(coverage(a, a, 9, 0, 0)).toBe(1)
  expect(coverage(a, a, 11, 0, 100)).toBe(0)
})
it('reduces sudden movement only when stabilization is on', () => {
  expect(steady(a, b, 0)).toEqual(b)
  expect(steady(a, b, 100).x).toBeCloseTo(1.5)
})
