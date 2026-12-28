// Centre on the upper body, away from the swinging arms, tail and alternating boots.
export function turnMark(data: Uint8ClampedArray, width: number, frontAttack = false) {
  const height = data.length / (width * 4)
  let top = 0,
    bottom = -1,
    first = 0,
    ink = 0,
    most = 0
  const centres: number[] = []
  const widths: number[] = []
  for (let y = 0; y < height; y++) {
    let n = 0,
      sum = 0
    for (let x = 0; x < width; x++) {
      if (data[4 * (y * width + x) + 3] < 128) continue
      sum += x
      n++
    }
    if (n < Math.max(2, width * 0.005)) {
      first = y + 1
      ink = 0
      continue
    }
    centres[y] = sum / n
    widths[y] = n
    // Ears from the row below can cross into this cell. Measure the biggest figure only.
    ink += n
    if (ink <= most) continue
    most = ink
    top = first
    bottom = y
  }
  if (bottom < 0) throw Error('방향 그림에 빈 칸이 있습니다.')
  // A raised staff is not part of the body. Seen from one side only, it would shrink that view.
  const tip = top
  const wide = widths.slice(top, bottom + 1).reduce((a, b) => Math.max(a, b), 0)
  while (widths[top] < wide * 0.08) top++
  const size = bottom - top + 1
  const body = centres
    .slice(top + Math.floor(size * 0.32), top + Math.ceil(size * 0.53))
    .sort((a, b) => a - b)
  const x = Math.round(body[Math.floor(body.length / 2)] ?? centres[bottom])
  // A weapon extended towards the viewer may reach below both feet.
  if (frontAttack) {
    const span = Math.round(size * 0.16)
    for (let y = bottom; y > bottom - size * 0.2; y--) {
      let count = 0
      for (let i = Math.max(0, x - span); i <= Math.min(x + span, width - 1); i++) {
        if (data[4 * (y * width + i) + 3] >= 128) count++
      }
      if (count >= 2) return { x, y, height: size, tip }
    }
  }
  return { x, y: bottom, height: size, tip }
}

// One scale per cycle so the body still rises and falls naturally.
export function cycleHeight(marks: ReturnType<typeof turnMark>[]) {
  const sizes = marks.map((m) => m.height).sort((a, b) => a - b)
  return (sizes[Math.floor(sizes.length / 2)] + sizes[Math.floor((sizes.length - 1) / 2)]) / 2
}

export const turnHeight = (size: number) => (size * 2) / 3

// A swing can cross the nominal column boundary. Split inside the nearest clear gutter.
export function turnSeam(data: Uint8ClampedArray, width: number, y: number, h: number, column: number) {
  const center = Math.round((column * width) / 3)
  const radius = Math.floor(width / 15)
  const margin = Math.max(1, Math.round(width / 200))
  let run = 0,
    best = center,
    distance = radius
  for (let x = center - radius; x <= center + radius; x++) {
    let row = y
    while (row < y + h && data[4 * (row * width + x) + 3] < 20) row++
    run = row === y + h ? run + 1 : 0
    const offset = Math.abs(x - margin - center)
    if (run <= 2 * margin || offset >= distance) continue
    best = x - margin
    distance = offset
  }
  return best
}

// A raised prop can make even the first pose too tall. Only use a standing recovery as fallback.
export function preparationHeight(first: number, recovery?: number) {
  return recovery && first > recovery * 1.18 ? recovery : first
}

