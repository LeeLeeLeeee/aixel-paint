// The cleared alpha doubles as the visited flag. Transparent gaps isolate interior details.
export function clearBackground(data: Uint8ClampedArray, width: number, start: number, tolerance: number) {
  const queue = new Int32Array(data.length / 4)
  const [r, g, b, a] = data.subarray(start * 4, start * 4 + 4)
  if (!a) return 0
  function accept(index: number) {
    const i = index * 4
    if (
      !data[i + 3] ||
      Math.max(
        Math.abs(r - data[i]),
        Math.abs(g - data[i + 1]),
        Math.abs(b - data[i + 2]),
        Math.abs(a - data[i + 3])
      ) > tolerance
    )
      return false
    data[i + 3] = 0
    return true
  }
  accept(start)
  queue[0] = start
  const end = flood(queue, width, 1, accept)
  if (a === 255) removeMatte(data, width, queue, end, [r, g, b])
  return end
}

// Canvas RGBA uses one 32-bit word per pixel. Compare whole words without assuming a channel order.
export function selectedChanges(
  base: Uint32Array,
  current: Uint32Array,
  proposal: Uint32Array,
  mask: Uint8ClampedArray,
  preferAI: boolean
) {
  const pixels = current.slice()
  let conflicts = 0,
    changed = 0
  for (let i = 0; i < pixels.length; i++) {
    if (mask[i * 4 + 3] < 128 || proposal[i] === base[i] || proposal[i] === current[i]) continue
    if (current[i] !== base[i]) {
      conflicts++
      if (!preferAI) continue
    }
    pixels[i] = proposal[i]
    changed++
  }
  return { pixels, conflicts, changed }
}

// Visit four-connected pixels only. The callback marks accepted pixels before enqueueing them.
export function flood(queue: Int32Array, width: number, end: number, accept: (p: number) => boolean) {
  function visit(p: number) {
    if (accept(p)) queue[end++] = p
  }
  for (let j = 0; j < end; j++) {
    const p = queue[j]
    if (p % width) visit(p - 1)
    if (p % width < width - 1) visit(p + 1)
    if (p >= width) visit(p - width)
    if (p + width < queue.length) visit(p + width)
  }
  return end
}

// Never cross a fully clear gap or enter a bright edge. Keep a two-pixel fringe around highlights.
export function clearDraftHaze(data: Uint8ClampedArray, width: number) {
  const count = data.length / 4
  const queue = new Int32Array(count)
  const seen = new Uint8Array(count)
  function accept(p: number) {
    const alpha = data[p * 4 + 3]
    if (seen[p] || !alpha || alpha > 8) return false
    seen[p] = 1
    return true
  }
  let end = 0
  for (let p = 0; p < count; p++) {
    if (p >= width && p < count - width && p % width && p % width !== width - 1) continue
    if (accept(p)) queue[end++] = p
  }
  end = flood(queue, width, end, accept)
  let cleared = 0
  for (let j = 0; j < end; j++) {
    const p = queue[j],
      x = p % width
    let edge = false
    for (let y = -2; y <= 2 && !edge; y++) {
      for (let dx = Math.max(-x, -2); dx <= Math.min(width - 1 - x, 2); dx++) {
        if (data[(p + y * width + dx) * 4 + 3] > 8) {
          edge = true
          break
        }
      }
    }
    if (edge) continue
    data.fill(0, p * 4, p * 4 + 4)
    cleared++
  }
  return cleared
}

export function clearEditHaze(base: Uint8ClampedArray, proposal: Uint8ClampedArray) {
  for (let i = 3; i < base.length; i += 4) {
    if (!base[i] && proposal[i] && proposal[i] <= 8) proposal.fill(0, i - 3, i + 1)
  }
}

// Ignore slight shifts in tone and invisible RGB. Both sides of the cut must change visibly.
export function clippedChanges(
  base: Uint8ClampedArray,
  proposal: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number
) {
  const count = base.length / 4
  const changed = new Uint8Array(count)
  for (let p = 0; p < count; p++) {
    const i = p * 4,
      a = base[i + 3],
      b = proposal[i + 3]
    let delta = Math.abs(a - b) * 255
    for (let j = i; j < i + 3; j++) delta = Math.max(delta, Math.abs(base[j] * a - proposal[j] * b))
    if (delta >= 96 * 255) changed[p] = 1
  }
  const inside = (p: number) => mask[p * 4 + 3] >= 128
  const queue = new Int32Array(count)
  const marks: { x: number; y: number }[] = []
  let expanded: Uint8ClampedArray | undefined,
    added = 0
  for (let p = 0; p < count; p++) {
    if (!changed[p] || inside(p)) continue
    let first = -1,
      last = -1
    changed[p] = 0
    queue[0] = p
    const end = flood(queue, width, 1, (q) => {
      if (!changed[q]) return false
      if (inside(q)) {
        if (first < 0) first = q
        if (q !== first) last = q
        return false
      }
      changed[q] = 0
      return true
    })
    if (last < 0 || end < 3) continue
    marks.push({ x: first % width, y: Math.floor(first / width) })
    expanded ??= mask.slice()
    added += end
    for (let j = 0; j < end; j++) expanded[queue[j] * 4 + 3] = 255
  }
  if (expanded) return { mask: expanded, marks, added }
}

// Recover only the first opaque pixel. Along a curve the next pixel in the
// flood direction may itself contain white, so sample all touching ink.
function removeMatte(data: Uint8ClampedArray, width: number, queue: Int32Array, end: number, bg: number[]) {
  function edge(p: number) {
    const i = p * 4
    if (data[i + 3] !== 255) return
    let best = 0.98,
      ink = -1
    const x = p % width
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = Math.max(-1, -x); dx <= Math.min(1, width - x - 1); dx++) {
        const k = i + 4 * (dy * width + dx)
        if (k === i || data[k + 3] !== 255) continue
        let dot = 0,
          length = 0
        for (let c = 0; c < 3; c++) {
          const d = data[k + c] - bg[c]
          dot += (data[i + c] - bg[c]) * d
          length += d * d
        }
        if (length < 80 * 80) continue
        const coverage = dot / length
        if (coverage <= 0 || coverage >= best) continue
        if (bg.some((v, c) => Math.abs(data[i + c] - v - (data[k + c] - v) * coverage) > 10)) continue
        best = coverage
        ink = k
      }
    }
    if (ink < 0) return
    data.set(data.subarray(ink, ink + 3), i)
    data[i + 3] = 255 * best
  }
  for (let j = 0; j < end; j++) {
    const p = queue[j]
    if (p % width) edge(p - 1)
    if (p % width < width - 1) edge(p + 1)
    edge(p - width)
    edge(p + width)
  }
}
