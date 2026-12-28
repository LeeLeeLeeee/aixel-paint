import { dimensions, labels, pieces, sliced, type Piece, type Slice, type Batch } from '../shared/ui'
import { area } from './resize'

type Pixels = {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

// Pieces can drift past a grid line, so follow each opaque shape and place it by its centre.
function shapes({ data, width: w, height: h }: Pixels, list: readonly Piece[]) {
  if ([0, w - 1, (h - 1) * w, h * w - 1].every((i) => data[i * 4 + 3] >= 251))
    throw Error('바탕이 투명하지 않습니다. 다시 부탁해 주세요.')
  const columns = list.length === 1 ? 1 : 3,
    rows = list.length / columns
  const used = new Uint8Array(w * h),
    q = new Int32Array(w * h)
  const cells: { l: number; t: number; r: number; b: number; size: number }[][] = list.map(() => [])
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
    const column = Math.floor(((l + r + 1) / 2 / w) * columns),
      row = Math.floor(((t + b + 1) / 2 / h) * rows)
    cells[row * columns + column].push({ l, t, r, b, size: end })
  }
  const least = ((w * h) / list.length) * (list.length === 1 ? 0.0004 : 0.004)
  const boxes = cells.map((cell, i) => {
    const most = cell.reduce((n, s) => Math.max(n, s.size), 0)
    if (most <= least)
      throw Error(`${labels[list[i]]} 그림이 빠졌거나 옆 그림과 붙었습니다. 다시 부탁해 주세요.`)
    // A star floating beside its window belongs to it. Specks do not.
    const own = cell.filter((s) => s.size * 100 >= most)
    return {
      l: Math.min(...own.map((s) => s.l)),
      t: Math.min(...own.map((s) => s.t)),
      r: Math.max(...own.map((s) => s.r)),
      b: Math.max(...own.map((s) => s.b))
    }
  })
  boxes.forEach((a, i) => {
    if (boxes.some((b, j) => j > i && a.l <= b.r && b.l <= a.r && a.t <= b.b && b.t <= a.b))
      throw Error('그림끼리 겹쳐 자를 수 없습니다. 다시 부탁해 주세요.')
  })
  // Keep the soft outer pixels of the contour.
  const soft = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 8
  const across = (y: number, l: number, r: number) => {
    for (let x = l; x <= r; x++) if (soft(x, y)) return true
    return false
  }
  const down = (x: number, t: number, b: number) => {
    for (let y = t; y <= b; y++) if (soft(x, y)) return true
    return false
  }
  for (const box of boxes)
    for (let n = 0; n < 2; n++) {
      const { l, t, r, b } = box
      if (l && down(l - 1, t, b)) box.l--
      if (r + 1 < w && down(r + 1, t, b)) box.r++
      if (t && across(t - 1, l, r)) box.t--
      if (b + 1 < h && across(b + 1, l, r)) box.b++
    }
  return boxes
}

// The game draws these at their own size, so keep their proportions.
function contain(data: Uint8ClampedArray, w: number, h: number, width: number, height: number) {
  const scale = Math.min(width / w, height / h)
  const fw = Math.max(1, Math.round(w * scale)),
    fh = Math.max(1, Math.round(h * scale))
  const small = area(data, w, h, fw, fh),
    out = new Uint8ClampedArray(width * height * 4)
  const x = Math.floor((width - fw) / 2),
    y = Math.floor((height - fh) / 2)
  for (let j = 0; j < fh; j++)
    out.set(small.subarray(j * fw * 4, (j + 1) * fw * 4), ((j + y) * width + x) * 4)
  return out
}

export function splitUi(source: Pixels, key: Batch) {
  const list = pieces(key)
  return shapes(source, list).map(({ l, t, r, b }, i) => {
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
    const whole = name === 'pointer' || name.startsWith('heart')
    const resized = (whole ? contain : area)(data, w, h, width, height)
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
      span = vertical ? w : h
    const at = (u: number, v: number) => 4 * (vertical ? u * w + v : v * w + u)
    function strip(mid: number) {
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
        const room = reverse ? n - mid - 1 : mid - 1
        const max = key === 'bubble' ? Math.min(room, 64) : room
        for (let k = max - 1; k >= 0; k--) {
          if (different(reverse ? n - k - 1 : k)) return Math.min(max, Math.ceil((k + 2) / 4) * 4)
        }
        return Math.min(max, 4)
      }
      return [side(false), side(true)]
    }
    const middle = strip(n / 2)
    const size = ([a, b]: number[]) => n - a - b
    if (key === 'bubble' || size(middle) >= n / 8) return middle
    // An ornament reaches past the centre. Look for the widest plain strip beside it.
    return [3 / 8, 5 / 8, 1 / 4, 3 / 4]
      .map((f) => strip(Math.floor(n * f)))
      .reduce((best, next) => (size(next) > size(best) ? next : best), middle)
  }
  const [l, r] = axis(false),
    [t, b] = axis(true)
  return [l, t, r, b]
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))