// Longest opaque span across the upper part of a standing pose. Ignore detached props.
export function headSpan(data: Uint8ClampedArray, width: number) {
  let top = 0,
    bottom = data.length / 4 - 1
  while (top <= bottom && data[top * 4 + 3] < 128) top++
  while (bottom > top && data[bottom * 4 + 3] < 128) bottom--
  if (top > bottom) return 0
  const y = Math.floor(bottom / width),
    height = y - Math.floor(top / width) + 1
  const spans: number[] = []
  for (let row = y - Math.round(height * 0.84); row <= y - Math.round(height * 0.71); row++) {
    let run = 0,
      widest = 0
    for (let col = 0; col < width; col++) {
      run = data[4 * (row * width + col) + 3] >= 128 ? run + 1 : 0
      widest = Math.max(widest, run)
    }
    spans.push(widest)
  }
  return spans.sort((a, b) => a - b)[Math.floor(spans.length / 2)]
}

// In an isometric stance both soles touch the ground, but one projects above the other.
// Find the low arcs of the silhouette. Keep the usual anchor if the boots overlap.
function solePeaks(data: Uint8ClampedArray, width: number, mark: ReturnType<typeof turnMark>) {
  const { y, height } = mark
  const radius = Math.max(2, Math.round(height * 0.018))
  const edge = Array.from({ length: width }, (_, x) => {
    for (let row = y; row >= y - Math.floor(height * 0.12); row--) {
      if (data[4 * (row * width + x) + 3] >= 128) return row
    }
    return -1
  })
  const soles = []
  for (let i = 0; i < width; i++) {
    const low = edge[i]
    if (low < 0) continue
    const start = i
    while (edge[i + 1] === low) i++
    if (edge.slice(Math.max(0, start - radius), i + radius + 1).some(v => v > low)) continue
    soles.push({ x: (start + i) / 2, y: low })
  }
  return soles.sort((a, b) => b.y - a.y)
}

export function quarterStand(data: Uint8ClampedArray, width: number, mark: ReturnType<typeof turnMark>) {
  const soles = solePeaks(data, width, mark)
  const { height } = mark
  const near = soles[0]
  const far = soles.find(p => {
    const gap = Math.abs(p.x - near.x)
    return gap >= height * 0.075 && gap <= height * 0.25
  })
  if (!far) return mark
  return { ...mark, x: Math.round((near.x + far.x) / 2), y: Math.round((near.y + far.y) / 2) }
}

// The planted boot moves back along the diamond between compression and passing.
// Share the correction across both poses so a bent knee doesn't push the head sideways.
export function quarterStep(pair: { mark: ReturnType<typeof turnMark>, width: number, data: Uint8ClampedArray }[],
                            dir: 's' | 'n' | 'e' | 'w', stride: number) {
  const dx = (dir === 's' || dir === 'e' ? 2 : -2) * stride / Math.sqrt(5)
  const dy = (dir === 's' || dir === 'w' ? 1 : -1) * stride / Math.sqrt(5)
  const [start, end] = pair.map(({ data, width, mark }) => solePeaks(data, width, mark)
    .filter(p => mark.y - p.y <= mark.height * 0.01)
    .map(p => ({ x: p.x - mark.x, y: p.y - mark.y })))
  if (!start.length || !end.length) return
  const a = start.sort((a, b) => dx * (b.x - a.x))[0]
  const b = end.sort((p, q) => Math.abs(p.x - a.x + dx) - Math.abs(q.x - a.x + dx))[0]
  const x = (b.x - a.x + dx) / 2
  const y = (b.y - a.y + dy) / 2
  if (Math.abs(x) > stride * 0.65) return // Another boot, a tail or a prop obscures the contact.
  pair[0].mark.x -= x
  pair[0].mark.y -= y
  pair[1].mark.x += x
  pair[1].mark.y += y
  return (a.x + b.x) / 2
}

// Keep one horizontal offset throughout the cycle. The tail can shift the upper-body
// centre a long way from the legs, especially when walking towards the viewer.
export function centreQuarterWalk(marks: ReturnType<typeof turnMark>[], contacts: (number | undefined)[]) {
  const feet = contacts.filter(x => x !== undefined)
  if (!feet.length) return
  const mid = feet.reduce((sum, x) => sum + x, 0) / feet.length
  for (const mark of marks) mark.x += mid
}
