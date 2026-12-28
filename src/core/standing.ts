import { motionKey, readyMotions, type MotionData, type Painting } from '../shared/model'

// Compare poses that should be upright. No jump frame is a reliable standing pose.
export const upright: Record<MotionData['kind'], number[]> = {
  walk: [0, 4],
  attack: [0, 5],
  hit: [5],
  defeat: [0],
  jump: []
}
export function standingCuts(m: MotionData) {
  if (m.kind !== 'attack') return upright[m.kind]
  // A linked attack starts in the pose of the one before it, and a strike may stretch or crouch.
  return [0, m.frames.length - 1].filter(i => i !== m.strike && (i || !m.start))
}
// Takeoff and landing crouch. For size alone compare the rising and falling poses.
export const sizeCuts = (m: MotionData) => m.kind === 'jump' ? [1, 3] : standingCuts(m)

export function silhouette(data: Uint8ClampedArray, width: number, outputHeight: number) {
  const height = data.length / 4 / width
  let top = height,
    bottom = -1,
    area = 0
  for (let y = 0; y < height; y++) {
    let n = 0
    for (let x = 0; x < width; x++) if (data[4 * (y * width + x) + 3] >= 128) n++
    if (n < Math.max(2, width * 0.005)) continue
    top = Math.min(top, y)
    bottom = y
    area += n
  }
  return { height: Math.max(0, Math.round(((bottom - top + 1) * outputHeight) / height)), area }
}
type Shape = ReturnType<typeof silhouette>
export function standingHeight(
  kind: MotionData['kind'],
  scale: number,
  base: Shape,
  read: (i: number) => Shape, indices = upright[kind]
) {
  const poses = indices.map(read)
  if (!base.height || !poses.length) return
  const h = poses[0].height
  const moving = kind === 'walk' || kind === 'jump'
  if (moving && poses.some(p => {
    const outline = p.height * scale / (base.height * 100) - 1
    const body = Math.sqrt(p.area / base.area) * scale / 100 - 1
    return !Number.isFinite(body) || Math.abs(body) < 0.075 || body * outline <= 0
  })) return
  // A crouch shortens the outline without shrinking its area in proportion.
  if (
    !h ||
    poses.some(
      (p) =>
        Math.abs(p.height / h - 1) > 0.05 ||
        Math.abs((Math.sqrt(p.area / base.area) * base.height) / p.height - 1) > (kind === 'walk' ? 0.12 : 0.09)
    )
  )
    return
  const height = poses.reduce((sum, p) => sum + p.height, 0) / poses.length
  const current = Math.round((height * scale) / 100)
  if (Math.abs(current / base.height - 1) < 0.08) return
  const target = Math.round((base.height * 20) / height) * 5
  if (target < 60 || target > 140) return
  return {
    base: base.height,
    current,
    target,
    after: Math.round((height * target) / 100),
    cuts: indices.map((i) => i + 1)
  }
}

export function bodyShift(
  motion: MotionData,
  width: number,
  height: number,
  groundX: number,
  base: { body: number; stance?: number },
  body: (i: number) => number | undefined
) {
  const offsets = standingCuts(motion).map((i) => {
    const torso = body(i)
    if (torso === undefined) return NaN
    return ((torso - motion.frames[i].foot[0]) * motion.scale) / 100 - (base.body - groundX)
  })
  const diff = offsets.reduce((a, b) => a + b, 0) / offsets.length
  const tolerance = height * 0.05
  if (
    !Number.isFinite(diff) ||
    Math.abs(diff) <= tolerance ||
    offsets.some((d) => Math.abs(d - diff) > tolerance)
  )
    return
  const pixels = Math.sign(diff) * Math.round(Math.abs(diff))
  if (base.stance !== undefined && Math.abs(diff + base.stance - groundX) <= tolerance)
    return { pixels, ground: base.stance }
  // Preserve the relative positions of the entire motion and its strides.
  const shift = Math.round((diff * 100) / motion.scale)
  if (!shift || motion.frames.some((f) => f.foot[0] + shift < 0 || f.foot[0] + shift >= width)) return
  return { pixels, shift }
}

// Every motion stands on the same reference foot. Move it only if fewer motions end up off.
export function alignment(
  motions: MotionData[],
  current: MotionData,
  width: number,
  height: number,
  groundX: number,
  base: { body: number; stance?: number },
  body: (motion: MotionData, i: number) => number | undefined
) {
  const check = (m: MotionData, x: number, b = base) => bodyShift(m, width, height, x, b, (i) => body(m, i))
  const own = check(current, groundX)
  if (own?.ground === undefined) return own
  const { ground } = own
  const off = (x: number) => motions.filter((m) => check(m, x)).map((m) => m.kind)
  const others = off(ground)
  if (others.length < off(groundX).length) return { ...own, others }
  return check(current, groundX, { body: base.body }) ?? { ...own, others }
}

// A shift given to the whole motion belongs to the character, so a redraw keeps it.
// Cuts placed one by one do not agree on a distance.
export function sharedShift(placed: number[], measured: number[], tolerance: number) {
  const moved = placed.map((x, i) => x - measured[i])
  const middle = [...moved].sort((a, b) => a - b)[moved.length >> 1]
  return moved.filter((d) => Math.abs(d - middle) <= tolerance).length > moved.length / 2 ? middle : 0
}

// Use the exported scale, even for poses where we cannot safely suggest a correction.
export function heightWarnings(doc: Painting, measure: (image: string) => number) {
  const omitted = doc.turn && readyMotions(doc.turn).omitted
  const views = doc.turn?.filter(v => !v.flip) ?? [
    { dir: undefined, image: doc.layers[0].image, motions: doc.motions }
  ]
  return views.flatMap(view => {
    const base = measure(view.image)
    if (!base) return []
    return view.motions.flatMap(m => {
      const { kind, frames, scale } = m
      if (!frames.length || omitted?.has(motionKey(m))) return []
      const poses = kind === 'jump' ? frames : standingCuts(m).map(i => frames[i])
      const heights = poses.map(f => measure(f.image) * scale / 100)
      // One pose near the standing height is enough. The others may tuck, crouch or stretch.
      if (Math.min(...heights) <= base * 1.1 && Math.max(...heights) >= base * 0.9) return []
      const current = Math.round(heights.reduce((a, b) => a + b, 0) / heights.length)
      if (!current || Math.abs(current - base) * 10 <= base) return []
      return [{ dir: view.dir, kind, base, current, ...(m.kind === 'attack' && m.name ? {name:m.name} : {}) }]
    })
  })
}
