import { attackTimes } from '../core/pace'
import { balance, cadence, defaultStride, gait, outline, screenFront, track } from '../core/walk'
import { canvas, decode, type Session } from './session'
import { clearNeighbours, fitSwings, landmarks, timings, walkMark, walkSteps } from '../core/jump'
import { sharedShift, upright } from '../core/standing'
import { clearDraftHaze } from '../core/pixels'

import { footLimit, type MotionData, type Padding, type Painting } from '../shared/model'
export type Sheet = { motion: MotionData; frames: HTMLCanvasElement[]; ground: [number, number] }
export function originalPixels(c: HTMLCanvasElement, doc: Painting, pad?: Padding) {
  return c.getContext('2d')!.getImageData(pad?.left ?? 0, pad?.top ?? 0, doc.width, doc.height).data
}
export async function readSheet(s: Session, bytes: Uint8Array, movement = ''): Promise<Sheet> {
  const source = await decode(bytes)
  const kind = s.active,
    walk = kind === 'walk',
    attack = s.attack,
    count = attack?.planned ?? attack?.frames.length ?? (walk ? 8 : kind === 'jump' ? 5 : 6),
    cols = count > 6 ? 4 : 3
  const sw = source.width / cols,
    sh = source.height / 2
  if (Math.abs(sw / sh - 1) > 0.04)
    throw Error(
      cols === 4
        ? '가로 네 칸, 세로 두 칸인 동작 그림이 필요합니다.'
        : '가로 세 칸, 세로 두 칸인 동작 그림이 필요합니다.'
    )
  const ctx = source.getContext('2d')!
  const all = ctx.getImageData(0, 0, source.width, source.height)
  clearDraftHaze(all.data, source.width)
  if (kind === 'attack') fitSwings(all.data, source.width, cols)
  clearNeighbours(all.data, source.width, cols)
  ctx.putImageData(all, 0, 0)
  const { width: w, height: h, outputWidth, outputHeight } = s.doc
  const span = Math.min(w, h)
  const frames = Array.from({ length: count }, (_, i) => {
    const c = canvas(w, h)
    const pen = c.getContext('2d')!
    pen.imageSmoothingQuality = 'high'
    // Cut first, then scale. Smoothing would mix in the edge of the next cell.
    const tile = canvas(Math.floor(sw), Math.floor(sh))
    tile
      .getContext('2d')!
      .drawImage(source, -Math.round((i % cols) * sw), -Math.round(Math.floor(i / cols) * sh))
    pen.drawImage(tile, (w - span) / 2, (h - span) / 2, span, span)
    return c
  })
  const measure = (c: HTMLCanvasElement, planted?: number, pad?: Padding) => {
    const data = originalPixels(c, s.doc, pad)
    const mark = landmarks(data, w, h, outputWidth, outputHeight, planted)
    if (!mark) throw Error('빈 그림이 있습니다. 기준 그림과 각 컷을 확인해 주세요.')
    return mark
  }
  const standing = ({ stance, foot }: ReturnType<typeof measure>): [number, number] => {
    return [stance ?? foot[0], foot[1]]
  }
  const old = s.motion,
    ground = s.doc.ground ?? standing(measure(s.bottomBase))
  const stands = kind === 'attack' || kind === 'hit'
  const walked = (cuts: HTMLCanvasElement[], prior?: MotionData) => {
    const marks = cuts.map((c, i) => {
      const data = originalPixels(c, s.doc, prior?.frames[i].pad)
      return { ...walkMark(data, w, h, outputWidth, outputHeight), shape: outline(data, w, h) }
    })
    const body = track(marks.map(m => m.shape), marks.map(m => [outputWidth / 2, m.y]), outputWidth, outputHeight, gait(movement + ' ' + s.doc.name))
    if (!body) throw Error('걷기 그림에 빈 칸이 있습니다.')
    const steps = walkSteps(marks.map((m, i) => ({ ...m, body: body.x[i], y: body.y[i] })), outputWidth)
    return cadence(steps, old?.scale ?? 100, body.even ? defaultStride(outputHeight) : undefined)
  }
  const placed = (cuts: HTMLCanvasElement[], prior?: MotionData) => {
    let planted: number | undefined,
      offset = 0
    return cuts.map((c, i) => {
      const mark = measure(c, planted, prior?.frames[i].pad)
      const foot = !stands && upright[kind].includes(i) ? standing(mark) : mark.foot
      // Track one sole, keeping the initial distance from that sole to the stance midpoint.
      if (stands && i === 0) offset = (mark.stance ?? foot[0]) - foot[0]
      if (stands) {
        planted = foot[0]
        foot[0] = Math.max(0, Math.min(outputWidth - 1, planted + offset))
      }
      return foot
    })
  }
  function carry(feet: [number, number][]) {
    if (!old) return
    let before: [number, number][]
    try {
      before = walk ? walked(s.bottomFrames, old).map((f) => f.foot) : placed(s.bottomFrames, old)
    } catch {
      return // An erased cut has no foot to compare.
    }
    const x = (list: [number, number][]) => list.map((foot) => foot[0])
    const shift = sharedShift(x(old.frames.map((f) => f.foot)), x(before), outputHeight * 0.02)
    for (const foot of feet) foot[0] = Math.max(0, Math.min(outputWidth - 1, foot[0] + shift))
  }
  if (walk) {
    const steps = walked(frames)
    carry(steps.map((step) => step.foot))
    return {
      motion: {
        kind: 'walk',
        id: old?.id ?? crypto.randomUUID(),
        scale: old?.scale ?? 100,
        frames: steps.map((step, i) => ({
          ...step,
          id: old?.frames[i].id ?? crypto.randomUUID(),
          image: crypto.randomUUID()
        }))
      },
      frames,
      ground
    }
  }
  const times = {
    jump: timings,
    attack: kind === 'attack' ? attackTimes(count, attack?.strike ?? 3, attack?.pace) : [],
    hit: [30, 40, 50, 40, 40, 40],
    defeat: [70, 80, 90, 90, 110, 160]
  }
  const feet = placed(frames)
  carry(feet)
  const common = {
    id: attack?.id ?? old?.id ?? crypto.randomUUID(),
    scale: attack?.scale ?? old?.scale ?? 100,
    frames: feet.map((foot, i) => ({
      id: old?.frames[i].id ?? crypto.randomUUID(),
      image: crypto.randomUUID(),
      foot,
      ms: old?.frames[i].ms ?? times[kind][i]
    }))
  }
  if (kind === 'jump')
    return { motion: { ...common, kind, airMs: old?.kind === 'jump' ? old.airMs : 780 }, frames, ground }
  if (kind === 'attack') {
    const start = s.startingCut
    if (start) {
      frames[0] = s.image(start.image)!
      common.frames[0] = { ...structuredClone(start), id: common.frames[0].id, image: common.frames[0].image, ms: common.frames[0].ms }
    }
    return { motion: { ...attack, ...common, kind, pace: undefined, planned: undefined, strike: attack?.strike ?? 3 }, frames, ground }
  }
  return { motion: { ...common, kind }, frames, ground }
}

export function walkRepair(s: Session, motion: MotionData) {
  if (motion.kind !== 'walk') return
  const d = s.doc
  const shapes = motion.frames.map(f => outline(originalPixels(s.bottom(f), d, f.pad), d.width, d.height))
  const plan = balance(shapes, motion.frames, d.outputWidth, d.outputHeight, gait(d.name), motion.scale,
    s.view ? screenFront(s.view.dir, d.game?.camera === 'quarter') : 1, motion.frames.map(f => footLimit(d, f.pad)))
  if (!plan?.shaky) return
  return () => {
    s.remember()
    motion.frames.forEach((f, i) => Object.assign(f, plan.corrected[i]))
    s.changed()
  }
}
