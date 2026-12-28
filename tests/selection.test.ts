import { looseEdges } from '../src/core/looseEdges'
import { insertPiece, layer } from '../src/renderer/layers'
import { expect, it } from 'vitest'
import { cutsInk } from '../src/renderer/Selection'

it('warns about rotated or pasted ink outside a frame but ignores transparent margins', () => {
  const data = new Uint8ClampedArray(2 * 6 * 4)
  const patch = { width: 2, height: 6, getContext: () => ({ getImageData: () => ({ data }) }) } as unknown as HTMLCanvasElement
  const box = { x: 0, y: 2, w: 2, h: 6, angle: Math.PI / 2 }
  data[4 * 4 + 3] = 255
  expect(cutsInk(patch, box, 10, 10)).toBe(false)
  data[10 * 4 + 3] = 255
  expect(cutsInk(patch, box, 10, 10)).toBe(true)
  expect(cutsInk(patch, { ...box, angle: 0, x: -1 }, 10, 10)).toBe(true)
  expect(cutsInk(patch, { ...box, angle: 0 }, 10, 10)).toBe(false)
})

it('marks a cut sliver, keeping the solid body and unrelated thin strokes', () => {
  const w = 42, h = 26
  const rest = new Uint8ClampedArray(w*h*4)
  const paint = (data: Uint8ClampedArray, x: number, y: number) => data[(y*w+x)*4+3] = 255
  for (let y = 3; y <= 18; y++) for (let x = 2; x <= 12; x++) paint(rest, x, y)
  for (let x = 13; x <= 30; x++) {
    paint(rest, x, 12)
    paint(rest, x, 21)
  }
  const before = rest.slice()
  for (let x = 13; x <= 30; x++) paint(before, x, 11)
  const edges = looseEdges(before, rest, w, h, 2)
  expect(edges).toContain(12*w+30)
  expect(edges.every(i => i > 12*w+12 && i <= 12*w+30)).toBe(true)
  expect(looseEdges(rest, rest, w, h, 2)).toEqual([])
})

it('places the piece outside the clipping group without reordering hidden or locked layers', () => {
  const body = { ...layer('a', 'body'), opacity: 60 }
  const top = { ...layer('b', 'shade'), locked: true, clip: true }
  const hidden = { ...layer('c', 'other'), visible: false }
  const stack = [body, top, hidden]
  const front = layer('d', 'front'), back = layer('e', 'back')
  insertPiece(stack, body, front, 'front')
  insertPiece(stack, body, back, 'back')
  expect(stack).toEqual([back, body, top, front, hidden])
  expect(front.opacity).toBe(60)
})
