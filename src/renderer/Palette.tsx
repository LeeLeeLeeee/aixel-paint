import { useMemo, useState, type PointerEvent } from 'react'
import { palette, toHex, toHSV } from '../core/color'
import { canvas } from './session'

const colors = ['#482936', '#b95b39', '#ffedcd', '#e8574e', '#ffca60', '#51c5b4']

export function recentColors() {
  return localStorage.getItem('recentColors')?.split(',') ?? colors
}

export function rememberColor(color: string) {
  const recent = recentColors()
  if (recent[0] === color) return
  localStorage.setItem('recentColors', [color, ...recent.filter((c) => c !== color)].slice(0, 6).join(','))
}

export function Palette({
  picture,
  color,
  change
}: {
  picture: HTMLCanvasElement
  color: string
  change: (color: string) => void
}) {
  const sampled = useMemo(() => {
    const scale = Math.min(1, 240 / Math.max(picture.width, picture.height))
    const copy = canvas(Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)))
    const ctx = copy.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(picture, 0, 0, copy.width, copy.height)
    return palette(ctx.getImageData(0, 0, copy.width, copy.height).data)
  }, [picture])
  const [choice, set] = useState(toHSV(color))
  const hsv = toHex(choice) === color ? choice : toHSV(color)
  function update(part: Partial<typeof hsv>) {
    const next = { ...hsv, ...part }
    set(next)
    change(toHex(next))
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const rect = e.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.max(0, Math.min(1, n))
    update({ s: clamp((e.clientX - rect.left) / rect.width), v: 1 - clamp((e.clientY - rect.top) / rect.height) })
  }
  function swatches(list: string[]) {
    return (
      <div className="row palette">
        {list.map((c) => (
          <button
            key={c}
            style={{ background: c }}
            title={c}
            aria-label={c}
            aria-pressed={c === color}
            onClick={() => change(c)}
          />
        ))}
      </div>
    )
  }
  return (
    <>
      <h3>
        색<i />
        <small>{color}</small>
        <input type="color" aria-label="붓 색" value={color} onChange={(e) => change(e.target.value)} />
      </h3>
      <div
        className="colorBox"
        tabIndex={0}
        title="좌우로 채도, 위아래로 밝기 조절"
        style={{ backgroundColor: 'hsl(' + hsv.h + ' 100% 50%)' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag(e)
        }}
        onPointerMove={drag}
        onKeyDown={(e) => {
          const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
            y = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')
          if (!x && !y) return
          e.preventDefault()
          update({ s: Math.max(0, Math.min(1, hsv.s + x / 100)), v: Math.max(0, Math.min(1, hsv.v + y / 100)) })
        }}
      >
        <span style={{ left: hsv.s * 100 + '%', top: (1 - hsv.v) * 100 + '%', backgroundColor: color }} />
      </div>
      <input
        type="range"
        className="hue"
        aria-label="색상"
        min="0"
        max="360"
        value={hsv.h}
        onChange={(e) => update({ h: e.target.valueAsNumber })}
      />
      <h3>최근 색</h3>
      {swatches(recentColors())}
      {sampled.length > 0 && (
        <>
          <h3>그림에서 뽑은 색</h3>
          {swatches(sampled)}
        </>
      )}
    </>
  )
}