// The usual colour of the middle columns of a row. Dots in the paper stay out of it.
function rowColor({ data, width }: Omit<Pixels, 'height'>, y: number, reach: number) {
  return [0, 1, 2, 3].map((c) =>
    middle(Array.from({ length: reach * 2 + 1 }, (_, i) => data[4 * (y * width + width / 2 - reach + i) + c]))
  )
}
function paperAt(data: Pixels['data'], bottom: number) {
  const [width, h] = dimensions.bubble
  const rows = Array.from({ length: 12 }, (_, i) => rowColor({ data, width }, h - bottom - 2 - i, 12))
  return [0, 1, 2, 3].map((c) => middle(rows.map((row) => row[c])))
}

// Slice guides protect corner art. The tail covers only the outline at the join.
// Follow the paper from the inside out: its own shade is not known at a fixed depth when the outline is thick.
export function tailOverlap(data: Pixels['data']) {
  const [width, h] = dimensions.bubble
  let paper = paperAt(data, 52)
  // Stripes and checks change the paper from row to row.
  const pattern = Array.from({ length: 24 }, (_, i) => rowColor({ data, width }, h - 54 - i, 12))
  const outline = []
  for (let d = 64; d > 0; d--) {
    const row = rowColor({ data, width }, h - d, 12)
    const plain = apart(row, paper) <= 15
    outline[d] = !plain && pattern.every((color) => apart(row, color) > 15)
    if (plain) paper = paper.map((v, c) => v + (row[c] - v) / 3)
  }
  // A double outline has a little paper between its lines.
  let last = 0
  for (let d = 1; d <= 64 && d - last <= 16; d++) if (outline[d]) last = d
  return Math.min(64, last + 1)
}

// Most of a tail is paper, also when it leans, starts low or has a closed top.
function tailPaper(tail: Uint8ClampedArray) {
  const solid: number[] = []
  for (let i = 0; i < tail.length; i += 4) if (tail[i + 3] > 200) solid.push(i)
  return [0, 1, 2].map((c) => middle(solid.map((i) => tail[i + c])) ?? 0)
}

