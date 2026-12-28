import type { Facing } from '../shared/model'

// A weapon can already be on the wrong side in the windup. Track compact
// patches by hue across the two cuts, rather than taking the outermost pixel.
function patches(pixels: Uint8ClampedArray) {
  const size = Math.sqrt(pixels.length / 4)
  const bins = Array.from({ length: 12 }, () => ({ area: 0, x: 0, y: 0, radius2: 0 }))
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 160) continue
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
    const value = Math.max(r, g, b)
    if (value < 80 || Math.min(r, g, b) > 0.6 * value) continue
    const hue = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)
    const bin = bins[(12 + Math.round(hue * 6 / Math.PI)) % 12]
    const x = ((i / 4) % size + 0.5) / size - 0.5
    const y = (Math.floor(i / 4 / size) + 0.5) / size - 0.5
    bin.area++
    bin.x += x
    bin.y += y
    bin.radius2 += x * x + y * y
  }
  return bins.map(({ area, x, y, radius2 }) => {
    const fraction = area / (size * size)
    if (fraction < 0.006 || fraction > 0.06) return
    x /= area
    y /= area
    if (radius2 / area - x * x - y * y > 0.10 ** 2) return
    return { area, x, y }
  })
}

// How far the outline reaches from the centre towards the intended side.
function reach(pixels: Uint8ClampedArray, vertical: boolean, positive: boolean) {
  const size = Math.sqrt(pixels.length / 4)
  let far = -0.5
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] < 160) continue
    const p = (i - 3) / 4
    const offset = ((vertical ? Math.floor(p / size) : p % size) + 0.5) / size - 0.5
    far = Math.max(far, positive ? offset : -offset)
  }
  return far
}

export function strikeSide(dir: Facing, quarter: boolean, before: Uint8ClampedArray, hit: Uint8ClampedArray) {
  // In quarter view the weapon's height can reverse its vertical displacement.
  const vertical = !quarter && (dir === 'n' || dir === 's')
  const positive = dir === 's' || dir === 'e'
  const windup = patches(before)
  let wrong = false
  for (const [i, end] of patches(hit).entries()) {
    const start = windup[i]
    if (!start || !end || start.area > 2 * end.area || end.area > 2 * start.area) continue
    if (Math.hypot(end.x - start.x, end.y - start.y) < 0.17) continue
    const offset = vertical ? end.y : end.x
    if (Math.abs(offset) < (vertical ? 0.31 : 0.18)) continue
    if ((offset > 0) === positive) return // A second possible strike on the intended side is ambiguous.
    wrong = true
  }
  if (!wrong) return
  // A grey weapon or bare paw may be the strike, with a coloured tail or cape trailing behind.
  if (reach(hit, vertical, positive) - reach(before, vertical, positive) > 0.14) return
  if (vertical) return positive ? '위쪽' : '아래쪽'
  return positive ? '왼쪽' : '오른쪽'
}
