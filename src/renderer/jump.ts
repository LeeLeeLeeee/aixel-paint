import { canvas, decode, type Session } from './session'
import { clearNeighbours, fitSwings, landmarks, timings, walkMark, walkSteps } from '../core/jump'
import { clearDraftHaze } from '../core/pixels'

export async function useSheet(s: Session, bytes: Uint8Array) {
  const source = await decode(bytes)
  const kind = s.active,
    walk = kind === 'walk',
    cols = walk ? 4 : 3
  const sw = source.width / cols,
    sh = source.height / 2
  if (Math.abs(sw / sh - 1) > 0.04)
    throw Error(
      walk
        ? '가로 네 칸, 세로 두 칸인 걷기 그림이 필요합니다.'
        : '가로 세 칸, 세로 두 칸인 동작 그림이 필요합니다.'
    )
  const ctx = source.getContext('2d')!
  const all = ctx.getImageData(0, 0, source.width, source.height)
  clearDraftHaze(all.data, source.width)
  if (kind === 'attack') fitSwings(all.data, source.width)
  clearNeighbours(all.data, source.width, cols)
  ctx.putImageData(all, 0, 0)
  const { width: w, height: h, outputWidth, outputHeight } = s.doc
  const span = Math.min(w, h)
  const frames = Array.from({ length: walk ? 8 : kind === 'jump' ? 5 : 6 }, (_, i) => {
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
  const anchor = (c: HTMLCanvasElement) => {
    const mark = landmarks(c.getContext('2d')!.getImageData(0, 0, w, h).data, w, h, outputWidth, outputHeight)
    if (!mark) throw Error('빈 그림이 있습니다. 기준 그림과 각 컷을 확인해 주세요.')
    return mark.foot
  }
  const old = s.motion,
    ground = s.doc.ground ?? anchor(s.base)
  if (walk) {
    const steps = walkSteps(
      frames.map((c) =>
        walkMark(c.getContext('2d')!.getImageData(0, 0, w, h).data, w, h, outputWidth, outputHeight)
      ),
      outputWidth
    )
    s.setSheet(
      {
        kind: 'walk',
        id: old?.id ?? crypto.randomUUID(),
        scale: old?.scale ?? 100,
        frames: steps.map((step, i) => ({
          ...step,
          id: old?.frames[i].id ?? crypto.randomUUID(),
          image: crypto.randomUUID(),
          ms: 125
        }))
      },
      frames,
      ground
    )
    return
  }
  const times = {
    jump: timings,
    attack: [60, 140, 30, 100, 60, 70],
    hit: [30, 40, 50, 40, 40, 40],
    defeat: [70, 80, 90, 90, 110, 160]
  }
  const common = {
    id: old?.id ?? crypto.randomUUID(),
    scale: old?.scale ?? 100,
    frames: frames.map((c, i) => ({
      id: old?.frames[i].id ?? crypto.randomUUID(),
      image: crypto.randomUUID(),
      foot: anchor(c),
      ms: old?.frames[i].ms ?? times[kind][i]
    }))
  }
  if (kind === 'jump')
    return s.setSheet({ ...common, kind, airMs: old?.kind === 'jump' ? old.airMs : 780 }, frames, ground)
  if (kind === 'attack')
    return s.setSheet({ ...common, kind, strike: old?.kind === 'attack' ? old.strike : 3 }, frames, ground)
  s.setSheet({ ...common, kind }, frames, ground)
}
