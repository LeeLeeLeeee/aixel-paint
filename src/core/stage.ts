import { joinStrip } from './landscape'
import { clearDraftHaze, flood } from './pixels'
import { area } from './resize'
import type { StageData } from '../shared/model'

type Pixels = Uint8ClampedArray
function crop(data: Pixels, w: number, x: number, y: number, width: number, height: number) {
  const result = new Uint8ClampedArray(width * height * 4)
  for (let row = 0; row < height; row++) {
    const i = ((y + row) * w + x) * 4
    result.set(data.subarray(i, i + 4 * width), row * 4 * width)
  }
  return result
}

function bounds(data: Pixels, w: number, h: number) {
  let left = w,
    top = h,
    right = -1,
    bottom = -1
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 32) continue
    const x = (i >> 2) % w,
      y = Math.floor((i >> 2) / w)
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.min(y, top)
    bottom = Math.max(y, bottom)
  }
  if (right < 0) throw Error('그림이 비어 있습니다.')
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}

function place(src: Pixels, w: number, h: number, width: number, height: number, x: number, y: number) {
  const out = new Uint8ClampedArray(width * height * 4)
  for (let row = 0; row < h; row++) {
    const start = row * w + Math.max(0, -x)
    out.set(
      src.subarray(start * 4, (row * w + Math.min(w, width - x)) * 4),
      ((row + y) * width + Math.max(x, 0)) * 4
    )
  }
  return out
}

function platform(data: Pixels, tile: number, size: number, w: number, h: number) {
  if (tile < 8 || tile > 64) throw Error('발판은 한 칸이 8~64px인 게임에서 쓸 수 있습니다.')
  const width = tile * size,
    unit = tile * 6
  const thick = Math.min(tile * 2, Math.max(Math.round(tile * 1.25), Math.round((h * unit) / w)))
  const slab = area(data, w, h, unit, thick)
  let surface = 0
  for (let y = 0; y < thick; y++) {
    let count = 0
    for (let x = 0; x < unit; x++) if (slab[(y * unit + x) * 4 + 3] > 128) count++
    if (count >= unit * 0.7) {
      surface = y
      break
    }
  }
  const height = Math.max(thick, surface + tile)
  // The same six-cell strip is anchored to either end. Only the centre overlaps.
  const frame = place(slab, unit, thick, width, height, 0, 0)
  if (width !== unit) joinStrip(frame, place(slab, unit, thick, width, height, width - unit, 0), width, true)
  return { width, height, frames: [frame], ms: 0, surface }
}

// Only fade faint mist connected to the outside of this cut. Keep enclosed glows intact.
function effectFrame(pic: Pixels, w: number, h: number, size: number, index: number, dust: boolean) {
  const limit = dust ? 96 : 64
  const queue = new Int32Array(w * h)
  const seen = new Uint8Array(w * h)
  function visit(p: number) {
    if (seen[p] || pic[p * 4 + 3] > limit) return false
    seen[p] = 1
    return true
  }
  let end = 0
  for (let p = 0; p < seen.length; p++) {
    if (p >= w && p < seen.length - w && p % w && p % w !== w - 1) continue
    if (!visit(p)) throw Error(`${index + 1}번째 컷의 그림이 잘렸습니다. 컷 사이를 더 띄워 다시 그려 주세요.`)
    queue[end++] = p
  }
  end = flood(queue, w, end, visit)
  for (let i = 0; i < end; i++) {
    const p = queue[i],
      x = p % w,
      y = Math.floor(p / w)
    const edge = Math.min(x / w, (w - x - 1) / w, y / h, (h - y - 1) / h)
    const a = p * 4 + 3
    const t = Math.min(1, Math.max(0, (edge - 1 / size) * 6))
    const fade = t * t * (3 - 2 * t)
    const strength = pic[a] / limit
    pic[a] *= dust ? fade * strength ** 3 : fade + (1 - fade) * strength ** 4
  }
  const frame = area(pic, w, h, size, size)
  for (let i = 0; i < size; i++) {
    for (const p of [i, size * (size - 1) + i, i * size, (i + 1) * size - 1]) frame.fill(0, p * 4, p * 4 + 4)
  }
  return frame
}

// Keep one ground line for all six cuts so dissipating puffs can rise.
function dustGround(frames: Pixels[], size: number) {
  for (let y = size - 1; y >= 0; y--) {
    for (const frame of frames) {
      let solid = 0
      for (let x = 0; x < size; x++) if (frame[(y * size + x) * 4 + 3] >= 64) solid++
      if (solid >= size * 0.03) return y + 1
    }
  }
  return Math.round(size * 0.8)
}

export function stageArt(spec: StageData, tile: number, source: Pixels, w: number, h: number) {
  const { size, kind } = spec
  const data = source.slice()
  if (kind === 'platform') {
    for (let i = 3; i < data.length; i += 4) if (data[i] <= 8) data.fill(0, i - 3, i + 1)
  } else clearDraftHaze(data, w)
  if (kind === 'spark' || kind === 'dust') {
    const cw = Math.floor(w / 3),
      ch = Math.floor(h / 2)
    if (!cw || !ch) throw Error('여섯 컷을 확인해 주세요.')
    const frames = Array.from({ length: 6 }, (_, i) =>
      effectFrame(
        crop(data, w, (i % 3) * cw, Math.floor(i / 3) * ch, cw, ch),
        cw,
        ch,
        size,
        i,
        kind === 'dust'
      )
    )
    return {
      width: size,
      height: size,
      frames,
      ms: 50,
      surface: kind === 'dust' ? dustGround(frames, size) : Math.round(size / 2)
    }
  }
  const box = bounds(data, w, h)
  const pic = crop(data, w, box.left, box.top, box.width, box.height)
  if (kind === 'platform') return platform(pic, tile, size, box.width, box.height)
  const ratio = (0.78 * size) / Math.max(box.width, box.height)
  const iw = Math.max(1, Math.round(box.width * ratio)),
    ih = Math.max(1, Math.round(box.height * ratio))
  const image = area(pic, box.width, box.height, iw, ih)
  const frames = Array.from({ length: 12 }, (_, i) =>
    place(
      image,
      iw,
      ih,
      size,
      size,
      Math.floor((size - iw) / 2),
      Math.round((size - ih) / 2 - size * 0.07 * Math.sin((i * Math.PI) / 6))
    )
  )
  return { width: size, height: size, frames, ms: 80, surface: Math.floor(size / 2) }
}
