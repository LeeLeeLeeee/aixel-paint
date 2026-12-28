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

// Keep a two-pixel fringe around highlights. Resampled sheets also have isolated specks
// across fully clear gaps. For original drafts those gaps still protect interior details.
export function clearDraftHaze(data: Uint8ClampedArray, width: number, crossTransparent = false, limit = 8) {
  const count = data.length / 4
  const queue = new Int32Array(count)
  const seen = new Uint8Array(count)
  function accept(p: number) {
    const alpha = data[p * 4 + 3]
    if (seen[p] || (!alpha && !crossTransparent) || alpha > limit) return false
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
    if (!data[p * 4 + 3]) continue
    let edge = false
    for (let y = -2; y <= 2 && !edge; y++) {
      for (let dx = Math.max(-x, -2); dx <= Math.min(width - 1 - x, 2); dx++) {
        if (data[(p + y * width + dx) * 4 + 3] > limit) {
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

// Some sheets have a pale matte across every cell, even at the outer edge.
// Seed the matte from the edge. Inside gaps require a nearby matching sample.
// 'cleared' may have taken translucent cloth or light too, since mist looks the same. 'left' means
// only part of the border is misty, so nothing but faint dots was removed.
export function clearSheetHaze(data: Uint8ClampedArray, width: number, spots: number[] = []): 'cleared' | 'left' | undefined {
  const count = data.length / 4
  const queue = new Int32Array(count)
  const seen = new Uint8Array(count)
  function accept(p: number) {
    const i = p * 4
    const a = data[i + 3]
    if (seen[p] || !a || a >= 230) return false
    const hi = Math.max(data[i], data[i + 1], data[i + 2])
    const lo = Math.min(data[i], data[i + 1], data[i + 2])
    if (a > 8 && hi - lo > 145) return false
    if (a > 120 && (hi - lo > 115 || lo < 100)) return false
    seen[p] = 1
    return true
  }
  let end = 0
  let edges = 0
  for (let p = 0; p < count; p++) {
    if (p >= width && p < count - width && p % width && p % width !== width - 1) continue
    if (!accept(p)) continue
    queue[end++] = p
    if (data[p * 4 + 3] > 8) edges++
  }
  if (edges < width + count / width) {
    clearDraftHaze(data, width)
    return edges > (width + count / width) * 0.1 ? 'left' : undefined
  }
  end = flood(queue, width, end, accept)
  // Compare enclosed holes to the exterior, never to a previously found hole.
  const hole = new Int32Array(count)
  function nearby(p: number) {
    const x = p % width
    for (let dy = -32; dy <= 32; dy += 4) {
      for (let dx = -32; dx <= 32; dx += 4) {
        if (x + dx < 0 || x + dx >= width) continue
        const q = p + dy * width + dx
        if (seen[q] !== 1) continue
        let diff = 0
        for (let c = 0; c < 4; c++) diff = Math.max(diff, Math.abs(data[p*4+c] - data[q*4+c]))
        if (diff <= 18) return true
      }
    }
    return false
  }
  // Nearly opaque cream patches can be fur or glass. Flag compact gaps without erasing them.
  function check(p: number) {
    if (seen[p]) return false
    const i = p*4
    const a = data[i+3]
    if (a < 230 || a > 245 || data[i+2] < 135 || data[i] - data[i+2] > 55 ||
        data[i] < data[i+1] || data[i+1] < data[i+2]) return false
    seen[p] = 2
    return true
  }
  for (let p = 0; p < count; p++) {
    if (seen[p]) continue
    const uncertain = check(p)
    if (!uncertain && !accept(p)) continue
    hole[0] = p
    const n = flood(hole, width, 1, uncertain ? check : accept)
    let sum = 0
    for (let k = 0; k < n; k++) {
      seen[hole[k]] = 2
      sum += hole[k] % width
    }
    if (n < 4) continue
    let matches = 0
    const step = Math.max(1, Math.floor(n/16))
    for (let k = 0; k < n; k += step) if (nearby(hole[k])) matches++
    if (!uncertain && matches >= Math.ceil(n/step)*0.75) {
      queue.set(hole.subarray(0,n), end)
      end += n
      continue
    }
    if (n >= 25 && n < 1000 && matches) spots.push(Math.floor(hole[Math.floor(n/2)]/width)*width + Math.round(sum/n))
  }
  // A pale checkerboard can be baked into the antialiasing, even above
  // the flood threshold. Sample across the edge, from solid ink to exterior
  // matte. Only unmix a translucent pixel that lies between those two colors.
  const fringe = new Map<number, [number, number]>()
  const steps = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1]
  // Nearly opaque matte can extend several pixels past the mixed edge.
  function exterior(p: number, step: number) {
    for (let distance = 2; distance <= 5; distance++) {
      const q = p + distance * step
      const b = q * 4
      if (Math.abs(q % width - p % width) > distance || !data[b + 3] || data[b + 3] > 245 ||
          Math.min(data[b], data[b + 1], data[b + 2]) < 200) break
      if (seen[q] === 1) return q
    }
  }
  for (let p = 0; p < count; p++) {
    const k = p * 4
    if (data[k + 3] < 215 || Math.max(data[k], data[k + 1], data[k + 2]) > 125) continue
    for (const step of steps) {
      const i = (p + step) * 4
      if (!data[i + 3] || data[i + 3] > 245 || data[i] < 125) continue
      const q = exterior(p, step)
      if (q === undefined) continue
      const b = q * 4
      const coverage = Math.max(0, (data[b + 1] - data[i + 1]) / (data[b + 1] - data[k + 1]))
      if (coverage >= 1 || Math.abs(data[i] - data[b] - coverage * (data[k] - data[b])) > 18 ||
          Math.abs(data[i + 2] - data[b + 2] - coverage * (data[k + 2] - data[b + 2])) > 18) continue
      // Another ink pixel can see the same edge as matte. Keep the larger coverage.
      if (coverage * data[i + 3] > (fringe.get(i)?.[1] ?? -1)) fringe.set(i, [k, coverage * data[i + 3]])
      for (let j = p + 2 * step; j !== q + step; j += step) if (!fringe.has(j * 4)) fringe.set(j * 4, [k, 0])
    }
  }
  // Keep antialiasing beside solid ink. Only the original opaque pixels
  // anchor this ring, so a soft fringe cannot grow into the background.
  function inkNeighbours(p: number) {
    let n = 0
    const x = p % width
    for (let row = p - width; row <= p + width; row += width) {
      if (row < 0 || row >= count) continue
      for (let dx = x ? -1 : 0; dx <= (x === width - 1 ? 0 : 1); dx++) {
        if (data[(row + dx) * 4 + 3] >= 230) n++
      }
    }
    return n
  }
  for (let j = 0; j < end; j++) {
    const i = queue[j] * 4
    const neighbours = data[i + 3] > 40 ? inkNeighbours(queue[j]) : 0
    if (neighbours) {
      data[i + 3] *= Math.min(1, neighbours / 5)
      continue
    }
    data.fill(0, i, i + 4)
  }
  for (const [i, [k, alpha]] of fringe) {
    data.set(data.subarray(k, k + 3), i)
    data[i + 3] = alpha
  }
  return 'cleared'
}

// A point fills a connected area. A sampled color matches across disjoint pieces of a cut.
export function fillRegion(
  data: Uint8ClampedArray,
  width: number,
  start: number | Uint8ClampedArray,
  tolerance: number,
  color: number[],
  opacity: number,
  paint = data
) {
  const queue = new Int32Array(data.length / 4)
  const seen = new Uint8Array(queue.length)
  const seed = typeof start === 'number' ? data.slice(start * 4, start * 4 + 4) : start
  const background = seed[3] <= tolerance
  // Detect a shadow of the same paint by comparing chroma after scaling its brightness.
  const peak = Math.max(seed[0], seed[1], seed[2])
  const shaded = tolerance && peak >= 80 && peak - Math.min(seed[0], seed[1], seed[2]) >= 40
  function shade(i: number) {
    if (!shaded) return 1
    const ratio = Math.max(data[i], data[i + 1], data[i + 2]) / peak
    if (ratio < 1 - Math.min(0.3, tolerance / 80) || ratio > 1.15) return 1
    for (let j = 0; j < 3; j++) if (Math.abs(data[i + j] - seed[j] * ratio) > Math.min(32, 1.25 * tolerance)) return 1
    return ratio
  }
  function difference(i: number) {
    return Math.max(Math.abs(data[i] - seed[0]), Math.abs(data[i + 1] - seed[1]), Math.abs(data[i + 2] - seed[2]))
  }
  let changed = false
  function accept(p: number) {
    if (seen[p]) return false
    seen[p] = 1
    const i = p * 4
    if (background && data[i + 3] > tolerance) return false
    if (!background && !data[i + 3]) return false
    if (!background && Math.abs(data[i + 3] - seed[3]) > tolerance) return false
    const tone = background ? 1 : shade(i)
    if (!background && tone === 1 && difference(i) > tolerance) return false
    seen[p] = 2
    return true
  }
  let end = 0
  if (typeof start === 'number') {
    accept(start)
    queue[0] = start
    end = flood(queue, width, 1, accept)
  } else {
    if (background) return false
    for (let p = 0; p < queue.length; p++) if (accept(p)) queue[end++] = p
  }
  // Sampling all visible layers must never flood the empty canvas around the drawing.
  if (paint !== data && (end === queue.length || (background && queue.subarray(0, end).some(p =>
    p < width || p >= queue.length - width || p % width === 0 || p % width === width - 1
  )))) return false
  function put(i: number, amount: number, tone: number) {
    // Paint behind faint matte residue so it does not punch holes in a new background.
    const old = paint[i + 3] / 255
    const ink = background ? (1 - old) * amount : amount
    const under = background ? old : (1 - amount) * old
    const alpha = ink + under
    for (let j = 0; j < 4; j++) {
      const value = Math.round(j === 3 ? 255 * alpha : (color[j] * tone * ink + paint[i + j] * under) / alpha)
      if (value !== paint[i + j]) changed = true
      paint[i + j] = value
    }
  }
  for (let n = 0; n < end; n++) {
    const i = 4 * queue[n]
    put(i, opacity, background ? 1 : shade(i))
  }
  if (!changed) return false
  // Fill beneath the antialiased edge of matching pen ink, without entering the outline.
  if (background && tolerance && paint === data) {
    for (let p = 0; p < seen.length; p++) {
      if (seen[p] !== 1) continue
      const i = p * 4
      const diff = Math.max(Math.abs(data[i] - color[0]), Math.abs(data[i + 1] - color[1]), Math.abs(data[i + 2] - color[2]))
      if (diff <= tolerance) data[i + 3] += (255 - data[i + 3]) * opacity
    }
  }
  // Follow short ramps from the fill to an ink line. A mixed pixel retains the
  // line's contribution. Stop at the first contrast peak, never flood past it.
  if (!background && tolerance && seed[3] >= 230) {
    const blend = new Uint8Array(queue.length)
    function edge(p: number, step: number) {
      if (seen[p + step] !== 1) return
      let contrast = 0,
        last = p
      for (let n = 1; n <= 7; n++) {
        const q = p + n * step,
          i = q * 4
        if (Math.abs(step) === 1 && Math.floor(q / width) !== Math.floor(p / width)) break
        if (q < 0 || q >= queue.length || data[i + 3] < 230 || seen[q] === 2) break
        const diff = difference(i)
        if (diff <= contrast) break
        contrast = diff
        last = q
      }
      if (contrast < 80) return
      for (let q = p + step; q !== last; q += step) {
        const i = q * 4
        const t = difference(i) / contrast
        if (t >= 0.98) break
        let error = 0
        for (let j = 0; j < 3; j++)
          error = Math.max(error, Math.abs(data[i + j] - seed[j] - t * (data[4 * last + j] - seed[j])))
        if (error > 42) break
        blend[q] = Math.max(blend[q], Math.round(255 * (1 - t)))
      }
    }
    for (let n = 0; n < end; n++) {
      const p = queue[n]
      if (p % width) edge(p, -1)
      if (p % width !== width - 1) edge(p, 1)
      edge(p, width)
      edge(p, -width)
    }
    for (let p = 0; p < blend.length; p++) {
      if (!blend[p]) continue
      if (paint !== data) put(4 * p, opacity * blend[p] / 255, 1)
      else for (let j = 0; j < 3; j++) data[4 * p + j] += ((opacity * blend[p]) / 255) * (color[j] - seed[j])
    }
  }
  return true
}

// Keep the original pixels outside the selection, including antialiased edges
// and any earlier single-cut fill. The mask is cropped to the selection bounds.
export type FillArea = { x: number; y: number; w: number; h: number; mask: Uint8ClampedArray }
export function limitFill(pixels: Uint32Array, before: Uint32Array, width: number, area: FillArea) {
  const { x, y, w, h, mask } = area
  for (let p = 0; p < pixels.length; p++) {
    const u = (p % width) - x
    const v = Math.floor(p / width) - y
    if (u < 0 || u >= w || v < 0 || v >= h || mask[4 * (v * w + u) + 3] < 128) pixels[p] = before[p]
  }
}
