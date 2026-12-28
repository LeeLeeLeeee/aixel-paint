import { it, expect } from 'vitest'
import {
  clearNeighbours,
  fitSwings,
  clipped,
  currentCut,
  landmarks,
  lengths,
  misalignment,
  timings
} from '../src/core/jump'
import type { Jump } from '../src/shared/model'

function fixture(): Jump {
  return {
    id: 'jump',
    kind: 'jump',
    scale: 100,
    airMs: 780,
    frames: timings.map((ms, i) => ({ id: String(i), image: String(i), foot: [50, i === 2 ? 65 : 95], ms }))
  }
}
it('uses all five durations at the desk and only the landing duration for the game estimate', () => {
  const j = fixture()
  const game = lengths(j, true)
  expect(game).toEqual([0, 260, 260, 260, 100])
  expect([0, 259, 260, 519, 520, 779, 780, 879].map((t) => currentCut(game, t))).toEqual([
    1, 1, 2, 2, 3, 3, 4, 4
  ])
  j.frames[1].ms = 60
  j.frames[4].ms = 250
  expect(lengths(j, true)).toEqual([0, 260, 260, 260, 250])
  expect(lengths(j, false)).toEqual([110, 60, 180, 200, 250])
  expect(currentCut(lengths(j, false), 0)).toBe(0)
})
it('distinguishes the boot from a long tail resting on the ground', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4)
  expect(landmarks(data, 100, 100, 100, 100)).toBeNull()
  for (let y = 10; y <= 95; y++)
    for (let x = y >= 90 ? 0 : 55; x <= 65; x++) {
      if (y === 95 && x > 21 && x < 55) continue
      data[4 * (y * 100 + x) + 3] = 255
    }
  const m = landmarks(data, 100, 100, 100, 100)!
  expect(m.foot).toEqual([60, 95])
  expect(m.stance).toBeUndefined()
  expect(m.body).toBeGreaterThan(55)
})
it('ignores lifted feet and flags a shifted torso or mismatched ground contacts', () => {
  const j = fixture()
  const marks = j.frames.map((f) => ({ foot: [...f.foot] as [number, number], body: 50 }))
  expect(misalignment(j, marks, 100, 100)).toEqual({ ground: false, air: [] })
  j.frames[4].foot[1] -= 5
  j.frames[2].foot[0] += 20
  expect(misalignment(j, marks, 100, 100)).toEqual({ ground: true, air: [2] })
})
function sheet(boxes: [number, number, number, number][]) {
  const data = new Uint8ClampedArray(300 * 200 * 4)
  for (const [l, t, r, b] of boxes)
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) data[4 * (y * 300 + x) + 3] = 255
  return data
}
function cell(data: Uint8ClampedArray, i: number) {
  const out = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 0; y < 100; y++) {
    const start = 4 * ((y + 100 * Math.floor(i / 3)) * 300 + (i % 3) * 100)
    out.set(data.subarray(start, start + 400), y * 400)
  }
  return out
}
const inked = (data: Uint8ClampedArray) => data.filter((v, i) => i % 4 === 3 && v).length
it('fits an overhanging bag back into the pose without losing ink or covering its neighbour', () => {
  const data = sheet([
    [6, 120, 102, 180],
    [106, 110, 178, 195]
  ])
  fitSwings(data, 300)
  clearNeighbours(data, 300, 3)
  expect(inked(cell(data, 3))).toBe(96 * 60)
  expect(inked(cell(data, 4))).toBe(72 * 85)
  expect(clipped(cell(data, 3), 100, 100)).toBe(false)
})
it('leaves a loose tip at the line for the warning instead of giving it to the next pose', () => {
  const data = sheet([
    [20, 20, 80, 90],
    [94, 40, 112, 50],
    [130, 20, 180, 90]
  ])
  const before = data.slice()
  fitSwings(data, 300)
  expect(data).toEqual(before)
  clearNeighbours(data, 300, 3)
  expect([0, 1, 2].map((i) => clipped(cell(data, i), 100, 100))).toEqual([true, true, false])
})
it('stays on the planted foot when a lunge moves the body over the other one', () => {
  const data = cell(sheet([[25, 80, 35, 95], [60, 80, 70, 95], [55, 20, 90, 80]]), 0)
  expect(landmarks(data, 100, 100, 100, 100)!.foot[0]).toBe(65)
  expect(landmarks(data, 100, 100, 100, 100, 32)!.foot[0]).toBe(30)
})
it('stays between the feet when a lunge parts soles that were drawn touching', () => {
  const data = cell(sheet([[25, 80, 35, 95], [53, 80, 63, 95], [30, 20, 58, 80]]), 0)
  expect(landmarks(data, 100, 100, 100, 100)!.stance).toBe(44)
  expect(landmarks(data, 100, 100, 100, 100, 45)!.foot[0]).toBe(44)
  expect(landmarks(data, 100, 100, 100, 100, 57)!.foot[0]).toBe(58)
})
it('keeps the sole when a swinging bag reaches one row below both feet', () => {
  const data = cell(sheet([[25, 80, 35, 95], [60, 80, 70, 95], [82, 70, 92, 96]]), 0)
  expect(landmarks(data, 100, 100, 100, 100, 63)!.foot[0]).toBe(65)
})
it('keeps a tail tip out of the next pose and reports the pose it was cut from', () => {
  const data = sheet([[20, 20, 80, 90], [90, 40, 180, 60]])
  clearNeighbours(data, 300, 3)
  expect(inked(cell(data, 0))).toBe(60 * 70)
  expect([0, 1].map((i) => clipped(cell(data, i), 100, 100))).toEqual([false, true])
})
it('reports both poses when they touch, and keeps loose pieces inside their own cell', () => {
  const touching = sheet([[20, 20, 180, 90], [210, 20, 260, 60], [270, 5, 280, 15]])
  fitSwings(touching, 300)
  clearNeighbours(touching, 300, 3)
  expect([0, 1, 2].map((i) => clipped(cell(touching, i), 100, 100))).toEqual([true, true, false])
  expect(inked(cell(touching, 2))).toBe(50 * 40 + 100)
})
it('does not take a stray pixel under the figure for a foot', () => {
  const data = sheet([[40, 20, 60, 90]])
  data[4 * (97 * 300 + 5) + 3] = 255
  expect(landmarks(cell(data, 0), 100, 100, 100, 100)!.foot).toEqual([50, 89])
})

it('offers the midpoint of two feet on the same baseline for the standing pose', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 10; y <= 95; y++)
    for (let x = 30; x <= 70; x++) {
      if (y >= 85 && (x < 35 || (x > 45 && x < 55) || x > 65)) continue
      data[4 * (100 * y + x) + 3] = 255
    }
  expect(landmarks(data, 100, 100, 200, 200)?.stance).toBe(100)
})
