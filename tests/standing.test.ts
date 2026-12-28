import { it, expect } from 'vitest'
import { alignment, bodyShift, sharedShift, standingHeight, silhouette } from '../src/core/standing'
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
  expect(check(100)).toEqual({ pixels: -27, ground: 129 })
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
  expect(check(115, 115)).toEqual({ pixels: -15, shift: -15 })
})
it('moves the shared standing foot only when that leaves fewer motions off', () => {
  const make = (kind: 'hit' | 'defeat' | 'walk', x: number) =>
    ({
      id: kind,
      kind,
      scale: 100,
      frames: Array.from({ length: kind === 'walk' ? 8 : 6 }, (_, i) => ({
        id: String(i),
        image: String(i),
        foot: [x, 236],
        ms: 100,
        stride: 10
      }))
    }) as Parameters<typeof alignment>[1]
  const base = { body: 124, stance: 129 }
  const run = (...all: ReturnType<typeof make>[]) =>
    alignment(all, all[0], 256, 211, 146, base, () => 124)
  // The first motion is 17 px off. The others already stand where the reference does.
  expect(run(make('walk', 129), make('hit', 146), make('defeat', 146))).toEqual({ pixels: 17, shift: 17 })
  expect(run(make('walk', 129), make('hit', 146))).toEqual({ pixels: 17, shift: 17 })
  expect(run(make('walk', 129), make('defeat', 129), make('hit', 146))).toEqual({
    pixels: 17,
    ground: 129,
    others: ['hit']
  })
  expect(run(make('walk', 129))).toEqual({ pixels: 17, ground: 129, others: [] })
})
it('carries a shift of the whole motion into a redraw but not cuts placed one by one', () => {
  expect(sharedShift([131, 131, 131, 131, 131, 131], [138, 138, 138, 139, 138, 138], 5)).toBe(-7)
  expect(sharedShift([217, 206, 195, 175, 165, 217], [217, 204, 185, 178, 204, 217], 7)).toBe(0)
  expect(sharedShift([144, 132, 124, 140, 137, 137], [146, 116, 123, 155, 112, 114], 5)).toBe(0)
})

it('checks rise and fall, skipping the crouched first and last poses and a tucked peak', () => {
  const jump = (scale: number, shrink: number) => standingHeight('jump', scale, {height:43,area:10000},
    i => ({height:[33,37,35,37,32][i], area:([86,85,85,88,90][i] * shrink)**2}), [1,3])
  expect(jump(100,1)).toMatchObject({cuts:[2,4], target:115, after:43})
  expect(jump(116,1)).toBeUndefined()
  expect(jump(100,1.15)).toBeUndefined()
  const walk = (scale:number) => standingHeight('walk',scale,{height:29,area:10000},
    i=>({height:i ? 37:38,area:(i ? 118:119)**2}))
  expect(walk(100)).toMatchObject({cuts:[1,5],target:75})
  expect(walk(84)).toBeUndefined()
  expect(standingHeight('walk',100,{height:43,area:10000},i=>({height:i?43:44,area:106**2}))).toBeUndefined()
})

it('suggests a moving size only when the body itself changed', () => {
  const fit = (kind: 'walk' | 'jump', height: number, body: number) =>
    standingHeight(kind, 100, { height: 100, area: 60 ** 2 }, () => ({ height, area: (60 * body) ** 2 }), kind === 'jump' ? [1, 3] : [0, 4])?.target
  for (const kind of ['walk', 'jump'] as const) {
    expect(fit(kind, 85, 0.86)).toBe(120) // drawn smaller
    expect(fit(kind, 115, 1.14)).toBe(85) // drawn larger
    expect(fit(kind, 78, 0.98)).toBeUndefined() // crouched
    expect(fit(kind, 86, 0.96)).toBeUndefined() // ears laid back
    expect(fit(kind, 125, 1.04)).toBeUndefined() // raised weapon or hat
    expect(fit(kind, 98, 0.9)).toBeUndefined() // weapon or tail put away
  }
})
