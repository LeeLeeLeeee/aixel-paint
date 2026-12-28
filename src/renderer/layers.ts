import type { PaintLayer } from '../shared/model'
import type { Session } from './session'

export type Target = { id: string; image: string }

export function layer(image: string, name: string): PaintLayer {
  return { id: crypto.randomUUID(), name, image, opacity: 100, visible: true, locked: false, clip: false }
}

export type PieceSide = 'front' | 'back'
export const pieceName = '옮긴 조각'
// A piece put behind the body sits lowest, but redrawing and measuring still need the body.
export function drawingLayer(stack?: PaintLayer[]) {
  if (!stack?.[0].name.startsWith(pieceName)) return stack?.[0]
  return stack.find(l => l.name === '그림') ?? stack[0]
}
export function insertPiece(stack: PaintLayer[], active: PaintLayer, next: PaintLayer, side: PieceSide) {
  let at = stack.indexOf(active)
  if (side === 'front') {
    at++
    while (stack[at]?.clip) at++
  }
  next.opacity = active.opacity
  stack.splice(at, 0, next)
}

// The live stroke, the saved composite and the batch preview use the same renderer.
export function compose(s: Session, dst: HTMLCanvasElement, stack: PaintLayer[], source = (l: PaintLayer) => s.image(l.image)!) {
  const ctx = dst.getContext('2d')!
  ctx.clearRect(0, 0, dst.width, dst.height)
  let group: CanvasRenderingContext2D | undefined
  for (let i = 0; i < stack.length; i++) {
    const base = stack[i]
    if (base.clip || !base.visible || !base.opacity) continue
    ctx.globalAlpha = base.opacity / 100
    if (!stack[i + 1]?.clip) {
      ctx.drawImage(source(base), 0, 0)
      continue
    }
    // Clip against this layer alone. Earlier layers must never extend its silhouette.
    if (!group) {
      const c = document.createElement('canvas')
      c.width = dst.width
      c.height = dst.height
      group = c.getContext('2d', { willReadFrequently: true })!
    }
    group.globalCompositeOperation = 'copy'
    group.globalAlpha = 1
    group.drawImage(source(base), 0, 0)
    group.globalCompositeOperation = 'source-atop'
    while (stack[i + 1]?.clip) {
      const item = stack[++i]
      if (!item.visible || !item.opacity) continue
      group.globalAlpha = item.opacity / 100
      group.drawImage(source(item), 0, 0)
    }
    ctx.drawImage(group.canvas, 0, 0)
  }
  ctx.globalAlpha = 1
}

// Session canvases are immutable. Reuse the scan for thumbnails and fill defaults.
type Bounds = { x: number; y: number; w: number; h: number }
const bounds = new WeakMap<HTMLCanvasElement, Bounds | null>()
export function inkBounds(c: HTMLCanvasElement) {
  const cached = bounds.get(c)
  if (cached !== undefined) return cached
  const { width, height } = c
  const { data } = c.getContext('2d')!.getImageData(0, 0, width, height)
  let left = width, top = height, right = -1, bottom = -1
  for (let p = 0; p < width * height; p++) {
    if (!data[p * 4 + 3]) continue
    left = Math.min(left, p % width)
    right = Math.max(right, p % width)
    top = Math.min(top, Math.floor(p / width))
    bottom = Math.floor(p / width)
  }
  const box = right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
  bounds.set(c, box)
  return box
}
