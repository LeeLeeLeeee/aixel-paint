import { expect, it } from 'vitest'
import { extension } from '../src/core/repair'
import { clipped } from '../src/core/jump'
import { area } from '../src/core/resize'

it('finds two clipped cuts and extends only the affected edges, including a tall weapon', () => {
  const cuts = Array.from({ length: 6 }, () => new Uint8ClampedArray(100 * 100 * 4))
  function ink(i: number, x: number, y: number) {
    cuts[i][(100 * y + x) * 4 + 3] = 255
  }
  for (let n = 0; n < 5; n++) {
    ink(1, 0, 40 + n)
    ink(1, 45 + n, 0)
    ink(3, 85 + n, 0)
  }
  ink(4, 0, 48)
  const find = () => cuts.flatMap((cut, i) => (clipped(cut, 100, 100) ? [i] : []))
  expect(find()).toEqual([1, 3])
  const corner = extension(cuts[1], 100, 100)
  expect(corner.pad).toEqual({ left: 20, right: 0, top: 20, bottom: 0 })
  expect(corner.boxes).toEqual([
    { side: 'left', x: 0, y: 51, w: 23, h: 23 },
    { side: 'top', x: 56, y: 0, w: 23, h: 23 }
  ])
  cuts[1].fill(0)
  expect(find()).toEqual([3])
  expect(extension(cuts[3], 100, 100)).toMatchObject({
    width: 100,
    height: 120,
    dx: 0,
    dy: 20,
    boxes: [{ side: 'top', x: 76, y: 0, w: 23, h: 23 }]
  })
})

it('keeps the original export grid after asymmetric padding at non-integer scale', () => {
  const original = Uint8ClampedArray.from({ length: 1254 * 4 }, (_, i) => (i * 17) % 251)
  const wider = new Uint8ClampedArray((1254 + 251) * 4)
  wider.set(original, 251 * 4)
  const dx = 1254 / 346,
    x = Math.ceil(251 / dx)
  const padded = area(wider, 1505, 1, 346 + x, 1, { dx, dy: 1, x, y: 0, left: 251, top: 0 })
  expect(padded.slice(4 * x)).toEqual(area(original, 1254, 1, 346, 1))
})
