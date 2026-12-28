import { it, expect } from 'vitest'
import { walkSteps } from '../src/core/jump'

it('registers heads and measures the rear shoe at each handoff, including the loop', () => {
  const marks = Array.from({ length: 8 }, (_, i) => {
    const x = 100 + (i % 3) * 4
    return {
      body: x + 30,
      front: x + [50, 23, 0, -25][i % 4],
      back: x + [-50, -60, 0, -25][i % 4],
      y: 220 - i
    }
  })
  const steps = walkSteps(marks, 220)
  expect(steps.map((m) => m.stride)).toEqual([27, 23, 25, 25, 27, 23, 25, 25])
  expect(steps.map((m) => m.foot)).toEqual(marks.map((m) => [m.body - 30, m.y]))
})

import { balance, cadence, gait, outline } from '../src/core/walk'
import { fitWalk } from '../src/core/turn'

const cuts = (strides: number[]) => strides.map(stride => ({ stride, foot: [50, 90] as [number, number] }))

it('keeps both boundary beats, falls back for the whole loop outside them, and ignores fins and wings', () => {
  const valid = cuts([6, 16, 8, 10, 10, 10, 10, 10])
  expect(cadence(valid, 100).map(f => f.ms)).toEqual([75, 200, 100, 125, 125, 125, 125, 125])
  for (const n of [5, 17]) {
    const frames = cuts([n, 20 - n, 10, 10, 10, 10, 10, 10])
    expect(cadence(frames, 100).every(f => f.ms === 125 && f.stride === 10)).toBe(true)
  }
  expect(cadence(valid, 100, 24).every(f => f.ms === 125 && f.stride === 24)).toBe(true)
  expect(gait('헤엄치는 새끼 고래')).toBe('float')
  expect(gait('배로 기어가는 뱀')).toBe('crawl')
})

it('registers a sliding torso through the loop even as the wing changes the bottom edge', () => {
  const frames = cuts(Array(8).fill(10))
  const shapes = frames.map((f, i) => {
    const data = new Uint8ClampedArray(100 * 100 * 4)
    const x = 20 + i * 3, y = 28 - i * 2
    const fill = (l: number, t: number, w: number, h: number) => {
      for (let a = t; a < t + h; a++)
        for (let b = l; b < l + w; b++) data[(a * 100 + b) * 4 + 3] = 255
    }
    fill(x, y, 40, 40)
    fill(x + 40, y + 20, 18, i % 2 ? 55 : 4)
    f.foot[1] = y + (i % 2 ? 74 : 39)
    return outline(data, 100, 100)
  })
  const plan = balance(shapes, frames, 100, 100, 'float')!
  expect(plan.shaky).toBe(true)
  expect(plan.corrected.map((f,i) => [f.foot[0] - i * 3, f.foot[1] + i * 2])).toEqual(Array(8).fill(plan.corrected[0].foot))
  expect(balance(shapes, plan.corrected, 100, 100, 'float')?.shaky).toBe(false)
  const blank = outline(new Uint8ClampedArray(40000), 100, 100)
  expect(balance([blank, ...shapes.slice(1)], frames, 100, 100, 'walk')).toBeUndefined()
})

it('fits both wide heads and tails with the same shift and scale across the loop', () => {
  const cells = [25, 12].map(x => ({ mark: { x, y: 91, tip: 3 }, reach: [2, 170, 102] }))
  const height = fitWalk(cells, 90)
  expect(cells[0].mark.x - cells[1].mark.x).toBe(13)
  for (const {mark, reach} of cells) {
    expect(mark.x - reach[0]).toBeLessThan(height * 0.75)
    expect(reach[1] + 1 - mark.x).toBeLessThan(height * 0.75)
    expect(mark.y - mark.tip).toBeLessThan(height * 1.25)
    expect(reach[2] + 1 - mark.y).toBeLessThan(height * 0.25)
  }
})
