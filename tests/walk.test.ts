import { it, expect, vi } from 'vitest'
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
import { walkRepair } from '../src/renderer/jump'
import { Session } from '../src/renderer/session'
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

// Side view: a narrow walker whose cape or tail is bigger than its trunk.
const N = 320
function walker(rise: (i: number) => number, back: (i: number) => [x: number, y: number, a: number, b: number] | undefined, slip = Array(8).fill(0)) {
  return Array.from({ length: 8 }, (_, i) => {
    const data = new Uint8ClampedArray(N * N * 4)
    const swing = 28 * Math.cos(i * Math.PI / 4), up = rise(i), x = 170 + slip[i], tail = back(i)
    const parts = [[x - 26, 60 - up, 52, 50], [x - 18, 105 - up, 36, 80], [x + swing - 8, 180 - up, 16, 80 + up], [x - swing - 8, 180 - up, 16, 80 + up]]
    for (let y = 0; y < N; y++)
      for (let c = 0; c < N; c++)
        if (parts.some(([l, t, w, h]) => c >= l && c < l + w && y >= t && y < t + h)
          || tail && ((c - tail[0]) / tail[2]) ** 2 + ((y - tail[1]) / tail[3]) ** 2 < 1) data[(y * N + c) * 4 + 3] = 255
    return data
  })
}
const standing = () => Array.from({ length: 8 }, () => ({ stride: 10, foot: [170, 259] as [number, number] }))
const plan = (pictures: Uint8ClampedArray[]) => balance(pictures.map(p => outline(p, N, N)), standing(), N, N, 'walk')!
const wobble = (v: number[]) => Math.max(...v) - Math.min(...v)

it('follows the trunk, not a bigger cape or tail that swings behind it', () => {
  const t = (i: number) => Math.sin(i * Math.PI / 4)
  for (const back of [(i: number) => [85 + 30 * t(i), 165, 70, 85], (i: number) => [75, 130 - 60 * t(i), 80, 45]] as Parameters<typeof walker>[1][]) {
    const still = plan(walker(() => 0, back)).corrected
    expect(wobble(still.map(f => f.foot[0]))).toBeLessThanOrEqual(4)
    expect(wobble(still.map(f => f.foot[1]))).toBeLessThanOrEqual(4)
    const slip = [0, 9, -8, 12, -5, 3, -11, 6]
    const fixed = plan(walker(() => 0, back, slip)).corrected
    expect(wobble(fixed.map((f, i) => f.foot[0] - slip[i]))).toBeLessThanOrEqual(6)
  }
})

it('keeps the feet of a bouncy walk on the ground', () => {
  const { corrected, shaky } = plan(walker(i => 10 - 10 * Math.cos(i * Math.PI / 2), () => undefined))
  expect(wobble(corrected.map(f => f.foot[1]))).toBeLessThanOrEqual(1)
  expect(shaky).toBe(false)
})

it('reads 뱀파이어 as a walker', () => expect(gait('망토를 두른 뱀파이어')).toBe('walk'))

it('changes a saved walk only when asked, and one undo puts it back', () => {
  vi.stubGlobal('window', { setTimeout: () => 0 })
  vi.stubGlobal('clearTimeout', () => {})
  try {
    const slip = [0, 9, -8, 12, -5, 3, -11, 6]
    const images = Object.fromEntries(walker(() => 0, () => undefined, slip).map((data, i) => ['p' + i, { getContext: () => ({ getImageData: () => ({ data }) }) }]))
    const strides = [2, 30, 10, 10, 10, 10, 10, 10]
    const doc = { name: '꼬마', width: N, height: N, outputWidth: N, outputHeight: N, original: 'p0', layers: [{ image: 'p0' }],
      motions: [{ kind: 'walk', id: 'w', scale: 100, frames: standing().map((f, i) => ({ ...f, stride: strides[i], id: 'c' + i, image: 'p' + i, ms: 125 })) }] }
    const s = new Session(doc as never, images as never)
    s.choose('walk')
    const saved = structuredClone(doc.motions)
    const fix = walkRepair(s, s.motion!)!
    expect(doc.motions).toEqual(saved)
    expect(s.past).toHaveLength(0)
    fix()
    expect(s.motion!.frames.map(f => 'stride' in f && f.stride)).toEqual(Array(8).fill(12))
    expect(s.motion!.frames[1].foot[0]).not.toBe(170)
    expect(s.past).toHaveLength(1)
    expect(walkRepair(s, s.motion!)).toBeUndefined()
    s.undo()
    expect(s.doc.motions).toEqual(saved)
  } finally {
    vi.unstubAllGlobals()
  }
})
