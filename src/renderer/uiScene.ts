import { barClip, tailOverlap } from '../core/ui'
import { guideKey, type Piece, type Slice } from '../shared/ui'
import { canvas, type Session } from './session'

export const scenes = ['플레이', '대화', '일시정지', '시작 화면'] as const
export type Scene = (typeof scenes)[number]
export function sceneFor(key: Piece): Scene {
  if (key.startsWith('bar') || key.startsWith('heart')) return '플레이'
  if (key.startsWith('bubble') || key === 'dialog') return '대화'
  return '일시정지'
}
export const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data

// The corners are always copied 1:1. A short target clips the last corner.
export function cuts(n: number, start: number, end: number, size: number, stretch = false) {
  const a = Math.min(size, start),
    b = Math.min(end, size - a)
  const list = [[0, 0, a, a]]
  const step = n - start - end,
    length = size - a - b
  if (stretch && length > 0) list.push([start, a, step, length])
  else
    for (let i = a; i < size - b; i += step) {
      const part = Math.min(step, size - b - i)
      list.push([start, i, part, part])
    }
  list.push([n - b, size - b, b, b])
  return list.filter((r) => r[2] > 0)
}
export function ink(c: HTMLCanvasElement, [l, t, r, b]: Slice) {
  const d = pixels(c)
  let total = 0,
    n = 0
  for (let y = t; y < c.height - b; y++)
    for (let x = l; x < c.width - r; x++) {
      const i = 4 * (y * c.width + x)
      if (!d[i + 3]) continue
      total += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
      n++
    }
  return n && total / n > 140 ? '#241f2b' : '#f4ead6'
}
export type Bounds = { key: Piece; x: number; y: number; w: number; h: number }
export function uiScene(
  s: Session,
  scene: Scene,
  dark: boolean,
  share: number,
  width: number,
  speech: string,
  zoom: boolean
) {
  const kit = s.doc.ui!,
    key = s.uiKey
  const c = canvas(1600, 900),
    g = c.getContext('2d')!,
    boxes: Bounds[] = []
  const picture = (k: Piece) => s.image(kit.parts[k]?.image)
  const border = (k: Piece): Slice => kit.parts[guideKey(k)]?.slice ?? [0, 0, 0, 0]
  const bg = g.createLinearGradient(0, 0, 0, 900)
  bg.addColorStop(0, '#90cfd0')
  bg.addColorStop(0.82, '#ffe8b4')
  bg.addColorStop(0.821, '#9ca95c')
  bg.addColorStop(1, '#92643a')
  g.fillStyle = bg
  g.fillRect(0, 0, 1600, 900)
  const w = zoom ? 2112 : 1600
  g.drawImage(s.base, (1600 - w) / 2, 900 - (w * 9) / 16, w, (w * 9) / 16)
  if (dark || scene === '일시정지') {
    g.fillStyle = dark ? '#100e29bc' : '#23183f77'
    g.fillRect(0, 0, 1600, 900)
  }
  function text(t: string, x: number, y: number, color: string, size = 36) {
    g.font = '800 ' + size + 'px Apple SD Gothic Neo'
    g.fillStyle = color
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(t, x, y)
  }
  function draw(k: Piece, x: number, y: number, w: number, h: number, title?: string) {
    const src = picture(k)
    if (!src || w <= 0 || h <= 0) return
    if (k !== 'bar-fill') boxes.push({ key: k, x, y, w, h })
    const slice = border(k),
      [l, t, r, b] = slice
    const stretch = kit.parts[guideKey(k)]?.stretch
    const rows = cuts(src.height, t, b, h, stretch)
    for (const [sx, dx, a, dw] of cuts(src.width, l, r, w, stretch))
      for (const [sy, dy, bh, dh] of rows) g.drawImage(src, sx, sy, a, bh, x + dx, y + dy, dw, dh)
    if (title) text(title, x + w / 2, y + h / 2, ink(src, slice))
  }
  if (scene === '플레이' || scene === '대화') {
    for (let i = 0; i < 5; i++) draw(i === 4 ? 'heart-empty' : 'heart-full', 44 + i * 66, 44, 56, 56)
    const [l, t, r, b] = kit.inset
    const length = key.startsWith('bar') ? width : 192
    draw('bar-frame', 742, 366, length, 48)
    const inner = length - l - r
    const { cut, offset } = barClip(inner, share, border('bar-fill')[0])
    g.save()
    g.beginPath()
    g.rect(742 + l, 366 + t, cut, 48 - t - b)
    g.clip()
    draw('bar-fill', 742 + l - offset, 366 + t, inner, 48 - t - b)
    g.restore()
  }
  if (scene === '대화') {
    const dialog = key === 'dialog'
    const k = dialog ? 'dialog' : 'bubble',
      src = picture(k)
    if (src) {
      const textWidth = dialog || key.startsWith('bubble') ? width : 624
      const slice = border(k),
        lines: string[] = []
      const left = dialog ? Math.max(36, slice[0]) : 44
      g.font = '800 36px Apple SD Gothic Neo'
      for (const paragraph of speech.split('\n')) {
        let line = ''
        for (const ch of paragraph) {
          if (line && g.measureText(line + ch).width > textWidth - left - 44) {
            lines.push(line)
            line = ''
          }
          line += ch
        }
        lines.push(line)
      }
      const h = Math.max(152, 88 + Math.min(lines.length, 6) * 50)
      const x = dialog ? Math.floor((1600 - textWidth) / 2) : 110,
        y = dialog ? 834 - h : 166
      draw(k, x, y, textWidth, h)
      const color = ink(src, slice)
      lines
        .slice(0, 6)
        .forEach((line, i) =>
          text(
            line + (i === 5 && lines.length > 6 ? '…' : ''),
            x + Math.floor((textWidth + left - 44) / 2),
            y + h / 2 + 50 * (i - (Math.min(lines.length, 6) - 1) / 2),
            color
          )
        )
      if (!dialog) draw('bubble-tail', x + Math.floor(textWidth * 0.55) - 42, y + h - tailOverlap(pixels(src)), 84, 72)
    }
  }
  if (scene === '일시정지' || scene === '시작 화면') {
    const size = key === 'window' ? width : 650
    const pause = scene === '일시정지'
    if (pause) draw('window', 800 - size / 2, 108, size, 684)
    const win = picture('window')
    text(
      pause ? '일시정지' : s.doc.name,
      800,
      232,
      pause && win ? ink(win, border('window')) : '#302234',
      pause ? 50 : 80
    )
    const titles = pause
      ? ['계속하기', '설정', '이 방 다시', '시작 화면으로']
      : ['새 게임', '이어하기', '설정']
    titles.forEach((t, i) =>
      draw(
        i === 1 ? 'button-hover' : i === 2 ? 'button-pressed' : 'button-normal',
        620,
        312 + i * 106,
        360,
        92,
        t
      )
    )
    draw('pointer', 557, 440, 48, 48)
  }
  return { c, boxes }
}
