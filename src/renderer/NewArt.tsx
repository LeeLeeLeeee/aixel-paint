import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Book, Profile } from '../shared/model'
import { turnHeight } from '../core/turn'
import { silhouette } from '../core/standing'
import { Picture } from './Draw'
import { decode } from './session'

// The form remounts when the library, game or kind changes. Keep drafts local to this window.
export function useRequestText(key: string | undefined, initial: string) {
  const [text, set] = useState(() => key ? sessionStorage.getItem(key) ?? initial : initial)
  function write(value: string) {
    if (key) sessionStorage.setItem(key, value)
    set(value)
  }
  return [text, write] as const
}

type Props = {
  game?: Profile
  works: Book['works']
  busy: boolean
  label: string
  height: number
  width?: number
  length?: number
  minThickness?: number
  maxHeight?: number
  validate?: (ok: boolean) => void
  resize?: (n: number) => void
  top?: boolean
  children: ReactNode
}

export function NewArt({ game, works, busy, label, height, width, length, minThickness, maxHeight, resize, validate, top, children }: Props) {
  const heroes = works.filter(w => w.hero)
  const [id, choose] = useState(heroes[0]?.id ?? '')
  const chosen = heroes.find(w => w.id === id)
  const hero = chosen?.hero
  const [image, show] = useState<HTMLCanvasElement>()
  const [body, measureBody] = useState(0)
  const [room, measure] = useState({width: 0, height: 0})
  const value = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    show(undefined)
    if (!id) return
    let active = true
    void window.studio.reference(id).then(decode).then(pic => {
      if (!active) return
      show(pic)
      measureBody(silhouette(pic.getContext('2d')!.getImageData(0, 0, pic.width, pic.height).data, pic.width, hero!.height).height)
    }).catch(() => {})
    return () => { active = false }
  }, [id])
  // Opening the same library again resets the height without remounting this form.
  useEffect(() => {
    if (value.current?.validity.valid) value.current.value = String(height)
  }, [height])
  const screen = game?.screenHeight ?? 1080
  const tile = game?.tileSize?.height ?? 64
  const camera = game?.camera === 'quarter' ? '쿼터뷰' : game?.view === 'top' ? '탑다운' : '옆모습'
  const h = hero?.height ?? 0
  const foot = hero?.foot ?? 0
  const w = image ? h * image.width / image.height : 0
  // Compare like with like: whole pictures for side props and characters, otherwise what is visible.
  const whole = !!resize && !top
  const boxHeight = top ? Math.round(turnHeight(height)) : height
  const frameWidth = width ?? boxHeight
  const scale = Math.min(
    Math.max(1, room.height - 36) / Math.max(boxHeight, foot, screen / 3),
    Math.max(1, room.width * (hero ? 0.45 : 0.9)) / Math.max(frameWidth, w)
  )
  const cells = Math.round(boxHeight / tile * 10) / 10
  const size = length ? length + '칸 · 폭 ' + frameWidth + 'px' : width ? width + ' × ' + height + 'px' : (whole ? '그림 ' : top ? '몸 약 ' : '') + boxHeight + 'px'
  return (
    <div className="new-art">
      <div className="measure">
        <div ref={ref} className="ruler" style={{
          backgroundSize: (game?.tileSize?.width ?? 64) * scale + 'px ' + tile * scale + 'px'
        }}>
          {hero && <div>
            {image ? <div className={whole ? 'whole' : undefined} style={{width:w * scale, marginBottom:(foot - h) * scale}}><Picture source={image} /></div> : <small>비교 그림 없음</small>}
          </div>}
          <div>
            <div className="outline-size" style={{width: frameWidth * scale, height: boxHeight * scale}}>
              {minThickness && <span className="thickness" style={{height: minThickness * scale}} />}
              {boxHeight * scale > 44 && frameWidth * scale > (width ? 142 : 70) && (minThickness ? '두께 ' + minThickness + '~' + height + 'px' : width ? size : cells + '칸')}
            </div>
          </div>
        </div>
        <div className="captions">
          {chosen && <div>{chosen.name}　<small>{whole || !body ? '그림 ' + h : '몸 ' + body}px</small></div>}
          <div>새 {label}　<b>{size}</b></div>
        </div>
      </div>
      <aside>
        <div className="row">
          <strong>{camera}</strong><i />
          <small>{Math.round(screen * 16 / 9)} × {screen}　·　한 칸 {tile}px</small>
        </div>
        <hr />
        {!!heroes.length && (
          <>
            <h3>견줄 캐릭터</h3>
            <select aria-label="견줄 캐릭터" disabled={busy} value={id} onChange={e => choose(e.target.value)}>
              {heroes.map(w => <option value={w.id} key={w.id}>{w.name}</option>)}
            </select>
          </>
        )}
        {resize && maxHeight && (
          <>
            <h3>게임에 보낼 높이</h3>
            <div className="row">
              <input ref={value} aria-label="게임에 보낼 높이" type="number" disabled={busy} min={1} max={maxHeight} required
                defaultValue={height}
                onChange={e => {
                  validate?.(e.target.validity.valid)
                  if (e.target.validity.valid) resize(e.target.valueAsNumber)
                }}
              /> px <i />
              {hero && h <= maxHeight && <button disabled={busy} onClick={() => {
                validate?.(true)
                resize(h)
                value.current!.value = String(h)
              }}>같은 크기로</button>}
            </div>
            <small className="height-error">1~{maxHeight}px 사이 정수를 적어 주세요.</small>
            {top && <small>네 방향 한 컷 기준 · 몸 높이 약 {Math.round(turnHeight(height))}px</small>}
            <hr />
          </>
        )}
        {minThickness && <small>그림에 따라 두께가 {minThickness}~{height}px로 달라집니다.</small>}
        {children}
      </aside>
    </div>
  )
}
