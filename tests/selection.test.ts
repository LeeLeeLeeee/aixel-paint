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
