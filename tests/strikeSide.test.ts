import { expect, it } from 'vitest'
import { strikeSide } from '../src/core/strikeSide'

function cut(...marks: [number, number, number?, number?][]) {
  const pixels = new Uint8ClampedArray(96 * 96 * 4)
  for (const [cx, cy, radius = 6, channel = 0] of marks) {
    for (let y = cy - radius; y < cy + radius; y++) {
      for (let x = cx - radius; x < cx + radius; x++) {
        const i = (y * 96 + x) * 4
        pixels[i + channel] = 220
        pixels[i + 3] = 255
      }
    }
  }
  return pixels
}

it('tracks the falling hammer even when a foot sticks farther out on the correct side', () => {
  const windup = cut([69, 16], [23, 73, 5, 2])
  const hit = cut([70, 70], [16, 75, 5, 2])
  expect(strikeSide('n', true, windup, hit)).toBe('오른쪽')
  expect(strikeSide('e', true, windup, hit)).toBeUndefined()
  expect(strikeSide('s', true, windup, cut([20, 68]))).toBe('왼쪽')
  expect(strikeSide('w', true, windup, cut([20, 68]))).toBeUndefined()
})

it('uses the vertical axis only for front and back in top view', () => {
  const up = cut([48, 10]), down = cut([48, 86])
  expect(strikeSide('n', false, up, down)).toBe('아래쪽')
  expect(strikeSide('s', false, down, up)).toBe('위쪽')
  expect(strikeSide('n', true, up, down)).toBeUndefined()
  expect(strikeSide('w', false, up, cut([80, 48]))).toBe('오른쪽')
  expect(strikeSide('e', false, down, cut([16, 48]))).toBe('왼쪽')
})

it('ignores a static offhand, tiny marks, large body, scattered colour and opposing swings', () => {
  for (const [before, after] of [
    [cut([75, 46]), cut([72, 50])],
    [cut([62, 12, 2]), cut([80, 76, 2])],
    [cut([48, 32, 18]), cut([73, 58, 18])],
    [cut([46, 14]), cut([70, 26, 4], [74, 80, 4])],
    [cut([41, 18], [56, 18, 6, 2]), cut([72, 62], [24, 62, 6, 2])],
    [cut(), cut([78, 60])]
  ]) expect(strikeSide('w', false, before, after)).toBeUndefined()
})

it('stays quiet when an uncoloured weapon reaches the intended side and a coloured tail trails behind', () => {
  function sword(pixels: Uint8ClampedArray, left: number, top: number, width: number, height: number) {
    for (let y = top; y < top + height; y++) {
      for (let x = left; x < left + width; x++) pixels.set([175, 180, 185, 255], (y * 96 + x) * 4)
    }
    return pixels
  }
  const windup = sword(cut([48, 50]), 60, 10, 6, 24)
  const tail: [number, number] = [20, 56]
  expect(strikeSide('e', true, windup, sword(cut(tail), 62, 48, 30, 6))).toBeUndefined()
  expect(strikeSide('e', true, windup, sword(cut(tail), 48, 48, 14, 6))).toBe('왼쪽')
})
