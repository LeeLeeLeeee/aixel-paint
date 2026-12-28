import type { Padding } from '../shared/model'

export function edges(data: Uint8ClampedArray, w: number, h: number, square = false) {
  function span(n: number, first: number, step: number) {
    let start = n,
      end = 0,
      count = 0
    for (let i = 0; i < n; i++) {
      if (data[4 * (first + i * step) + 3] <= 64) continue
      start = Math.min(i, start)
      end = i + 1
      count++
    }
    return count > 2 ? { start, end } : undefined
  }
  // Motion sheets are placed inside the central square of the original canvas.
  const l = square ? Math.max(0, Math.floor((w - h) / 2)) : 0
  const t = square ? Math.max(0, Math.floor((h - w) / 2)) : 0
  const width = square ? Math.min(w, h) : w,
    height = square ? width : h
  return {
    left: span(h, l, w),
    right: span(h, l + width - 1, w),
    top: span(w, t * w, 1),
    bottom: span(w, w * (t + height - 1), 1)
  }
}

// The origin of the original cell stays fixed. Only its extra border is new.
export function extension(data: Uint8ClampedArray, w: number, h: number, previous?: Padding) {
  const sides = edges(data, w, h, !previous)
  const span = Math.min(w, h)
  const extra = Math.ceil(span / 5),
    seam = Math.ceil(span / 40),
    room = Math.ceil(span / 12)
  const pad = { left: 0, top: 0, right: 0, bottom: 0, ...previous }
  const dx = sides.left ? extra : 0,
    dy = sides.top ? extra : 0
  const width = w + dx + (sides.right ? extra : 0)
  const height = h + dy + (sides.bottom ? extra : 0)
  if (width > 4096 || height > 4096) throw Error('여백을 더하면 4096px를 넘습니다. 동작을 다시 그려 주세요.')
  const boxes = []
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const line = sides[side]
    if (!line) continue
    pad[side] += extra
    const length = line.end - line.start + room * 2
    const horizontal = side === 'left' || side === 'right'
    const inset = previous ? 0 : (horizontal ? w : h) - span
    const depth =
      extra + seam + (side === 'left' || side === 'top' ? Math.floor(inset / 2) : Math.ceil(inset / 2))
    boxes.push(
      horizontal
        ? { side, x: side === 'left' ? 0 : width - depth, y: dy + line.start - room, w: depth, h: length }
        : { side, x: dx + line.start - room, y: side === 'top' ? 0 : height - depth, w: length, h: depth }
    )
  }
  return { dx, dy, width, height, boxes, pad }
}
