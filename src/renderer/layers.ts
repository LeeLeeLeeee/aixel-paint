import type { PaintLayer } from '../shared/model'
import type { Session } from './session'

export type Target = { id: string; image: string }

export function layer(image: string, name: string): PaintLayer {
  return { id: crypto.randomUUID(), name, image, opacity: 100, visible: true, locked: false, clip: false }
}

// The live stroke, the saved composite and the batch preview use the same renderer.
export function compose(s: Session, dst: HTMLCanvasElement, stack: PaintLayer[], live?: HTMLCanvasElement, active = s.layer) {
  const ctx = dst.getContext('2d')!
  ctx.clearRect(0, 0, dst.width, dst.height)
  for (const l of stack) {
    if (!l.visible || !l.opacity) continue
    ctx.globalAlpha = l.opacity / 100
    ctx.drawImage(live && l === active ? live : s.image(l.image)!, 0, 0)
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
