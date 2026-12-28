import { expect, it } from 'vitest'
import { brushStroke, coverage, penRadius, steady } from '../src/core/brush'
const a = { x: 0, y: 0, radius: 10 },
  b = { x: 10, y: 0, radius: 2 }
it('leaves a mouse at full size and interpolates pen width', () => {
  expect(penRadius(20, 0.2, false)).toBe(10)
  expect(penRadius(20, 0.2, true)).toBe(2)
  expect(coverage(a, b, 5, 5, 0)).toBe(1)
  expect(coverage(a, b, 5, 7, 0)).toBe(0)
})
it('keeps the core solid and fades a soft edge', () => {
  expect(coverage(a, a, 0, 0, 100)).toBe(1)
  expect(coverage(a, a, 5.5, 0, 100)).toBeCloseTo(0.5)
  expect(coverage(a, a, 9, 0, 0)).toBe(1)
  expect(coverage(a, a, 11, 0, 100)).toBe(0)
})
it('reduces sudden movement only when stabilization is on', () => {
  expect(steady(a, b, 0)).toEqual(b)
  expect(steady(a, b, 100).x).toBeCloseTo(1.5)
})
it('paints the same soft stroke however many pointer events it has', () => {
  const width = 60,
    height = 24
  function stroke(step: number, erase: boolean) {
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < pixels.length; i += 4) pixels.set([200, 120, 90, erase ? 100 : 255], i)
    const ctx = {
      canvas: { width, height },
      getImageData(x: number, y: number, w: number, h: number) {
        const data = new Uint8ClampedArray(w * h * 4)
        for (let j = 0; j < h; j++) data.set(pixels.subarray(((y + j) * width + x) * 4, ((y + j) * width + x + w) * 4), j * w * 4)
        return { data, width: w, height: h }
      },
      putImageData(image: ImageData, x: number, y: number) {
        for (let j = 0; j < image.height; j++)
          pixels.set(image.data.subarray(j * image.width * 4, (j + 1) * image.width * 4), ((y + j) * width + x) * 4)
      }
    } as unknown as CanvasRenderingContext2D
    const tip = { x: 12, y: 12, radius: 10 }
    const draw = brushStroke(ctx, tip, 100, [230, 80, 50], erase, 0.2)
    draw(tip)
    for (let x = 12 + step; x <= 48; x += step) draw({ ...tip, x })
    return pixels
  }
  for (const erase of [false, true]) {
    const slow = stroke(0.25, erase)
    expect(slow).toEqual(stroke(36, erase))
    expect([...slow.slice((12 * width + 30) * 4, (12 * width + 30) * 4 + 4)]).not.toEqual([200, 120, 90, erase ? 100 : 255])
  }
})
