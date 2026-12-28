import type { Jump } from '../shared/model'
import { flood } from './pixels'

export const timings = [110, 190, 180, 200, 100]

export function landmarks(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  outW: number,
  outH: number,
  planted?: number
): { foot: [number, number]; body: number; stance?: number } | null {
  // Separate the bottom contacts. A tail touching the floor is often far from the body's centre.
  let y = h - 1
  const visible = (x: number, y: number) => data[4 * (y * w + x) + 3] > 64
  for (; y >= 0; y--) {
    // A few stray pixels under the feet are not a sole.
    let count = 0
    for (let x = 0; x < w; x++) if (visible(x, y)) count++
    if (count >= Math.max(3, w * 0.01)) break
  }
  if (y < 0) return null
  let xSum = 0,
    n = 0
  const columns = new Uint32Array(w)
  const band = new Set<number>()
  // A swinging bag can brush the ground just below both soles.
  const depth = h * (planted === undefined ? 0.006 : 0.012)
  for (let j = y; j >= 0; j--)
    for (let x = 0; x < w; x++) {
      if (!visible(x, j)) continue
      xSum += x
      n++
      columns[x]++
      if (y - j <= depth) band.add(x)
    }
  const center = xSum / n
  const regions: { l: number; r: number }[] = []
  for (let x = 0; x < w; x++) {
    if (!band.has(x)) continue
    const last = regions.at(-1)
    if (!last || x - last.r > w * 0.045) regions.push({ l: x, r: x })
    else last.r = x
  }
  const mid = ({ l, r }: { l: number; r: number }) => (l + r) / 2
  // A lunge can move the torso over the other foot. Follow the previous contact.
  const near = planted === undefined ? center : (planted * w) / outW
  const closest = regions.sort((a, b) => Math.abs(mid(a) - near) - Math.abs(mid(b) - near))[0]
  // Give long vertical runs through the torso more weight than the thin extremities.
  let weight = 0,
    body = 0
  for (let x = 0; x < w; x++) {
    const mass = columns[x] ** 3
    body += mass * x
    weight += mass
  }
  const torso = body / weight
  // Two similar contacts straddling the torso are feet. A distant tail is not.
  const pair =
    regions.length === 2 &&
    Math.min(...regions.map((r) => r.r - r.l + 1)) >= Math.max(...regions.map((r) => r.r - r.l + 1)) * 0.55 &&
    (mid(regions[0]) - torso) * (mid(regions[1]) - torso) < 0 &&
    Math.abs(mid(regions[0]) - mid(regions[1])) <= w * 0.32
  const between = pair ? (mid(regions[0]) + mid(regions[1])) * 0.5 : undefined
  // Feet that touched in the previous cut were measured as one. When they part, stay between them.
  const together =
    planted !== undefined && between !== undefined && Math.abs(between - near) < Math.abs(mid(closest) - near)
  return {
    stance: between === undefined ? undefined : Math.round((between * outW) / w),
    body: (torso * outW) / w,
    foot: [Math.round(((together ? between : mid(closest)) * outW) / w), Math.min(outH - 1, Math.round((y * outH) / h))] as [
      number,
      number
    ]
  }
}

// With constant gravity and equal takeoff/landing heights, the three
// velocity ranges in Stride.air_cut take equal portions of the flight.
export function lengths(jump: Jump, game: boolean) {
  if (!game) return jump.frames.map((f) => f.ms)
  const third = jump.airMs / 3
  return [0, third, third, third, jump.frames[4].ms]
}
export function currentCut(durations: number[], elapsed: number) {
  let end = 0
  for (const [i, ms] of durations.entries()) {
    end += ms
    if (elapsed < end) return i
  }
  return durations.length - 1
}

export function misalignment(jump: Jump, marks: ReturnType<typeof landmarks>[], w: number, h: number) {
  if (marks.some((m) => !m)) return { ground: false, air: [] }
  const dx = jump.frames.map((f, i) => marks[i]!.foot[0] - f.foot[0])
  const dy = jump.frames.map((f, i) => marks[i]!.foot[1] - f.foot[1])
  const ground = Math.abs(dx[0] - dx[4]) > w * 0.06 || Math.abs(dy[0] - dy[4]) > h * 0.035
  const x = jump.frames.map((f, i) => marks[i]!.body - f.foot[0])
  const air = [1, 2, 3].filter(
    (i) => x[i] < Math.min(x[i - 1], x[i + 1]) - w * 0.14 || x[i] > Math.max(x[i - 1], x[i + 1]) + w * 0.14
  )
  return { ground, air }
}

