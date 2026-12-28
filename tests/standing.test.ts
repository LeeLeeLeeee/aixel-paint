import { it, expect } from 'vitest'
import { bodyShift, standingHeight, silhouette } from '../src/core/standing'
const base = { height: 211, area: 163 ** 2 }
const berry = { height: 186, area: 136 ** 2 }
it('uses only the standing defeat pose and leaves the scale alone after fitting', () => {
  const read = (i: number) => (i ? { height: 120, area: 124 ** 2 } : berry)
  expect(standingHeight('defeat', 100, base, read)).toEqual({
    base: 211,
    current: 186,
    target: 115,
    after: 214,
    cuts: [1]
  })
  expect(standingHeight('defeat', 115, base, read)).toBeUndefined()
})
it('ignores air, crouching, follow-through and inconsistent standing poses', () => {
  expect(standingHeight('jump', 100, base, () => berry)).toBeUndefined()
  expect(standingHeight('defeat', 100, base, () => ({ ...base, height: 150 }))).toBeUndefined()
  expect(standingHeight('walk', 100, base, (i) => (i ? berry : base))).toBeUndefined()
  expect(standingHeight('hit', 100, base, (i) => (i === 5 ? base : berry))).toBeUndefined()
  expect(standingHeight('attack', 100, base, (i) => (i === 0 || i === 5 ? base : berry))).toBeUndefined()
})
it('ignores a loose speck and faint edges', () => {
  const pixels = new Uint8ClampedArray(100 * 100 * 4)
  pixels.fill(255, 20 * 400, 80 * 400)
  pixels[3] = 255
  pixels.fill(8, 80 * 400)
  expect(silhouette(pixels, 100, 200)).toEqual({ height: 120, area: 6000 })
})

it('suggests centering the standing feet only if it fixes the measured drift', () => {
  const motion = {
    id: 'berry',
    kind: 'defeat' as const,
    scale: 115,
    frames: Array.from({ length: 6 }, (_, i) => ({
      id: String(i),
      image: String(i),
      foot: [144, 236] as [number, number],
      ms: 100
    }))
  }
  const mark = { body: 124.5, stance: 129 }
  const check = (x: number) => bodyShift(motion, 256, 211, x, mark, () => 141.75)
  expect(check(146)).toEqual({ pixels: 19, ground: 129 })
  expect(check(129)).toBeUndefined()
  expect(check(100)).toEqual({ pixels: 27, ground: 129 })
  expect(motion.frames[0].foot).toEqual([144, 236])
  expect(bodyShift({ ...motion, kind: 'jump', airMs: 500 }, 256, 211, 146, mark, () => 160)).toBeUndefined()
})
it('avoids aligning a lunge, a missing pose, or a shift that would leave the canvas', () => {
  const motion = {
    id: 'swing',
    kind: 'attack' as const,
    strike: 3,
    scale: 100,
    frames: Array.from({ length: 6 }, (_, i) => ({
      id: String(i),
      image: String(i),
      foot: [i === 3 ? 249 : 130, 236] as [number, number],
      ms: 100
    }))
  }
  const check = (first: number | undefined, last: number) =>
    bodyShift(motion, 256, 200, 130, { body: 130 }, (i) => (i === 0 ? first : last))
  expect(check(110, 140)).toBeUndefined()
  expect(check(110, 135)).toBeUndefined()
  expect(check(90, 125)).toBeUndefined()
  expect(check(undefined, 90)).toBeUndefined()
  expect(check(140, 140)).toBeUndefined()
  expect(check(155, 155)).toBeUndefined()
  expect(check(115, 115)).toEqual({ pixels: 15, shift: -15 })
})
