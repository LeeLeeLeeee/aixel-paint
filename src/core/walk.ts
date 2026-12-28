type Point = [number, number]
type Cut = { foot: Point; stride: number }

// Match the whole silhouette on a small grid. A moving wing tip or a
// single extended paw contributes much less than the head and trunk.
export function outline(data: Uint8ClampedArray, width: number, height: number) {
  const step = Math.max(1, Math.round(Math.max(width, height) / 112))
  const w = Math.ceil(width / step), h = Math.ceil(height / step)
  const mask = new Uint8Array(w * h)
  let bottom = -1, top = h, n = 0, sx = 0, sy = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * step * width + x * step) * 4 + 3] <= 96) continue
      mask[y * w + x] = 1
      top = Math.min(y, top)
      bottom = y
      sx += x
      sy += y
      n++
    }
  }
  return { mask, w, h, dx: step / width, dy: step / height, x: sx / n, y: sy / n, height: bottom - top + 1, bottom }
}

type Shape = ReturnType<typeof outline>

function shift(a: Shape, b: Shape): Point {
  let dx = Math.round(b.x - a.x), dy = Math.round(b.y - a.y)
  // A coarse search followed by a one-pixel refinement.
  for (const increment of [3, 1]) {
    let best = -1
    const radius = increment === 3 ? 15 : 2
    const cx = dx, cy = dy
    for (let y = cy - radius; y <= cy + radius; y += increment) {
      for (let x = cx - radius; x <= cx + radius; x += increment) {
        let score = 0
        const left = Math.max(0, -x), right = Math.min(a.w, b.w - x)
        for (let row = Math.max(0, -y); row < Math.min(a.h, b.h - y); row += increment) {
          const start = row * a.w, next = (row + y) * b.w + x
          for (let col = left; col < right; col += increment)
            score += a.mask[start + col] & b.mask[next + col]
        }
        if (score <= best) continue
        best = score
        dx = x
        dy = y
      }
    }
  }
  return [dx, dy]
}

