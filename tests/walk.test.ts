import { it, expect } from 'vitest'
import { walkSteps } from '../src/core/jump'

it('registers heads and measures the rear shoe at each handoff, including the loop', () => {
  const marks = Array.from({ length: 8 }, (_, i) => {
    const x = 100 + (i % 3) * 4
    return {
      face: x + 30,
      front: x + [50, 23, 0, -25][i % 4],
      back: x + [-50, -60, 0, -25][i % 4],
      y: 220 - i
    }
  })
  const steps = walkSteps(marks, 220)
  expect(steps.map((m) => m.stride)).toEqual([27, 23, 25, 25, 27, 23, 25, 25])
  expect(steps.map((m) => m.foot)).toEqual(marks.map((m) => [m.face - 30, m.y]))
})
