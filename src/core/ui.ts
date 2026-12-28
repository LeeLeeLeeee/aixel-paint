import { dimensions, pieces, sliced, type Piece, type Slice, type Batch } from '../shared/ui'
import { area } from './resize'

type Pixels = {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

// Pieces can drift past a grid line. Follow each opaque shape, then sort rows.
function shapes({ data, width: w, height: h }: Pixels, count: number) {
  const used = new Uint8Array(w * h),
    q = new Int32Array(w * h)
  const boxes = []
  let end = 0
  function visit(i: number) {
    if (used[i] || data[i * 4 + 3] < 96) return
    used[i] = 1
    q[end++] = i
  }
  for (let i = 0; i < used.length; i++) {
    end = 0
    visit(i)
    if (!end) continue
    let l = w,
      t = h,
      r = 0,
      b = 0
    for (let n = 0; n < end; n++) {
      const p = q[n],
        x = p % w,
        y = Math.floor(p / w)
      l = Math.min(l, x)
      r = Math.max(r, x)
      t = Math.min(t, y)
      b = Math.max(b, y)
      if (x) visit(p - 1)
      if (x + 1 < w) visit(p + 1)
      if (y) visit(p - w)
      if (y + 1 < h) visit(p + w)
    }
    if (end > ((w * h) / count) * 0.004) boxes.push({ l, t, r, b })
  }
  const fail = () => {
    throw Error('그림 수나 배치가 맞지 않습니다. 투명한 바탕에 그림이 겹치지 않도록 다시 부탁해 주세요.')
  }
  if (boxes.length !== count) fail()
  boxes.sort((a, b) => a.t + a.b - b.t - b.b)
  if (count === 1) return boxes
  const sorted = []
  for (let i = 0; i < count; i += 3) {
    const row = boxes.slice(i, i + 3).sort((a, b) => a.l - b.l)
    if (row.some((a, j) => j && row[j - 1].r >= a.l)) fail()
    sorted.push(...row)
  }
  return sorted
}

export function splitUi(source: Pixels, key: Batch) {
  const list = pieces(key)
  return shapes(source, list.length).map(({ l, t, r, b }, i) => {
    const name = list[i],
      [width, height] = dimensions[name]
    const w = r - l + 1,
      h = b - t + 1
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      const start = ((y + t) * source.width + l) * 4
      data.set(source.data.subarray(start, start + w * 4), y * w * 4)
    }
    for (let p = 3; p < data.length; p += 4) {
      if (data[p] <= 8) data[p] = 0
      // Leave the antialiased contour alone. Only close near-opaque interior pinholes.
      if (
        data[p] < 251 ||
        p < w * 4 ||
        p >= data.length - w * 4 ||
        p % (w * 4) < 4 ||
        p % (w * 4) >= w * 4 - 4
      )
        continue
      if (Math.min(data[p - 4], data[p + 4], data[p - w * 4], data[p + w * 4]) >= 251) data[p] = 255
    }
    const resized = area(data, w, h, width, height)
    return { name, width, height, data: resized, slice: guides(name, resized) }
  })
}

// Both borders must line up throughout the repeat strip. At arbitrary lengths
// the last tile can end at *any* scanline, not just the end of a full repeat.
function borders(data: Uint8ClampedArray, w: number, h: number, vertical: boolean, u: number) {
  const span = vertical ? w : h
  const pixel = (v: number) => 4 * (vertical ? u * w + v : v * w + u)
  function depth(end: boolean) {
    for (let d = 0; d < span; d++) {
      if (data[pixel(end ? span - d - 1 : d) + 3] >= 128) return d
    }
    return span
  }
  return [depth(false), depth(true)]
}

export function uneven(key: Piece, data: Uint8ClampedArray, slice: Slice) {
  const [w, h] = dimensions[key]
  return [false, true].map((vertical, i) => {
    const start = slice[i],
      stop = (vertical ? h : w) - slice[i + 2]
    const first = borders(data, w, h, vertical, start)
    for (let u = Math.max(0, start - 1); u <= Math.min(stop, (vertical ? h : w) - 1); u++) {
      if (borders(data, w, h, vertical, u).some((d, j) => d !== first[j])) return u
    }
    return -1
  })
}

export function guides(key: Piece, data: Uint8ClampedArray): Slice {
  if (!sliced(key)) return [0, 0, 0, 0]
  const [w, h] = dimensions[key]
  function axis(vertical: boolean) {
    const n = vertical ? h : w,
      span = vertical ? w : h,
      mid = Math.floor(n / 2)
    const at = (u: number, v: number) => 4 * (vertical ? u * w + v : v * w + u)
    const first = borders(data, w, h, vertical, mid)
    function different(u: number) {
      if (borders(data, w, h, vertical, u).some((d, j) => d !== first[j])) return true
      let changed = 0
      for (let v = 0; v < span; v++) {
        const i = at(u, v),
          j = at(mid, v)
        if (!data[i + 3] && !data[j + 3]) continue
        const delta =
          Math.abs(data[i] - data[j]) +
          Math.abs(data[i + 1] - data[j + 1]) +
          Math.abs(data[i + 2] - data[j + 2]) +
          Math.abs(data[i + 3] - data[j + 3])
        if (key === 'bubble' && delta > 130) return true
        if (delta > 62) changed++
      }
      return changed > span * 0.036
    }
    function side(reverse: boolean) {
      const max = Math.min(mid - 1, key === 'bubble' ? 64 : mid - 1)
      for (let k = max - 1; k >= 0; k--) {
        if (different(reverse ? n - k - 1 : k)) return Math.min(max, Math.ceil((k + 2) / 4) * 4)
      }
      return Math.min(max, 4)
    }
    return [side(false), side(true)]
  }
  const [l, r] = axis(false),
    [t, b] = axis(true)
  return [l, t, r, b]
}

