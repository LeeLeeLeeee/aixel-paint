// Centre on the upper body, away from the swinging arms, tail and alternating boots.
export function turnMark(data: Uint8ClampedArray, width: number) {
  const height = data.length / (width * 4)
  let top = height,
    bottom = -1
  const centres: number[] = []
  for (let y = 0; y < height; y++) {
    let n = 0,
      sum = 0
    for (let x = 0; x < width; x++) {
      if (data[4 * (y * width + x) + 3] < 128) continue
      sum += x
      n++
    }
    if (n < Math.max(2, width * 0.005)) continue
    top = Math.min(top, y)
    bottom = y
    centres[y] = sum / n
  }
  if (bottom < 0) throw Error('방향 그림에 빈 칸이 있습니다.')
  const size = bottom - top + 1
  const body = centres
    .slice(top + Math.floor(size * 0.32), top + Math.ceil(size * 0.53))
    .sort((a, b) => a - b)
  return { x: Math.round(body[Math.floor(body.length / 2)] ?? centres[bottom]), y: bottom, height: size }
}

// One scale per cycle so the body still rises and falls naturally.
export function cycleHeight(marks: ReturnType<typeof turnMark>[]) {
  const sizes = marks.map((m) => m.height).sort((a, b) => a - b)
  return (sizes[Math.floor(sizes.length / 2)] + sizes[Math.floor((sizes.length - 1) / 2)]) / 2
}
