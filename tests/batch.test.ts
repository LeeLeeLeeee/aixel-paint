import { expect, it } from 'vitest'
import { grid, windows } from '../src/core/batch'

const frames = Array.from({ length: 8 }, (_, i) => ({ width: i === 2 ? 1505 : 1254, height: 1254 }))

it('keeps two selected details at native resolution, including the extended edge', () => {
  const boxes = [
    { i: 2, x: 1400, y: 1150, w: 105, h: 104 },
    { i: 1, x: 500, y: 725, w: 100, h: 100 },
    { i: 1, x: 700, y: 725, w: 100, h: 100 }
  ]
  expect(grid(2)).toEqual({ cols: 2, rows: 1, w: 768, h: 1024 })
  expect(windows(frames, boxes)).toEqual([
    { i: 1, x: 266, y: 230 },
    { i: 2, x: 737, y: 230 }
  ])
})

it('fits native selections for one to eight frames and refuses to shrink distant marks', () => {
  const boxes = frames.map((_, i) => ({ i, x: 0, y: 0, w: 512, h: 512 }))
  for (let n = 1; n <= 8; n++) {
    const { cols, rows, w, h } = grid(n)
    expect(cols * rows).toBeGreaterThanOrEqual(n)
    expect(Math.min(w, h)).toBeGreaterThanOrEqual(512)
    expect(windows(frames, boxes.slice(0, n))).toEqual(boxes.slice(0, n).map(({ i }) => ({ i, x: 0, y: 0 })))
  }
  expect(() => windows(frames, [...boxes, { i: 4, x: 512, y: 0, w: 1, h: 1 }])).toThrow('5번째 컷')
})
