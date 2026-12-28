import { expect, it } from 'vitest'
import { attackTimes, paceOf, paces } from '../src/core/pace'

it('keeps the original six beats and the timing tested with the uppercut', () => {
  expect(attackTimes(6, 3)).toEqual([60, 140, 30, 100, 60, 70])
  expect(attackTimes(6, 3, 'heavy')).toEqual([60, 320, 30, 240, 60, 70])
  expect(attackTimes(6, 3, 'fast')).toEqual([40, 80, 20, 60, 40, 60])
  expect(paceOf([60, 180, 30, 100, 60, 70], 3)).toBeUndefined()
})

it('keeps all possible strike positions playable and divides time between existing phases', () => {
  for (let count = 2; count <= 8; count++) {
    for (let strike = 0; strike < count; strike++) {
      for (const key of paces) {
        const times = attackTimes(count, strike, key)
        const six = attackTimes(6, 3, key)
        expect(times.length).toBe(count)
        expect(times.every((ms) => Number.isInteger(ms) && ms >= 20)).toBe(true)
        expect(times[strike]).toBe(six[3])
        expect(times.reduce((a, b) => a + b)).toBe(six.reduce((a, b) => a + b))
        expect(paceOf(times, strike)).toBe(key)
      }
    }
  }
  expect(attackTimes(4, 1, 'heavy')).toEqual([410, 240, 60, 70])
})
