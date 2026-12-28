import type { Guide, Joint, Point, Rig } from '../shared/pose'

export const defaultRig: Rig = {
  head: { x: 750, y: 321, w: 194, h: 176 },
  body: { x: 525, y: 506, w: 344, h: 176 },
  floor: 820,
  tail: { x: 134, y: 398 }
}
export function newGuide(rig: Rig, biped = false): Guide {
  return { biped, rig, cuts: Array.from({ length: 8 }, () => ({})) }
}
export function fitRig(data: Uint8ClampedArray, side: number, biped = false): Rig {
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
  const head = biped ? upper : upper.filter((x) => x > cx - 0.12 * h)
  if (!head.length) return defaultRig
  const left = Math.min(...head),
    right = Math.max(...head)
  const tailX = Math.min(...all)
  if (biped) {
    // Seed the two adjustable lines at the neck and the strongest clothing seam below it.
    const peak = (from: number, to: number, score: (y: number) => number) => {
      let best = top + Math.round(h * from)
      for (let y = best + 1; y <= top + h * to; y++) if (score(y) > score(best)) best = y
      return best
    }
    const neck = peak(0.27, 0.49, (y) => rows[y - 1].length - rows[y + 1].length)
    const waist = peak(0.53, 0.7, (y) =>
      rows[y].reduce((sum, x) => {
        const a = 4 * ((y - 1) * side + x),
          b = a + 8 * side
        if (data[a + 3] < 128 || data[b + 3] < 128) return sum
        return (
          sum + Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2])
        )
      }, 0)
    )
    const hipY = waist * scale,
      shoulderY = Math.min(neck * scale, hipY - 30)
    return {
      floor: (floor + 1) * scale,
      head: {
        x: ((left + right) * scale) / 2,
        y: ((top + neck) * scale) / 2,
        w: Math.max(50, (right - left) * scale),
        h: Math.max(30, (neck - top) * scale)
      },
      body: {
        x: cx * scale,
        y: (shoulderY + hipY) / 2,
        w: Math.max(30, rows[waist].length * scale),
        h: hipY - shoulderY
      }
    }
  }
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
type Foot = (typeof feet)[number]
const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y })
const diff = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
const mul = (a: Point, k: number) => ({ x: a.x * k, y: a.y * k })
const norm = (a: Point) => Math.hypot(a.x, a.y)
const rotate = (a: Point, t: number) => ({
  x: a.x * Math.cos(t) - a.y * Math.sin(t),
  y: a.x * Math.sin(t) + a.y * Math.cos(t)
})

export function stridePercent(g: Guide) {
  return g.stride ?? (g.biped ? 64 : 50)
}

export function reverseSteps(g: Guide): Guide {
  return { ...g, reverse: !g.reverse, cuts: [...g.cuts.slice(4), ...g.cuts.slice(0, 4)] }
}

