import { canvas, decode, type Session } from './session'
import { clearNeighbours, landmarks, timings } from '../core/jump'
import { clearDraftHaze } from '../core/pixels'

export async function useSheet(s: Session, bytes: Uint8Array) {
  const source = await decode(bytes)
  const sw = source.width / 3,
    sh = source.height / 2
  if (Math.abs(sw / sh - 1) > 0.04) throw Error('가로 세 칸, 세로 두 칸인 점프 그림이 필요합니다.')
  const ctx = source.getContext('2d')!
  const all = ctx.getImageData(0, 0, source.width, source.height)
  clearDraftHaze(all.data, source.width)
  clearNeighbours(all.data, source.width, 3)
  ctx.putImageData(all, 0, 0)
  const { width: w, height: h, outputWidth, outputHeight } = s.doc
  const span = Math.min(w, h)
  const frames = timings.map((_, i) => {
    const c = canvas(w, h)
    const pen = c.getContext('2d')!
    pen.imageSmoothingQuality = 'high'
    // Cut first, then scale. Smoothing would mix in the edge of the next cell.
    const tile = canvas(Math.floor(sw), Math.floor(sh))
    tile.getContext('2d')!.drawImage(source, -Math.round((i % 3) * sw), -Math.round(Math.floor(i / 3) * sh))
    pen.drawImage(tile, (w - span) / 2, (h - span) / 2, span, span)
    return c
  })
  const anchor = (c: HTMLCanvasElement) => {
    const mark = landmarks(c.getContext('2d')!.getImageData(0, 0, w, h).data, w, h, outputWidth, outputHeight)
    if (!mark) throw Error('빈 그림이 있습니다. 기준 그림과 다섯 컷을 확인해 주세요.')
    return mark.foot
  }
  const jump = s.doc.jump
  s.setJump(
    {
      id: jump?.id ?? crypto.randomUUID(),
      ground: anchor(s.base),
      airMs: jump?.airMs ?? 780,
      scale: jump?.scale ?? 100,
      frames: frames.map((c, i) => ({
        // The same five poses. Sounds the game put on a cut follow its id.
        id: jump?.frames[i].id ?? crypto.randomUUID(),
        image: crypto.randomUUID(),
        foot: anchor(c),
        ms: jump?.frames[i].ms ?? timings[i]
      }))
    },
    frames
  )
}
