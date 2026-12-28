import type { Guide, Joint, Point, Rig } from '../shared/pose'

export const defaultRig: Rig = {
  head: { x: 750, y: 321, w: 194, h: 176 },
  body: { x: 525, y: 506, w: 344, h: 176 },
  floor: 820,
  tail: { x: 134, y: 398 }
}
export function newGuide(rig: Rig): Guide {
  return { enabled: false, rig, cuts: Array.from({ length: 8 }, () => ({})) }
}
export function fitRig(data: Uint8ClampedArray, side: number): Rig {
  // Ignore the translucent halo. Paws typically form several runs near the floor.
  const rows = Array.from({ length: side }, (_, y) => {
    const xs: number[] = []
    for (let x = 0; x < side; x++) if (data[4 * (y * side + x) + 3] >= 128) xs.push(x)
    return xs.length > 1 ? xs : []
  })
  const top = rows.findIndex((r) => r.length)
  if (top < 0) return defaultRig
  const floor = side - 1 - [...rows].reverse().findIndex((r) => r.length)
  const h = floor - top
  if (h < side / 10) return defaultRig
  const band = (a: number, b: number) => rows.slice(top + Math.round(h * a), top + Math.round(h * b) + 1).flat()
  const feet = band(0.91, 1),
    upper = band(0.18, 0.44),
    all = rows.flat()
  if (!feet.length || !upper.length) return defaultRig
  const scale = 1000 / side
  const hip = Math.min(...feet),
    shoulder = Math.max(...feet),
    cx = (hip + shoulder) / 2
  const head = upper.filter((x) => x > cx - 0.12 * h)
  if (!head.length) return defaultRig
  const left = Math.min(...head),
    right = Math.max(...head)
  const tailX = Math.min(...all)
  return {
    floor: (floor + 1) * scale,
    head: {
      x: ((left + right) / 2) * scale,
      y: (top + 0.3 * h) * scale,
      w: Math.max(50, (right - left) * scale),
      h: 0.59 * h * scale
    },
    body: {
      x: cx * scale,
      y: (floor - 0.29 * h) * scale,
      w: Math.max(0.4 * h, shoulder - hip) * scale,
      h: 0.3 * h * scale
    },
    tail: hip - tailX > h * 0.17 ? { x: (tailX + 0.08 * h) * scale, y: (floor - 0.55 * h) * scale } : undefined
  }
}
export const feet = ['front', 'back', 'farFront', 'farBack'] as const
export function poseAt({ rig, cuts }: Guide, i: number) {
  const { body: b, head: h, floor } = rig
  const leg = Math.max(45, floor - b.y)
  const bob = [0, 0.09, 0, -0.09][i % 4] * leg
  const place = (key: Joint, x: number, y: number) => {
    const d = cuts[i][key]
    return { x: x + (d?.x ?? 0), y: y + (d?.y ?? 0) }
  }
  const body = { ...b, ...place('body', b.x, b.y + bob) }
  const head = { ...h, ...place('head', h.x, h.y + bob) }
  const legs = feet.map((key, k) => {
    const front = k % 2 === 0,
      near = k < 2
    const step = (i + (front === near ? 0 : 4)) % 8
    const root = { x: body.x + (front ? 0.31 : -0.31) * b.w, y: body.y }
    const reach = Math.min(b.w * 0.23, leg * 0.55)
    const paw = place(
      key,
      root.x + [1, 0.66, 0.22, -0.34, -1, -0.82, -0.25, 0.64][step] * reach,
      floor - (near ? 0 : 0.06 * leg) - [0, 0, 0, 0, 0, 0.21, 0.37, 0.23][step] * leg
    )
    const knee =
      paw.y < root.y && front
        ? { x: paw.x - 12, y: root.y - 15 }
        : { x: (root.x + paw.x) / 2 + (front ? -1 : 1) * leg * 0.1, y: (root.y + paw.y) * 0.5 }
    return { key, root, paw, knee, near }
  })
  const base = { x: body.x - 0.41 * b.w, y: body.y }
  const angle =
    Math.atan2(b.y - (rig.tail?.y ?? b.y), b.x - 0.41 * b.w - (rig.tail?.x ?? b.x)) + Math.sin((i * Math.PI) / 4) * 0.64
  const length = rig.tail ? Math.hypot(b.x - 0.41 * b.w - rig.tail.x, b.y - rig.tail.y) : 0
  const tail = rig.tail && place('tail', base.x - length * Math.cos(angle), base.y - length * Math.sin(angle))
  const points: Partial<Record<Joint, Point>> = { head, body, tail }
  for (const leg of legs) points[leg.key] = leg.paw
  return { head, body, base, tail, legs, points }
}
