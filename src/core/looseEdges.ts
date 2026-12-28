// A stroke sliced lengthwise by the lasso can still touch the body at one end.
// Keep the thick silhouette and only flag narrow runs next to ink we actually removed.
export function looseEdges(before: Uint8ClampedArray, rest: Uint8ClampedArray, w: number, h: number, radius: number) {
  const n = w * h
  const table = new Uint32Array((w + 1) * (h + 1))
  const core = new Uint8Array(n)
  function scan(inside: (p: number) => boolean) {
    for (let y = 0; y < h; y++) {
      let sum = 0
      for (let x = 0; x < w; x++) {
        if (inside(y * w + x)) sum++
        const i = y * (w + 1) + x + 1
        table[i + w + 1] = table[i] + sum
      }
    }
  }
  function count(p: number, r: number) {
    const x = p % w, y = Math.floor(p / w)
    const l = Math.max(0, x-r), t = Math.max(0, y-r) * (w+1)
    const right = Math.min(w, x+r+1), b = Math.min(h, y+r+1) * (w+1)
    return table[b+right] - table[b+l] - table[t+right] + table[t+l]
  }
  scan(p => rest[4*p+3] >= 96)
  for (let p = 0; p < n; p++) {
    if (rest[4*p+3] && count(p, radius) === (2*radius+1)**2) core[p] = 1
  }
  scan(p => !!core[p])
  const thin = new Uint8Array(n)
  for (let p = 0; p < n; p++) {
    if (rest[4*p+3] && !count(p, radius+1)) thin[p] = 1
  }
  scan(p => before[4*p+3] >= 96 && !rest[4*p+3])
  const result: number[] = []
  for (let p = 0; p < n; p++) {
    if (!thin[p] || !count(p, 2*radius+1)) continue
    const run = [p]
    thin[p] = 0
    let touches = false
    for (const i of run) {
      if (count(i, 1)) touches = true
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dx + dy*w
        if (!thin[j] || Math.abs(j%w - i%w) > 1 || !count(j, 2*radius+1)) continue
        thin[j] = 0
        run.push(j)
      }
    }
    if (touches && run.length >= 3*radius) for (const i of run) result.push(i)
  }
  return result
}

// Include every removed pixel, even faint edges. The mask is separate from extra brush strokes.
export function cutoutMask(before: Uint8ClampedArray, rest: Uint8ClampedArray, filled?: Uint8ClampedArray) {
  const pixels = new Uint8ClampedArray(before.length)
  const color = filled ? [255, 101, 51, 255] : [150, 77, 255, 255]
  let count = 0
  for (let i = 3; i < before.length; i += 4) {
    if (!before[i] || rest[i] || filled?.[i]) continue
    pixels.set(color, i - 3)
    count++
  }
  return { pixels, count }
}
