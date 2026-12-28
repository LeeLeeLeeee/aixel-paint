// First solid row in this layer's own PNG, ignoring isolated blades above the path.
export function standingRow(data: Uint8ClampedArray | Uint8Array, width: number) {
  const height = data.length / (4 * width)
  for (let y = 0; y < height; y++) {
    let count = 0
    for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 180) count++
    if (count >= width * 0.85) return y
  }
}

// A pale warm wash changes contrast without reducing opacity over other layers.
export function wash(data: Uint8ClampedArray | Uint8Array, amount: number) {
  if (!amount) return
  const a = amount / 100,
    b = 1 - a
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    data[i] = Math.round(data[i] * b + 245 * a)
    data[i + 1] = Math.round(data[i + 1] * b + 244 * a)
    data[i + 2] = Math.round(data[i + 2] * b + 214 * a)
  }
}

// The strip between the cuts must stay see-through where the layer was. Faint haze still counts as clear.
export function filledStrip(base: Uint8ClampedArray, edit: Uint8ClampedArray, w: number) {
  const clear = (data: Uint8ClampedArray) => {
    for (let i = 3; i < data.length; i += 4) {
      const x = ((i - 3) / 4) % w
      if (x >= 0.38 * w && x < 0.62 * w && data[i] <= 8) return true
    }
    return false
  }
  return clear(base) && !clear(edit)
}

// Select a continuous cut through matching paint on either side of the join.
// Compare premultiplied colours so invisible RGB never steers the cut.
export function joinStrip(base: Uint8ClampedArray, edit: Uint8ClampedArray, w: number, toEnd = false) {
  const h = base.length / (4 * w)
  function path(start: number, end: number) {
    const n = end - start
    const back = new Int8Array(n * h)
    let costs = new Float64Array(n)
    for (let y = 0; y < h; y++) {
      const next = new Float64Array(n)
      for (let x = 0; x < n; x++) {
        const k = 4 * (y * w + start + x)
        const a = base[k + 3],
          b = edit[k + 3]
        let delta = 2 * Math.abs(a - b)
        for (let i = k; i < k + 3; i++) delta += Math.abs(base[i] * a - edit[i] * b) / 255
        let best = x
        if (x > 0 && costs[x - 1] < costs[best]) best = x - 1
        if (x + 1 < n && costs[x + 1] < costs[best]) best = x + 1
        back[y * n + x] = best - x
        next[x] = delta + costs[best]
      }
      costs = next
    }
    let x = costs.indexOf(Math.min(...costs))
    const line = new Int32Array(h)
    for (let y = h - 1; y >= 0; y--) {
      line[y] = start + x
      x += back[y * n + x]
    }
    return line
  }
  const left = toEnd
    ? path(Math.round(0.44 * w), Math.round(0.56 * w))
    : path(Math.round(0.38 * w), Math.round(0.48 * w))
  const right = toEnd ? null : path(Math.round(0.52 * w), Math.round(0.62 * w))
  for (let y = 0; y < h; y++) {
    const begin = 4 * (y * w + left[y])
    base.set(edit.subarray(begin, 4 * (y * w + (right ? right[y] : w))), begin)
  }
}
