import type { Crop } from '../shared/model'

export type Box = Crop & { w: number; h: number }

export function grid(count: number) {
  const cols = count <= 2 ? count : Math.ceil(count / 2)
  const rows = count <= 2 ? 1 : 2
  // The AI draws about 1.57 million pixels, so eight 512 px cells always come back smaller.
  if (count > 6) return { cols, rows, w: 440, h: 440 }
  return { cols, rows, w: count === 1 ? 1024 : count === 2 ? 768 : 512, h: 1024 / rows }
}

// One native-resolution window per marked frame, including context on all four sides.
export function windows(frames: { width: number; height: number }[], boxes: Box[]): Crop[] {
  const indices = [...new Set(boxes.map((b) => b.i))].sort((a, b) => a - b)
  const { w, h } = grid(indices.length)
  const start = (low: number, high: number, tile: number, limit: number) =>
    Math.max(0, Math.min(limit - tile, Math.floor((low + high - tile) / 2)))
  return indices.map((i) => {
    const marks = boxes.filter((b) => b.i === i)
    const left = Math.min(...marks.map((b) => b.x)),
      right = Math.max(...marks.map((b) => b.x + b.w))
    const top = Math.min(...marks.map((b) => b.y)),
      bottom = Math.max(...marks.map((b) => b.y + b.h))
    if (right - left > w || bottom - top > h)
      throw Error(
        `${i + 1}번째 컷에서 고른 곳이 ${w}×${h} px보다 큽니다. 선택을 좁히거나 ‘컷 고치기’에서 한 컷씩 고쳐 주세요.`
      )
    return { i, x: start(left, right, w, frames[i].width), y: start(top, bottom, h, frames[i].height) }
  })
}
