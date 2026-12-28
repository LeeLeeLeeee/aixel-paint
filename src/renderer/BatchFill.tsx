import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { hex, rgb } from '../core/color'
import { fillRegion, limitFill, type FillArea } from '../core/pixels'
import { motionNames, type MotionData } from '../shared/model'
import { compose, drawingLayer, layer } from './layers'
import { canvas, type Session } from './session'
import { facingLabels } from './turnSheet'

export type Fill = {
  before: HTMLCanvasElement
  after: HTMLCanvasElement
  source: Uint8ClampedArray
  tolerance: number
  color: string
  opacity: number
  region?: FillArea
}

export type Paste = {
  draw: (ctx: CanvasRenderingContext2D, pad: Cut['pad']) => boolean
  original?: { cut: string; picture: HTMLCanvasElement; layer?: string }
}
type Cut = MotionData['frames'][number]

type Overlay = { ink: HTMLCanvasElement; clipped: boolean }
function prepare(s: Session, cut: Cut, action: Fill | Paste, copies: Map<string, Overlay>) {
  const current = s.image(cut.image)!
  const { width, height } = current
  const { pad } = cut
  const stack = s.doc.stacks?.[cut.id]
  const result = canvas(width, height)
  const ctx = result.getContext('2d')!
  const before = new Uint32Array(current.getContext('2d')!.getImageData(0, 0, width, height).data.buffer)
  let ink, item: Session["layer"], clipped = false
  if ('draw' in action) {
    const origin = action.original
    if (origin?.cut === cut.id && (origin.picture === current || stack?.some(l => s.image(l.image) === origin.picture))) return
    // Identical, immutable overlays share one PNG until a cut is edited.
    const key = [width, height, pad?.left ?? 0, pad?.top ?? 0].join(',')
    const cached = copies.get(key)
    if (cached) {
      ink = cached.ink
      clipped = cached.clipped
    } else {
      ink = canvas(width, height)
      clipped = action.draw(ink.getContext('2d')!, pad)
      copies.set(key, { ink, clipped })
    }
    ctx.drawImage(current, 0, 0)
    ctx.drawImage(ink, 0, 0)
  } else {
    const active = s.layer
    item = active?.group ? stack?.find(l => l.group === active.group) : drawingLayer(stack)
    if (active && !active.group && active !== s.drawing) item = cut.id === s.cut ? active : undefined
    if (!item && (active?.group || active !== s.drawing)) return
    if (item && (item.locked || !item.visible || !item.opacity)) return
    const raw = item ? s.image(item.image)! : current
    const source = raw === action.after ? action.before : raw
    const image = source.getContext('2d')!.getImageData(0, 0, width, height)
    if (!fillRegion(image.data, width, action.source, action.tolerance, rgb(action.color), action.opacity)) return
    if (action.region) {
      const area = action.region
      const previous = item ? new Uint32Array(raw.getContext('2d')!.getImageData(0, 0, width, height).data.buffer) : before
      limitFill(new Uint32Array(image.data.buffer), previous, width, {
        ...area,
        x: area.x + (pad?.left ?? 0),
        y: area.y + (pad?.top ?? 0)
      })
    }
    ink = item ? canvas(width, height) : result
    ink.getContext('2d')!.putImageData(image, 0, 0)
    if (item && stack) compose(s, result, stack, l => l === item ? ink! : s.image(l.image)!)
  }
  const image = ctx.getImageData(0, 0, width, height)
  const pixels = new Uint32Array(image.data.buffer)
  let changed = false
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === before[i]) pixels[i] = 0
    else changed = true
  }
  if (!changed) return
  // Keep only a thumbnail of the changed pixels.
  const scale = Math.min(1, 460 / Math.max(width, height))
  const mask = canvas(width, height)
  mask.getContext('2d')!.putImageData(image, 0, 0)
  return { result, ink, item, clipped, highlight: canvas(Math.round(width * scale), Math.round(height * scale), mask) }
}

function Thumb({ image, highlight }: { image: HTMLCanvasElement; highlight?: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!
    const ctx = c.getContext('2d')!
    c.width = Math.round((440 * image.width) / image.height)
    c.height = 440
    ctx.globalAlpha = highlight ? 0.22 : 1
    ctx.drawImage(image, 0, 0, c.width, c.height)
    if (!highlight) return
    ctx.globalAlpha = 1
    ctx.drawImage(highlight, 0, 0, c.width, c.height)
  }, [image, highlight])
  return <canvas ref={ref} />
}