// Explicit edit. Sample the paper at the join, keep the ink and its antialiasing.
export function matchTail(body: Uint8ClampedArray, tail: Uint8ClampedArray, bottom: number) {
  const [tw, th] = dimensions['bubble-tail'],
    paper = paperAt(body, bottom)
  const out = new Uint8ClampedArray(tail.length)
  const top = tail.findIndex((v, i) => i % 4 === 3 && v > 128)
  if (top < 0) return out
  let first = Math.floor(top / (tw * 4))
  const old = tailPaper(tail)
  // Start where the middle is solid paper. Rows above it are a soft or hollow edge, or a line that closes the top.
  for (let y = first; y < (first + th) / 2; y++) {
    const [r, g, b, a] = rowColor({ data: tail, width: tw }, y, 6)
    if (a <= 200 || apart([r, g, b], old) > 60) continue
    first = y
    break
  }
  const tinted = tail.slice(first * tw * 4)
  for (let i = 0; i < tinted.length; i += 4) {
    const d = apart([...tinted.subarray(i, i + 3)], old)
    let amount = Math.max(0, Math.min(1, (180 - d) / 140))
    // Opaque paper hides the outline underneath. Keep the antialiasing on the ink and on the outside.
    const inside = i + 4 * tw * 2
    if (i < 4 * tw * bottom && tinted[i + 3] && amount > 0.4 && [-8, 0, 8].every((side) => tinted[inside + side + 3] > 200)) {
      tinted[i + 3] = 255
      amount = 1
    }
    for (let c = 0; c < 3; c++) tinted[i + c] += amount * (paper[c] - tinted[i + c])
  }
  return area(tinted, tw, th - first, tw, th)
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

// Lay the tail over the body as the game does. In the middle, away from the ink on its sides,
// every row at the join must look like the paper of one or the other.
export function tailShowsThrough(body: Uint8ClampedArray, tail: Uint8ClampedArray, bottom: number) {
  const [w, h] = dimensions.bubble,
    [tw] = dimensions['bubble-tail']
  const papers = [paperAt(body, bottom), [...tailPaper(tail), 255]]
  const reach = 2,
    width = reach * 2 + 2
  for (let y = 0; y < bottom + 8; y++) {
    const row = new Uint8ClampedArray(width * 4)
    for (let x = 0; x < width; x++) {
      const t = 4 * (y * tw + tw / 2 - reach + x),
        under = 4 * ((h - bottom + y) * w + w / 2 - reach + x)
      const a = tail[t + 3] / 255,
        rest = y < bottom ? (body[under + 3] / 255) * (1 - a) : 0
      if (a + rest === 0) continue
      for (let c = 0; c < 3; c++) row[x * 4 + c] = (tail[t + c] * a + (rest && body[under + c] * rest)) / (a + rest)
      row[x * 4 + 3] = 255 * (a + rest)
    }
    const seen = rowColor({ data: row, width }, 0, reach)
    if (papers.every((paper) => apart(seen, paper) > 15)) return true
  }
  return false
}

// How the strip between the guides varies along one axis, for the inside and the border.
// Five block averages follow a slow gradient, even one that returns to its first colour,
// and cancel out grain and dots. What is left of the pixel steps is the pattern.
function strip(key: Piece, data: Uint8ClampedArray, slice: Slice, axis: number) {
  const [w, h] = dimensions[key]
  const span = axis ? w : h,
    start = slice[axis],
    size = (axis ? h : w) - start - slice[axis + 2]
  const blocks = Math.min(5, size)
  const drift = [0, 0],
    pattern = [0, 0],
    count = [0, 0]
  for (let v = 0; v < span; v++) {
    const band = v < slice[1 - axis] || v >= span - slice[3 - axis] ? 1 : 0
    let slow = 0,
      fast = 0
    for (let c = 0; c < 4; c++) {
      const sums = Array<number>(blocks).fill(0),
        counts = Array<number>(blocks).fill(0)
      let low = 255,
        high = 0,
        steps = 0,
        last = 0
      for (let u = 0; u < size; u++) {
        const i = 4 * (axis ? (start + u) * w + v : v * w + start + u)
        const value = c === 3 ? data[i + 3] : (data[i + c] * data[i + 3]) / 255
        const block = Math.floor((u * blocks) / size)
        sums[block] += value
        counts[block]++
        if (u) steps += Math.abs(value - last)
        low = Math.min(low, value)
        high = Math.max(high, value)
        last = value
      }
      const means = sums.map((n, j) => n / counts[j])
      slow = Math.max(slow, Math.max(...means) - Math.min(...means))
      fast = Math.max(fast, (steps - high + low) / size)
    }
    drift[band] += slow
    pattern[band] += fast
    count[band]++
  }
  const mean = (n: number, i: number) => n / (count[i] || 1)
  return { drift: drift.map(mean), pattern: Math.max(...pattern.map(mean)) }
}

export function fillChoice(key: Piece, data: Uint8ClampedArray, slice: Slice) {
  const axes = [0, 1].map((axis) => strip(key, data, slice, axis).drift)
  if (axes.some(([inside]) => inside >= 6)) return { stretch: true, reason: '안쪽 색이 변해 늘였습니다' }
  if (uneven(key, data, slice).some((x) => x >= 0))
    return { stretch: true, reason: '옆선에 턱이 생겨 늘였습니다' }
  if (axes.some(([, border]) => border >= 10)) return { stretch: true, reason: '테두리 색이 변해 늘였습니다' }
  return { stretch: false, reason: '이음이 고르게 맞아 되풀이합니다' }
}

// Neither mode can keep a pattern when the guides leave only a few pixels of it.
export function tooNarrow(key: Piece, [l, t, r, b]: Slice) {
  const [w, h] = dimensions[key]
  return (w - l - r) * 24 < w || (h - t - b) * 24 < h
}

// Flat paper and slow gradients can grow freely. Only a pattern looks enlarged.
export function patternScale(key: Piece, data: Uint8ClampedArray, slice: Slice, w: number, h: number) {
  return [w, h].reduce((most, target, axis) => {
    const ends = slice[axis] + slice[axis + 2]
    const scale = (target - ends) / (dimensions[key][axis] - ends)
    return scale > most && strip(key, data, slice, axis).pattern >= 1 ? scale : most
  }, 1)
}
