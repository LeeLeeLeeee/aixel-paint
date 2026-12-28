import type { Jump } from '../shared/model'
import { flood } from './pixels'

export const timings = [110, 190, 180, 200, 100]

export function landmarks(data: Uint8ClampedArray, w: number, h: number, outW: number, outH: number) {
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
  for (let j = y; j >= 0; j--)
    for (let x = 0; x < w; x++) {
      if (!visible(x, j)) continue
      xSum += x
      n++
      columns[x]++
      if (y - j <= h * 0.006) band.add(x)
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
  const closest = regions.sort((a, b) => Math.abs(mid(a) - center) - Math.abs(mid(b) - center))[0]
  // Give long vertical runs through the torso more weight than the thin extremities.
  let weight = 0,
    body = 0
  for (let x = 0; x < w; x++) {
    const mass = columns[x] ** 3
    body += mass * x
    weight += mass
  }
  return {
    body: ((body / weight) * outW) / w,
    foot: [Math.round((mid(closest) * outW) / w), Math.min(outH - 1, Math.round((y * outH) / h))] as [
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
  return 4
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