// A cape or tail can outweigh the trunk, so a walking body follows its head: the leading upper outline, with the
// clear space around it. `front` is the side it faces on screen: 1 right, -1 left.
function headShift(a: Shape, b: Shape, front: number): Point {
  const solid = (s: Shape, x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h ? s.mask[y * s.w + x] : 0
  const find = (s: Shape) => {
    const top = s.bottom - s.height + 1
    let left = s.w, right = -1
    for (let y = top + Math.floor(s.height * 0.15); y <= top + s.height * 0.49; y++)
      for (let x = 0; x < s.w; x++) {
        if (!solid(s, x, y)) continue
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
    const deep = Math.round(s.height * 0.3)
    if (front > 0) left = right - deep
    else right = left + deep
    let head = top
    while (head < s.bottom && !s.mask.subarray(head * s.w + Math.max(0, left), head * s.w + Math.min(s.w, right + 1)).includes(1)) head++
    return { left, right, x: front > 0 ? right : left, top: head }
  }
  const from = find(a), to = find(b)
  const gap = Math.round(a.height * 0.06)
  const left = from.left - (front < 0 ? gap : 0), right = from.right + (front > 0 ? gap : 0)
  const cx = to.x - from.x, cy = to.top - from.top, radius = Math.round(a.height * 0.12)
  let best = Infinity, dx = cx, dy = cy
  for (let y = cy - radius; y <= cy + radius; y++)
    for (let x = cx - radius; x <= cx + radius; x++) {
      let miss = (Math.abs(x - cx) + Math.abs(y - cy)) / 100
      for (let row = from.top - gap; row <= from.top + a.height * 0.4 && miss < best; row++)
        for (let col = left; col <= right; col++) miss += solid(a, col, row) ^ solid(b, col + x, row + y)
      if (miss >= best) continue
      best = miss
      dx = x
      dy = y
    }
  return [dx, dy]
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
export function gait(name: string) {
  if (/날아|비행|파닥|헤엄|물고기|복어|날다|나는 새|유령|공중|swim|fly|fish/i.test(name)) return 'float'
  if (/기어|뱀(?!파이어)|지렁이|슬라임|snake|crawl/i.test(name)) return 'crawl'
  return 'walk'
}

// Only a side view has a clear leading edge. A quarter view from behind shows the tail in front of the head.
export const screenFront = (dir: 's' | 'e' | 'n' | 'w', quarter: boolean) =>
  quarter ? 0 : dir === 'e' ? 1 : dir === 'w' ? -1 : 0

export function track(shapes: Shape[], feet: Point[], w: number, h: number, mode: ReturnType<typeof gait>, front = 1, max: Point[] = feet.map(() => [w - 1, h - 1])) {
  if (!shapes.length || shapes.some(s => s.bottom < 0)) return
  const match = (by: typeof shift) => shapes.map((s, i) => by(s, shapes[(i + 1) % shapes.length]))
  let moves = match(mode === 'walk' && front ? (a, b) => headShift(a, b, front) : shift)
  const size = mean(shapes.map(s => s.height))
  const floating = mode === 'float' || Math.max(...moves.map(([, y], i) =>
    Math.abs(y - shapes[(i + 1) % shapes.length].bottom + shapes[i].bottom))) > size * 0.17
  if (floating) moves = match(shift)
  function anchors(axis: 0 | 1) {
    const step = axis ? h * shapes[0].dy : w * shapes[0].dx
    // Spread the small registration error over the loop, including 8 -> 1.
    const drift = mean(moves.map(m => m[axis]))
    let value = 0
    const pos = moves.map(m => {
      const start = value
      value += m[axis] - drift
      return start
    })
    const delta = pos.map((p, i) => p * step - feet[i][axis])
    const mid = mean(delta)
    // A step repeats every four cuts. Seen from the side, keep the rise both steps share, even a bouncy
    // one, and limit the difference between them.
    const cut = (n: number, share: number) => Math.max(-size * step * share, Math.min(size * step * share, n))
    return delta.map((v, i) => {
      const d = v - mid
      const both = (d + delta[(i + delta.length / 2) % delta.length] - mid) / 2
      const bob = !axis || floating ? 0 : front ? cut(both, 0.05) + cut(d - both, 0.018) : cut(d, 0.018)
      return Math.min(max[i][axis], Math.max(0, feet[i][axis] + Math.round(d - bob)))
    })
  }
  const x = anchors(0), y = anchors(1)
  return { x, y, size, even: floating || mode === 'crawl' }
}

export const defaultStride = (height: number) => Math.max(1, Math.round(height / 16))
export const scaledStride = (stride: number, scale: number) => Math.max(1, Math.round(stride * scale / 100))

// The game advances by distance. At the suggested speed one cycle takes a second.
export function walkTimes(strides: number[]) {
  const total = strides.reduce((sum, n) => sum + n, 0)
  return strides.map(n => 1000 * n / total)
}

export function cadence(frames: Cut[], scale: number, fixed?: number) {
  const strides = frames.map(f => scaledStride(f.stride, scale))
  const avg = mean(strides)
  const uneven = strides.some(n => n < avg * 0.6 || n > avg * 1.6)
  const stride = fixed ?? (uneven ? Math.round(mean(frames.map(f => f.stride))) : undefined)
  const times = walkTimes(strides)
  return frames.map((f, i) => ({
    foot: f.foot, stride: stride ?? f.stride, ms: stride ? 125 : Math.round(times[i])
  }))
}

export function balance(shapes: Shape[], frames: Cut[], w: number, h: number, mode: ReturnType<typeof gait>, scale = 100, front = 1, max?: Point[]) {
  const body = track(shapes, frames.map(f => f.foot), w, h, mode, front, max)
  if (!body) return
  const { x, y, size, even } = body
  const corrected = cadence(frames.map((f, i) => ({ foot: [x[i], y[i]], stride: f.stride })), scale, even ? defaultStride(h) : undefined)
  const retimed = frames.some(f => f.stride !== frames[0].stride) && corrected.every(f => f.stride === corrected[0].stride)
  const shaky = retimed || corrected.some((f, i) => {
    const a = frames[i]
    const next = (i + 1) % frames.length
    const shift = (axis: 0 | 1) => Math.abs(f.foot[axis] - a.foot[axis] - corrected[next].foot[axis] + frames[next].foot[axis])
    return shift(0) > Math.max(1, size * shapes[0].dx * w * 0.03)
      || shift(1) > Math.max(1, size * shapes[0].dy * h * 0.015)
  })
  return { corrected, shaky }
}
