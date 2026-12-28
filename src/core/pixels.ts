// The cleared alpha doubles as the visited flag. Transparent gaps isolate interior details.
export function clearBackground(data: Uint8ClampedArray, width: number, start: number, tolerance: number) {
  const queue = new Int32Array(data.length / 4)
  const [r, g, b, a] = data.subarray(start * 4, start * 4 + 4)
  if (!a) return 0
  let end = 0
  function add(index: number) {
    const i = index * 4
    if (
      !data[i + 3] ||
      Math.max(Math.abs(r - data[i]), Math.abs(g - data[i + 1]), Math.abs(b - data[i + 2])) > tolerance
    )
      return
    data[i + 3] = 0
    queue[end++] = index
  }
  add(start)
  for (let j = 0; j < end; j++) {
    const i = queue[j]
    if (i % width) add(i - 1)
    if (i % width < width - 1) add(i + 1)
    if (i >= width) add(i - width)
    if (i + width < queue.length) add(i + width)
  }
  return end
}
