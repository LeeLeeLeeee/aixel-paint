import type { PaintLayer } from '../shared/model'
import type { Session } from './session'

export type Target = { id: string; image: string }

export function layer(image: string, name: string): PaintLayer {
  return { id: crypto.randomUUID(), name, image, opacity: 100, visible: true, locked: false, clip: false }
}

// The live stroke, the saved composite and the batch preview use the same renderer.
export function compose(s: Session, dst: HTMLCanvasElement, stack: PaintLayer[], live?: HTMLCanvasElement) {
  const ctx = dst.getContext('2d')!
  ctx.clearRect(0, 0, dst.width, dst.height)
  for (const l of stack) {
    if (!l.visible || !l.opacity) continue
    ctx.globalAlpha = l.opacity / 100
    ctx.drawImage(live && l === s.layer ? live : s.image(l.image)!, 0, 0)
  }
  ctx.globalAlpha = 1
}