export function poseAt(g: Guide, i: number) {
  const { rig, cuts, biped } = g
  const phase = (i + (g.reverse ? 4 : 0)) % 8
  const { body: b, head: h, floor } = rig,
    cut = cuts[i],
    tilt = cut.tilt ?? 0
  const place = (key: Joint, p: Point) => add(p, cut[key] ?? { x: 0, y: 0 })
  const span = biped ? { x: 0, y: -b.h / 2 } : { x: 0.31 * b.w, y: 0 }
  const length = Math.max(1, floor - b.y + span.y)
  const stride = (length * stridePercent(g)) / 100
  const steps = feet.map((key, k) => {
    const front = k % 2 === 0,
      near = k < 2,
      arm = front && biped
    const leading = biped ? !front : front
    const step = (phase + (leading === near ? 0 : 4)) % 8
    const reach = arm ? b.h * 1.2 : length
    const dx = [1, 0.66, 0.22, -0.34, -1, -0.82, -0.25, 0.64][step] * (arm ? 0.52 * reach : stride)
    const lift = [0, 0, 0, 0, 0, 0.21, 0.37, 0.23][step] + (near || biped ? 0 : 0.06)
    return { key, near, front, arm, reach, dx, lift }
  })
  // Lower the pelvis just enough for a planted foot to stay on the ground.
  const drop = Math.max(
    [0, 0.09, 0, -0.09][i % 4] * length,
    ...steps.map(({ dx, lift, arm }) => (arm ? -length : length * (1 - lift) - Math.sqrt(length ** 2 - dx ** 2)))
  )
  const center = { x: b.x, y: b.y + drop }
  const body = { ...b, ...place('body', center), tilt }
  const axis = rotate(span, tilt)
  const shoulder = add(body, axis),
    hip = diff(body, axis)
  const head = { ...h, ...place('head', add(h, diff(shoulder, add(b, span)))) }
  const legs = steps.map(({ key, front, near, arm, dx, lift, reach }) => {
    const root = front ? shoulder : hip
    const rest = arm
      ? { x: center.x + dx, y: center.y + span.y + reach * 0.84 }
      : { x: b.x + (front ? span.x : -span.x) + dx, y: floor - lift * length }
    const target = place(key, rest)
    const delta = diff(target, root),
      d = norm(delta)
    const offset = d > reach ? mul(delta, reach / d) : delta
    const paw = add(root, offset)
    // A quadratic bend has no hard elbow. Straighten as the limb extends.
    const bend = (front ? 1 : -1) * Math.min(0.24, Math.sqrt(Math.max(0, reach ** 2 - d ** 2)) / (2 * Math.max(1, d)))
    const knee = add(add(root, mul(offset, 0.5)), mul({ x: -offset.y, y: offset.x }, bend))
    return { key, root, paw, knee, near, reach, rest }
  })
  const base = add(body, rotate({ x: -0.41 * b.w, y: 0 }, tilt))
  const tail =
    rig.tail &&
    place(
      'tail',
      add(base, rotate(diff(rig.tail, { x: b.x - 0.41 * b.w, y: b.y }), 0.64 * Math.sin((phase * Math.PI) / 4)))
    )
  const points: Partial<Record<Joint, Point>> = { head, body, tail }
  for (const l of legs) points[l.key] = l.paw
  return { head, body, base, tail, legs, points, shoulder, hip }
}

// Move only the selected end of the spine, pivoting around the other end.
// Stop rotating at the first reachable angle, or the closest angle if too far.
export function aim(g: Guide, i: number, key: Foot, target: Point, assist: boolean) {
  const cut = g.cuts[i],
    pose = poseAt(g, i),
    leg = pose.legs[feet.indexOf(key)]
  const pivot = leg.root === pose.shoulder ? pose.hip : pose.shoulder
  const axis = diff(leg.root, pivot),
    goal = diff(target, pivot)
  const a = norm(axis),
    b = norm(goal)
  if (assist && norm(diff(leg.root, target)) > leg.reach && b > 0) {
    const arc = Math.atan2(axis.x * goal.y - axis.y * goal.x, axis.x * goal.x + axis.y * goal.y)
    const margin = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - leg.reach ** 2) / (2 * a * b))))
    // Both ways round are equally far when the target is behind the pivot. Fade out there, or the body flips over.
    const fade = Math.min(1, (3 * (Math.PI - Math.abs(arc))) / Math.PI)
    const next = pose.body.tilt + Math.sign(arc) * fade * Math.max(0, Math.abs(arc) - margin)
    cut.tilt = Math.max(-1.35, Math.min(1.35, next))
    const shift = mul(diff(rotate(axis, cut.tilt - pose.body.tilt), axis), 0.5)
    cut.body = add(cut.body ?? { x: 0, y: 0 }, shift)
  }
  cut[key] = diff(target, leg.rest)
  const paw = poseAt(g, i).points[key]!
  cut[key] = diff(paw, leg.rest)
  return norm(diff(paw, target)) > 0.5
}