export function BatchCuts({
  s,
  action,
  close
}: {
  s: Session
  action: Fill | Paste
  close: (applied: boolean) => void
}) {
  const fill = 'draw' in action ? undefined : action
  const title = fill?.region ? '선택 안 색 바꾸기' : fill ? '같은 색 바꾸기' : '모든 컷에 붙이기'

  const dialog = useRef<HTMLDialogElement>(null)
  const [all, scope] = useState(false)
  const [mode, display] = useState('바꾼 모습')
  const [skip, exclude] = useState<string[]>([])
  const copies = useRef(new Map<string, Overlay>())
  const [ready, update] = useState(new Map<Cut, ReturnType<typeof prepare>>())
  const { turn } = s.doc
  const labels = facingLabels(s.doc.game?.camera === 'quarter')
  const groups = turn
    ? turn
        .filter((v) => !v.flip && (all || v === s.view))
        .map((v) => ({
          name: labels[v.dir],
          frames: s.motionFor(v)?.frames ?? []
        }))
    : [{ name: '', frames: s.motion!.frames }]
  const cuts = groups.flatMap((g) => g.frames)
  const selected = cuts.filter((f) => ready.get(f) && !skip.includes(f.id))
  const left = cuts.filter((f) => !ready.has(f))
  useLayoutEffect(() => dialog.current!.showModal(), [])
  useEffect(() => {
    const next = left[0]
    if (!next) return
    const timer = setTimeout(() => {
      const choice = prepare(s, next, action, copies.current)
      update(new Map(ready).set(next, choice))
    }, 0)
    return () => clearTimeout(timer)
  }, [left[0], action, s])
  function apply() {
    const cropped = selected.filter(f => ready.get(f)?.clipped)
    if (cropped.length && !confirm(cropped.length + '컷에서 캔버스 밖으로 나간 부분이 잘립니다. 그대로 붙일까요?')) return
    s.remember()
    const group = crypto.randomUUID()
    const shared = new Map<HTMLCanvasElement, string>()
    const origin = 'draw' in action && action.original
    if (origin && origin.layer) {
      const source = s.doc.stacks?.[origin.cut]?.find(l => l.id === origin.layer)
      if (source && !source.group && s.image(source.image) === origin.picture) source.group = group
    }
    for (const f of selected) {
      const { result, ink, item } = ready.get(f)!
      if ('draw' in action) {
        const image = shared.get(ink) ?? s.add(ink)
        shared.set(ink, image)
        const next = { ...layer(image, '붙인 그림'), group }
        s.ensureStack(f).push(next)
        s.picked[f.id] = next.id
      } else if (item) item.image = s.add(ink)
      f.image = s.add(result)
    }
    s.changed()
    close(true)
  }
  return (
    <dialog className="batchFill" ref={dialog} onClose={() => close(false)} aria-label={title}>
      <div className="row">
        <strong>
          {motionNames[s.active]} · {title}
        </strong>
        {fill && (
          <>
            <span style={{ background: hex([...fill.source.slice(0, 3)]) }} /> →{' '}
            <span style={{ background: fill.color }} />
          </>
        )}
        {turn && (
          <>
            <button aria-pressed={!all} onClick={() => scope(false)}>
              현재 방향만
            </button>
            <button aria-pressed={all} onClick={() => scope(true)}>
              네 방향 모두
            </button>
          </>
        )}
        <i />
        {['바꾸기 전', '바꾼 모습', '바뀔 곳만'].map((v) => (
          <button key={v} aria-pressed={mode === v} onClick={() => display(v)}>
            {v}
          </button>
        ))}
      </div>
      <p>
        {fill?.region ? '각 컷에서 선택한 위치 안의 같은 색만 바뀝니다.' : fill ? '다른 부분도 같은 색이면 함께 바뀝니다.' : '복사한 그림을 새 레이어로 붙입니다.'} 뺄 컷은 체크를 풀어
        주세요. {turn?.some((v) => v.flip) && '좌우 반전한 방향은 원래 방향을 따릅니다.'}
      </p>
      <div className="batchCuts">
        {groups.map((g) => (
          <section key={g.name}>
            {g.name && (
              <h3>
                {g.name}
                {!g.frames.length && ' · 동작 없음'}
              </h3>
            )}
            <div>
              {g.frames.map((f, i) => {
                const current = s.image(f.image)!
                const change = ready.get(f)
                const active = !!change && !skip.includes(f.id)
                return (
                  <label key={f.id}>
                    <Thumb
                      image={active && mode !== '바꾸기 전' ? change.result : current}
                      highlight={active && mode === '바뀔 곳만' ? change.highlight : undefined}
                    />
                    <div className="row">
                      <input
                        type="checkbox"
                        disabled={!change}
                        checked={active}
                        onChange={() => exclude(active ? [...skip, f.id] : skip.filter((id) => id !== f.id))}
                      />
                      {i + 1}컷 {active && change.clipped && <b>일부 잘림</b>} {f.id === s.cut && <b>현재</b>}
                      <i />
                      <small>{!ready.has(f) ? '찾는 중' : !change ? '변경 없음' : !active ? '제외' : ''}</small>
                    </div>
                  </label>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      <div className="row">
        <small>{fill && fill.before !== fill.after ? '처음 채운 부분은 그대로 남습니다.' : '선택한 컷은 한 번에 되돌릴 수 있습니다.'}</small>
        <i />
        <button onClick={() => close(false)}>취소</button>
        <button className="primary" disabled={!!left.length || !selected.length} onClick={apply}>
          {left.length ? '미리 보기 준비 중…' : selected.length + '컷 한 번에 적용'}
        </button>
      </div>
    </dialog>
  )
}
