export type Tip = { x: number; y: number; radius: number }

export function penRadius(size: number, pressure: number, pen: boolean) {
  return pen ? Math.max(0.5, (size * pressure) / 2) : size / 2
}

export function steady(a: Tip, b: Tip, amount: number): Tip {
  const keep = (0.85 * amount) / 100
  return { x: b.x + keep * (a.x - b.x), y: b.y + keep * (a.y - b.y), radius: b.radius }
}

// A stroke has one coverage per pixel, independent of pointer event frequency.
export function coverage(a: Tip, b: Tip, x: number, y: number, softness: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 1
  const radius = a.radius + (b.radius - a.radius) * t
  const d = Math.hypot(x - a.x - t * dx, y - a.y - t * dy)
  const edge = Math.max(1, (radius * softness) / 100)
  return Math.min(1, Math.max(0, (radius + 0.5 - d) / edge))
}

export function brushStroke(
  ctx: CanvasRenderingContext2D,
  tip: Tip,
  softness: number,
  ink: number[],
  erase: boolean,
  opacity: number
) {
  const { width, height } = ctx.canvas
  const mask = new Uint8Array(width * height)
  // Blend each pixel from the picture before the stroke. Adding small steps would round slow strokes away.
  const before = ctx.getImageData(0, 0, width, height).data
  let last = tip
  return (end: Tip) => {
    const start = last
    last = end
    const margin = Math.max(start.radius, end.radius) + 1
    const left = Math.max(0, Math.floor(Math.min(start.x, end.x) - margin))
    const top = Math.max(0, Math.floor(Math.min(start.y, end.y) - margin))
    const right = Math.min(width, Math.ceil(Math.max(start.x, end.x) + margin))
    const bottom = Math.min(height, Math.ceil(Math.max(start.y, end.y) + margin))
    if (right <= left || bottom <= top) return
    const image = ctx.getImageData(left, top, right - left, bottom - top)
    const data = image.data
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const index = y * width + x
        const next = Math.round(255 * opacity * coverage(start, end, x + 0.5, y + 0.5, softness))
        if (next <= mask[index]) continue
        mask[index] = next
        const alpha = next / 255
        const i = ((y - top) * image.width + x - left) * 4
        const j = index * 4
        const under = ((1 - alpha) * before[j + 3]) / 255
        const sum = under + (erase ? 0 : alpha)
        if (!erase) for (let k = 0; k < 3; k++) data[i + k] = (ink[k] * alpha + before[j + k] * under) / sum
        data[i + 3] = sum * 255
      }
    ctx.putImageData(image, left, top)
  }
}
