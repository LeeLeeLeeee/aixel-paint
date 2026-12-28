export const hex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
export const rgb = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))

export function toHSV(color: string) {
  const [r, g, b] = rgb(color)
  const max = Math.max(r, g, b),
    delta = max - Math.min(r, g, b)
  const h = !delta ? 0 : max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta
  return { h: ((h + 6) % 6) * 60, s: max ? delta / max : 0, v: max / 255 }
}

export function toHex({ h, s, v }: ReturnType<typeof toHSV>) {
  return hex(
    [5, 3, 1].map((offset) => {
      const k = (offset + h / 60) % 6
      return 255 * v * (1 - s * Math.max(0, Math.min(1, k, 4 - k)))
    })
  )
}

// Count nearby tones together, but always return a color actually present in the image.
export function palette(data: Uint8ClampedArray) {
  const bins = new Map<number, { count: number; pixel: number[] }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 180) continue
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
    const bin = bins.get(key)
    if (bin) bin.count++
    else bins.set(key, { count: 1, pixel: [data[i], data[i + 1], data[i + 2]] })
  }
  const result: number[][] = []
  for (const { pixel } of [...bins.values()].sort((a, b) => b.count - a.count)) {
    if (result.some((c) => c.every((value, i) => Math.abs(value - pixel[i]) < 40))) continue
    result.push(pixel)
    if (result.length === 6) break
  }
  return result.map(hex)
}