// Explicit edit. Sample the paper at the join, keep the ink and its antialiasing.
// The game overlaps the *whole* bottom slice. Start the triangle at the outline.
export function matchTail(body: Uint8ClampedArray, tail: Uint8ClampedArray, bottom: number) {
  const [w, h] = dimensions.bubble,
    [tw, th] = dimensions['bubble-tail']
  const base = 4 * ((h - bottom - 1) * w + w / 2),
    paper = body.slice(base, base + 3)
  const out = new Uint8ClampedArray(tail.length)
  const offset = Math.max(0, bottom - 6)
  const top = tail.findIndex((v, i) => i % 4 === 3 && v > 128)
  if (top < 0) return out
  const first = Math.floor(top / (tw * 4))
  const sample = 4 * ((first + Math.floor((th - first) / 3)) * tw + tw / 2)
  const tinted = tail.slice(first * tw * 4)
  for (let i = 0; i < tinted.length; i += 4) {
    const d = Math.hypot(
      tinted[i] - tail[sample],
      tinted[i + 1] - tail[sample + 1],
      tinted[i + 2] - tail[sample + 2]
    )
    const amount = Math.max(0, Math.min(1, (180 - d) / 140))
    for (let c = 0; c < 3; c++) tinted[i + c] += amount * (paper[c] - tinted[i + c])
  }
  out.set(area(tinted, tw, th - first, tw, th - offset), offset * tw * 4)
  return out
}

export function barInset(data: Uint8ClampedArray): Slice {
  const [w, h] = dimensions['bar-frame']
  const center = 4 * ((w * h) / 2 + w / 2)
  function depth(step: number, length: number) {
    for (let d = 1; d < length; d++) {
      const j = center + 4 * d * step
      if (
        Math.abs(data[j] - data[center]) +
          Math.abs(data[j + 1] - data[center + 1]) +
          Math.abs(data[j + 2] - data[center + 2]) >
        75
      )
        return length - d
    }
    return 0
  }
  return [depth(-1, w / 2), depth(-w, h / 2), depth(1, w / 2) + 1, depth(w, h / 2) + 1]
}

// W305 shows at least one logical pixel and samples the centre for a rounded cap.
export function barClip(width: number, percent: number, left: number) {
  const cut = percent <= 0 ? 0 : Math.min(width, Math.max(4, Math.round(width * (percent / 100))))
  const offset = cut > 0 && cut <= Math.max(4, left) ? Math.floor((width - cut) / 2) : 0
  return { cut, offset }
}

export function tailGap(body: Uint8ClampedArray, tail: Uint8ClampedArray, bottom: number) {
  const [w, h] = dimensions.bubble,
    [tw, th] = dimensions['bubble-tail']
  let gap = Infinity
  for (let x = 0; x < tw; x++) {
    let y = 0,
      last = h - 1
    while (y < th && tail[4 * (y * tw + x) + 3] < 128) y++
    if (y === th) continue
    while (last >= 0 && body[4 * (last * w + (w - tw) / 2 + x) + 3] < 128) last--
    if (last < 0) continue
    gap = Math.min(gap, h - bottom + y - last - 1)
  }
  return Math.max(0, gap)
}

// A seam crosses the whole image. Compare the inner colours separately so
// patterned borders don't hide a slow gradient or force flat paper to stretch.
export function fillChoice(
  key: Piece,
  data: Uint8ClampedArray,
  slice: Slice,
  seam = uneven(key, data, slice)
) {
  const [w, h] = dimensions[key]
  let center = 0,
    edge = 0
  for (const axis of [0, 1]) {
    const length = axis ? h : w,
      span = axis ? w : h
    const first = slice[axis],
      last = length - slice[axis + 2] - 1
    const sum = [0, 0],
      count = [0, 0]
    for (let v = 0; v < span; v++) {
      const i = 4 * (axis ? first * w + v : v * w + first),
        j = 4 * (axis ? last * w + v : v * w + last)
      const band = v < slice[1 - axis] || v >= span - slice[3 - axis] ? 1 : 0
      let delta = Math.abs(data[i + 3] - data[j + 3])
      for (let c = 0; c < 3; c++)
        delta = Math.max(delta, Math.abs(data[i + c] * data[i + 3] - data[j + c] * data[j + 3]) / 255)
      sum[band] += delta
      count[band]++
    }
    center = Math.max(center, sum[0] / count[0])
    edge = Math.max(edge, sum[1] / (count[1] || 1))
  }
  if (center >= 6) return { stretch: true, reason: '안쪽 색이 변해 늘였습니다' }
  if (seam.some((x) => x >= 0)) return { stretch: true, reason: '옆선에 턱이 생겨 늘였습니다' }
  if (edge >= 7) return { stretch: true, reason: '테두리 색이 변해 늘였습니다' }
  return { stretch: false, reason: '이음이 고르게 맞아 되풀이합니다' }
}

export function middleScale(key: Piece, [l, t, r, b]: Slice, w: number, h: number) {
  const [width, height] = dimensions[key]
  return Math.max((w - l - r) / (width - l - r), (h - t - b) / (height - t - b))
}
