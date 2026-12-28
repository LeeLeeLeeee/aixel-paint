import { it, expect } from 'vitest'
import {
  clearBackground,
  selectedChanges,
  clearEditHaze,
  clearDraftHaze,
  clippedChanges
} from '../src/core/pixels'
it('keeps enclosed whites, diagonal gaps and row boundaries intact', () => {
  const src = Uint8ClampedArray.from(
    [250, 255, 255, 250, 0, 0, 0, 0, 255, 0, 250, 0, 0, 0, 0, 0].flatMap((v) => [v, v, v, 255])
  )
  expect(clearBackground(src, 4, 0, 5)).toBe(4)
  expect(clearBackground(src, 4, 0, 5)).toBe(0)
  expect(src[8 * 4 + 3]).toBe(255)
  expect(src[10 * 4 + 3]).toBe(255)
})
it('merges only selected AI changes, giving a choice on simultaneous edits', () => {
  const base = Uint32Array.of(1, 2, 3, 4, 5, 6)
  const live = Uint32Array.of(8, 2, 7, 8, 9, 4)
  const ai = Uint32Array.of(0, 0, 0, 4, 9, 0)
  const mask = Uint8ClampedArray.from([0, 255, 128, 255, 255, 127].flatMap((a) => [255, 255, 255, a]))
  const mine = selectedChanges(base, live, ai, mask, false)
  expect(mine).toEqual({ pixels: Uint32Array.of(8, 0, 7, 8, 9, 4), conflicts: 1, changed: 1 })
  expect(selectedChanges(base, live, ai, mask, true)).toEqual({
    pixels: Uint32Array.of(8, 0, 0, 8, 9, 4),
    conflicts: 1,
    changed: 2
  })
})

function alphas(...values: number[]) {
  return Uint8ClampedArray.from(values.flatMap((a) => [255, 255, 255, a]))
}
it('removes a white matte only where an opaque rim matches the next ink pixel', () => {
  const data = Uint8ClampedArray.from([
    255, 255, 255, 255, 158, 138, 148, 255, 61, 21, 41, 255, 40, 190, 180, 255
  ])
  expect(clearBackground(data, 4, 0, 26)).toBe(1)
  expect(Array.from(data.slice(4))).toEqual([61, 21, 41, 128, 61, 21, 41, 255, 40, 190, 180, 255])
})
it('clears edge-connected draft haze, keeping enclosed light, transparent gaps and glow edges', () => {
  const data = alphas(1, 8, 3, 4, 70, 6, 7, 8, 1, ...Array(27).fill(0))
  data[19 * 4 + 3] = 6
  expect(clearDraftHaze(data, 9)).toBe(4)
  expect(data[19 * 4 + 3]).toBe(6)
  expect(Array.from(data.filter((_, i) => i % 4 === 3).slice(0, 9))).toEqual([0, 0, 3, 4, 70, 6, 7, 0, 0])
})
it('keeps existing translucent areas and newly painted glass', () => {
  const ai = alphas(1, 8, 9, 5, 80, 200)
  clearEditHaze(alphas(0, 0, 0, 1, 0, 255), ai)
  expect(Array.from(ai.filter((_, i) => i % 4 === 3))).toEqual([0, 0, 9, 5, 80, 200])
})
it('widens only through connected strong changes and detects a new hand edit there', () => {
  const base = alphas(...Array(15).fill(0))
  const ai = alphas(255, 255, 255, 0, 255, 255, 255, 255, 0, 255, 0, 0, 0, 0, 255)
  const mask = alphas(255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 0)
  const cut = clippedChanges(base, ai, mask, 5)!
  expect(cut.marks).toHaveLength(1)
  expect(cut.added).toBe(4)
  expect(cut.mask).toEqual(alphas(255, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 0, 0))
  expect(clippedChanges(base, ai, cut.mask, 5)).toBeUndefined()
  const before = new Uint32Array(base.buffer),
    live = before.slice()
  live[2] = 3
  const merge = selectedChanges(before, live, new Uint32Array(ai.buffer), cut.mask, false)
  expect(merge.conflicts).toBe(1)
  expect(merge.pixels[2]).toBe(3)
  ai[3] = 7
  expect(clippedChanges(base, ai, mask, 5)).toBeUndefined()
})
it('clears faint haze without entering a solid body of the same color', () => {
  const data = Uint8ClampedArray.from([5, 5, 255, 255].flatMap((a) => [200, 40, 40, a]))
  expect(clearBackground(data, 4, 0, 26)).toBe(2)
  expect(data[2 * 4 + 3]).toBe(255)
})
it('uses diagonal ink to clear the outermost mixed white pixel', () => {
  const data = Uint8ClampedArray.from([255, 255, 255, 255, 158, 138, 148, 255, 61, 21, 41, 255, 0, 0, 0, 0])
  expect(clearBackground(data, 2, 0, 26)).toBe(1)
  expect(Array.from(data.slice(4, 12))).toEqual([61, 21, 41, 128, 61, 21, 41, 255])
})