// A swing may reach a few pixels past the cut. Slide a whole run of ink only
// if it fits between two clear columns inside its own cell.
export function fitSwings(data: Uint8ClampedArray, width: number) {
  const columns = 3
  const pixels = new Uint32Array(data.buffer, data.byteOffset, data.length / 4)
  const span = Math.floor(width / columns),
    inset = Math.ceil(span / 100)
  for (let row = 0; row < 2; row++) {
    const top = Math.round((row * pixels.length) / width / 2) * width
    const bottom = Math.round(((row + 1) * pixels.length) / width / 2) * width
    const ink = new Uint8Array(width)
    for (let p = top; p < bottom; p++) if (data[4 * p + 3] > 8) ink[p % width] = 1
    for (let x = 0; x < width; x++) {
      if (!ink[x]) continue
      const left = x
      while (ink[x]) x++
      const column = Math.floor(((left + x) * columns) / (2 * width))
      const start = Math.round((column * width) / columns)
      // A detached tip at a boundary could belong to either cut. Keep the clipping warning.
      const middle = start + span / 2
      if (left > middle || x < middle) continue
      const over = left < start ? start - left : x - start - span
      if (left === 0 || x === width || over <= 0 || over > span / 10 || x - left > span - 2 * inset) continue
      const dx = (left < start ? 1 : -1) * (over + inset)
      const edge = dx > 0 ? x : left
      const gap = dx > 0 ? ink.subarray(edge, edge + dx + 1) : ink.subarray(edge + dx - 1, edge)
      if (gap.some(Boolean)) continue
      for (let p = top; p < bottom; p += width) {
        pixels.copyWithin(p + left + dx, p + left, p + x)
        if (dx > 0) pixels.fill(0, p + left, p + left + dx)
        else pixels.fill(0, p + x + dx, p + x)
      }
      ink.fill(0, left, x)
      ink.fill(1, left + dx, x + dx)
      x = Math.max(x, x + dx)
    }
  }
}

// Clear what reaches over from the next pose. A shape that lies mostly in one cell belongs to it.
// Poses that touch cannot be told apart, so they stay cut at the line.
export function clearNeighbours(data: Uint8ClampedArray, width: number, columns: number) {
  const count = data.length / 4,
    height = count / width
  const cell = (p: number) =>
    Math.floor(((p % width) * columns) / width) + columns * Math.floor((Math.floor(p / width) * 2) / height)
  const queue = new Int32Array(count),
    seen = new Uint8Array(count)
  const accept = (p: number) => {
    if (seen[p] || data[4 * p + 3] <= 8) return false
    seen[p] = 1
    return true
  }
  for (let p = 0; p < count; p++) {
    if (!accept(p)) continue
    queue[0] = p
    const end = flood(queue, width, 1, accept)
    const share = Array<number>(columns * 2).fill(0)
    for (let i = 0; i < end; i++) share[cell(queue[i])]++
    const most = Math.max(...share)
    if (most === end || most < end * 0.75) continue
    const home = share.indexOf(most)
    for (let i = 0; i < end; i++) if (cell(queue[i]) !== home) data.fill(0, 4 * queue[i], 4 * queue[i] + 4)
  }
}

// Each pose came from a square cell in the middle of the frame. Ink on its edge continues outside.
export function clipped(data: Uint8ClampedArray, w: number, h: number) {
  const span = Math.min(w, h),
    l = Math.floor((w - span) / 2),
    t = Math.floor((h - span) / 2)
  const sides = [0, 0, 0, 0]
  const ink = (x: number, y: number) => +(data[4 * (y * w + x) + 3] > 64)
  for (let i = 0; i < span; i++) {
    sides[0] += ink(l + i, t)
    sides[1] += ink(l + i, t + span - 1)
    sides[2] += ink(l, t + i)
    sides[3] += ink(l + span - 1, t + i)
  }
  return sides.some((n) => n > 2)
}

// Face right. The leading outline of the head is more stable than the centre
// of the whole silhouette when a tail rises or the trailing arm swings.
export function walkMark(data: Uint8ClampedArray, w: number, h: number, outW: number, outH: number) {
  const visible = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 96
  let top = h,
    bottom = -1
  for (let y = 0; y < h; y++) {
    let count = 0
    for (let x = 0; x < w; x++) if (visible(x, y)) count++
    if (count < Math.max(3, w * 0.01)) continue
    top = Math.min(top, y)
    bottom = y
  }
  if (bottom < 0) throw Error('걷기 그림에 빈 칸이 있습니다.')
  const height = bottom - top
  let face = 0
  for (let y = top + Math.floor(height * 0.15); y <= top + height * 0.49; y++) {
    for (let x = w - 1; x > face; x--)
      if (visible(x, y)) {
        face = x
        break
      }
  }
  const shoes: { left: number; right: number }[] = []
  for (let x = 0; x < w; x++)
    for (let y = bottom; y >= bottom - height * 0.032; y--) {
      if (!visible(x, y)) continue
      const prev = shoes.at(-1)
      if (!prev || x - prev.right > w * 0.03) shoes.push({ left: x, right: x })
      else prev.right = x
      break
    }
  const mid = (shoe: (typeof shoes)[number]) => ((shoe.left + shoe.right) * 0.5 * outW) / w
  return {
    face: (face * outW) / w,
    back: mid(shoes[0]),
    front: mid(shoes.at(-1)!),
    y: Math.min(outH - 1, Math.round((bottom * outH) / h))
  }
}

export function walkSteps(marks: ReturnType<typeof walkMark>[], width: number) {
  const offset = [marks[0], marks[4]].reduce((sum, m) => sum + m.face - (m.front + m.back) / 2, 0) / 2
  const x = marks.map((m) => Math.max(0, Math.min(width - 1, Math.round(m.face - offset))))
  return marks.map((m, i) => {
    const next = (i + 1) % marks.length
    // At each change of support, measure to the rear foot of the next contact,
    // then start the new step on the front foot.
    const foot = (i % 4 < 2 ? m.front : m.back) - x[i]
    const end = (next % 4 === 1 ? marks[next].front : marks[next].back) - x[next]
    return { foot: [x[i], m.y] as [number, number], stride: Math.max(1, Math.round(foot - end)) }
  })
}
