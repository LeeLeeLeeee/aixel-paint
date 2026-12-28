import { cycleHeight, turnMark } from '../src/core/turn'
import { it, expect } from 'vitest'
import {
  clearBackground,
  selectedChanges,
  clearEditHaze,
  clearDraftHaze,
  clearSheetHaze,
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

it('removes an edge-connected veil on a turn sheet but keeps fur, light and enclosed pixels', () => {
  const data = new Uint8ClampedArray(10 * 10 * 4)
  for (let p = 0; p < 100; p++) data.set([224, 193, 175, 35], 4 * p)
  for (const p of [34, 43, 45, 54]) data.set([204, 188, 149, 240], 4 * p)
  data.set([164, 138, 114, 105], 4 * 23)
  data.set([249, 190, 23, 49], 4 * 70)
  data.set([80, 54, 22, 156], 4 * 71)
  const before = data.slice()
  expect(clearSheetHaze(data, 10)).toBe('cleared')
  expect(data.filter((a, i) => i % 4 === 3 && !a)).toHaveLength(92)
  expect(data[4 * 23 + 3]).toBe(21)
  for (const p of [34, 43, 44, 45, 54, 70, 71])
    expect(data.slice(p * 4, p * 4 + 4)).toEqual(before.slice(p * 4, p * 4 + 4))
})

it('cleans isolated specks after fitting a sheet without cutting into ink or crossing a closed outline', () => {
  const w = 16
  const data = new Uint8ClampedArray(w * w * 4)
  const at = (x: number, y: number) => (x + w * y) * 4 + 3
  for (let y = 3; y <= 11; y++) {
    for (let x = 3; x <= 11; x++)
      if (x === 3 || x === 11 || y === 3 || y === 11) data[at(x,y)] = 240
  }
  for (const x of [1,7,14]) data[at(x,7)] = 5
  expect(clearDraftHaze(data, w)).toBe(0)
  expect(clearDraftHaze(data, w, true)).toBe(1)
  expect([1,7,14].map(x=>data[at(x,7)])).toEqual([5,5,0])
})

it('matches enclosed mist to outside and marks nearly opaque gaps without erasing them', () => {
  const w = 48
  const data = new Uint8ClampedArray(w * w * 4)
  const put = (x:number,y:number,a:number) => data.set([194,181,163,a],(y*w+x)*4)
  for (let y=0;y<w;y++) for (let x=0;x<w;x++) put(x,y,218)
  for (let y=6;y<32;y++) for(let x=6;x<41;x++) put(x,y,255)
  for(let y=10;y<18;y++) for(let x=10;x<18;x++){
    put(x,y,218)
    put(x+16,y,235)
  }
  const spots:number[]=[]
  clearSheetHaze(data,w,spots)
  expect(data[(14*w+14)*4+3]).toBe(0)
  expect(data[(14*w+30)*4+3]).toBe(235)
  expect(spots).toHaveLength(1)
  expect(spots[0]%w).toBeGreaterThanOrEqual(26)
})

it('aligns the upper body without following the tail, stray dots or a single raised pose', () => {
  const data = new Uint8ClampedArray(4 * 100 * 100)
  expect(() => turnMark(data, 100)).toThrow('빈 칸')
  for (let y = 10; y < 90; y++) {
    for (let x = y < 60 ? 40 : 5; x <= 60; x++) data[4 * (100 * y + x) + 3] = 255
  }
  data[4 * (100 * 97 + 40) + 3] = 255
  // Ears of the row below.
  for (let y = 95; y < 100; y++) for (let x = 45; x < 52; x++) data[4 * (100 * y + x) + 3] = 255
  const mark = turnMark(data, 100)
  expect(mark).toEqual({ x: 50, y: 89, height: 80, tip: 10 })
  for (let y = 2; y < 10; y++) for (let x = 58; x < 61; x++) data[4 * (100 * y + x) + 3] = 255
  expect(turnMark(data, 100)).toMatchObject({ height: 80, tip: 2 })
  expect(cycleHeight([mark, mark, mark, { ...mark, height: 92 }])).toBe(80)
})

it('separates checkerboard matte from brown ink before fitting a turn sheet', () => {
  const data = new Uint8ClampedArray(12 * 12 * 4)
  for (let p = 0; p < 144; p++) data.set([250, 248, 247, 209], p * 4)
  const ink = [86, 57, 40, 249]
  for (let p = 17; p < 140; p += 12) data.set(ink, p * 4)
  data.set([186, 171, 163, 235], 52 * 4)
  data.set([247, 235, 233, 235], 51 * 4)
  data.set([255, 248, 244, 255], 54 * 4)
  const pixel = (p: number) => Array.from(data.slice(4 * p, 4 * p + 4))
  expect(clearSheetHaze(data, 12)).toBe('cleared')
  expect(pixel(51)[3]).toBe(0)
  expect(pixel(52)).toEqual([86, 57, 40, 95])
  expect(pixel(53)).toEqual(ink)
  expect(pixel(54)).toEqual([255, 248, 244, 255])
})

it('keeps the soft edge of a thin slanted line while clearing the matte beside it', () => {
  const width = 80, data = new Uint8ClampedArray(width * width * 4)
  const coverage = (x: number, y: number) =>
    x < 10 || x > 70 ? 0 : Math.max(0, Math.min(1, 2 - Math.abs(y - 25 - 0.3 * (x - 10)) / Math.hypot(1, 0.3)))
  for (let p = 0; p < width * width; p++) {
    const c = coverage(p % width, Math.floor(p / width))
    data.set([250, 250, 250, 200].map((v, i) => v + ([70, 45, 30, 255][i] - v) * c), p * 4)
  }
  clearSheetHaze(data, width)
  let lost = 0
  for (let p = 0; p < width * width; p++)
    lost += Math.max(0, coverage(p % width, Math.floor(p / width)) - data[p * 4 + 3] / 255)
  expect(lost).toBeLessThan(3)
})
