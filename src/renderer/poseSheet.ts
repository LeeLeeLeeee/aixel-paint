import { fitRig, poseAt } from '../core/quadruped'
import type { Guide, Point, Rig } from '../shared/pose'
import { canvas, type Session } from './session'

export function squareSource(c: HTMLCanvasElement, size: number) {
  const out = canvas(size, size),
    ratio = size / Math.max(c.width, c.height)
  const w = c.width * ratio,
    h = c.height * ratio
  out.getContext('2d')!.drawImage(c, (size - w) / 2, (size - h) / 2, w, h)
  return out
}
export function detect(c: HTMLCanvasElement) {
  return fitRig(squareSource(c, 192).getContext('2d')!.getImageData(0, 0, 192, 192).data, 192)
}
export function paintPose(ctx: CanvasRenderingContext2D, p: ReturnType<typeof poseAt>) {
  const { body, head, tail, base, legs } = p
  const oval = (b: Rig['body'], color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(b.x, b.y, b.w / 2, b.h / 2, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const line = (color: string, w: number, a: Point, ...points: Point[]) => {
    ctx.beginPath()
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.lineWidth = w
    ctx.strokeStyle = color
    ctx.moveTo(a.x, a.y)
    for (const q of points) ctx.lineTo(q.x, q.y)
    ctx.stroke()
  }
  function paws(near: boolean) {
    const width = Math.min(body.w * 0.14, body.h * 0.3)
    for (const l of legs.filter((l) => l.near === near)) {
      const color = near ? '#ff873b' : '#8059b7'
      const heel = { x: l.paw.x, y: l.paw.y - width * 0.4 }
      line(color, width, l.root, l.knee, heel)
      line(color, width * 0.8, heel, { x: heel.x + width * 0.47, y: heel.y })
    }
  }
  paws(false)
  if (tail) line('#66b99f', body.h * 0.45, base, tail)
  line('#58aad1', Math.min(body.h, head.h) * 0.59, body, head)
  oval(body, '#e7b355')
  paws(true)
  oval(head, '#54a9e7')
  oval({ x: head.x + head.w * 0.43, y: head.y + head.h * 0.12, w: head.w * 0.23, h: head.h * 0.21 }, '#246ea3')
}

// Use one camera across the sequence. Include moved joints in the safe margins.
export function poseSheet(guide: Guide) {
  const poses = guide.cuts.map((_, i) => poseAt(guide, i))
  const { floor, body } = guide.rig
  let scale = 1.35
  for (const p of poses) {
    for (const q of [p.head, p.body, ...p.legs.flatMap((l) => [l.paw, l.knee]), p.tail]) {
      if (!q) continue
      const box = q === p.body ? p.body : q === p.head ? p.head : undefined
      const x = box ? box.w * 0.56 : body.h * 0.26,
        y = box ? box.h * 0.5 : body.h * 0.24
      scale = Math.min(
        scale,
        470 / Math.max(1, body.x - q.x + x),
        330 / Math.max(1, q.x - body.x + x),
        760 / Math.max(1, floor - q.y + y),
        40 / Math.max(1, q.y - floor + (q === p.tail ? y : 0))
      )
    }
  }
  const sheet = canvas(2048, 1024)
  const ctx = sheet.getContext('2d')!
  poses.forEach((p, i) => {
    const n = i
    ctx.save()
    ctx.translate(512 * ((n % 4) + 0.57), 512 * (Math.floor(n / 4) + 0.86))
    ctx.scale(0.512 * scale, 0.512 * scale)
    ctx.translate(-body.x, -floor)
    paintPose(ctx, p)
    ctx.restore()
  })
  return sheet
}

function placement(s: Session, index: number) {
  const frame = s.motion?.frames[index],
    ground = s.doc.ground
  if (!frame || !ground || !s.motion) return
  const { outputWidth: w, outputHeight: h } = s.doc
  const scale = s.motion.scale / 100,
    unit = 1000 / Math.max(w, h)
  const image = s.frames[index]
  const ratio = w / s.doc.width
  const x = ground[0] - (frame.foot[0] + (frame.pad?.left ?? 0) * ratio) * scale
  const y = ground[1] - (frame.foot[1] + (frame.pad?.top ?? 0) * ratio) * scale
  return { image, x: 500 + (x - w / 2) * unit, y: 500 + (y - h / 2) * unit, scale: ratio * scale * unit }
}

export function overlay(s: Session, index: number) {
  const pos = placement(s, index)
  if (!pos) return
  const { image, x, y, scale } = pos,
    out = canvas(1000, 1000)
  out.getContext('2d')!.drawImage(image, x, y, image.width * scale, image.height * scale)
  return out
}

export function onCut(s: Session, guide: Guide, index: number) {
  const { image, x, y, scale } = placement(s, index)!
  const out = canvas(image.width, image.height),
    ctx = out.getContext('2d')!
  ctx.scale(1 / scale, 1 / scale)
  ctx.translate(-x, -y)
  paintPose(ctx, poseAt(guide, index))
  return out
}
