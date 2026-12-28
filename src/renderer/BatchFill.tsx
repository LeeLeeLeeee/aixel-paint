import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { hex, rgb } from '../core/color'
import { fillRegion } from '../core/pixels'
import { motionNames, type MotionData } from '../shared/model'
import { canvas, type Session } from './session'
import { facingLabels } from './turnSheet'

export type Fill = {
  before: HTMLCanvasElement
  after: HTMLCanvasElement
  source: Uint8ClampedArray
  tolerance: number
  color: string
  opacity: number
}

type Cut = MotionData['frames'][number]
function prepare(current: HTMLCanvasElement, fill: Fill) {
  // Recompute from the original even for the clicked cut so partial opacity is applied once.
  const source = current === fill.after ? fill.before : current
  const { width, height } = source
  const image = source.getContext('2d')!.getImageData(0, 0, width, height)
  const pixels = new Uint32Array(image.data.buffer)
  const before =
    current === fill.after
      ? new Uint32Array(current.getContext('2d')!.getImageData(0, 0, width, height).data.buffer)
      : pixels.slice()
  if (!fillRegion(image.data, width, fill.source, fill.tolerance, rgb(fill.color), fill.opacity)) return
  const result = canvas(width, height)
  result.getContext('2d')!.putImageData(image, 0, 0)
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
  return { result, highlight: canvas(Math.round(width * scale), Math.round(height * scale), mask) }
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

export function BatchFill({ s, fill, close }: { s: Session; fill: Fill; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [all, scope] = useState(false)
  const [mode, display] = useState('바꾼 모습')
  const [skip, exclude] = useState<string[]>([])
  const [ready, update] = useState(new Map<Cut, ReturnType<typeof prepare>>())
  const { turn } = s.doc
  const labels = facingLabels(s.doc.game?.camera === 'quarter')
  const groups = turn
    ? turn
        .filter((v) => !v.flip && (all || v === s.view))
        .map((v) => ({
          name: labels[v.dir],
          frames: v.motions.find((m) => m.kind === s.active)?.frames ?? []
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
      const choice = prepare(s.image(next.image)!, fill)
      update(new Map(ready).set(next, choice))
    }, 0)
    return () => clearTimeout(timer)
  }, [left[0], fill, s])
  function apply() {
    s.remember()
    for (const f of selected) f.image = s.add(ready.get(f)!.result)
    s.changed()
    close()
  }
  return (
    <dialog className="batchFill" ref={dialog} onClose={close} aria-label="다른 컷의 같은 색도 바꾸기">
      <div className="row">
        <strong>{motionNames[s.active]} · 같은 색 바꾸기</strong>
        <span style={{ background: hex([...fill.source.slice(0, 3)]) }} /> → <span style={{ background: fill.color }} />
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
        다른 부분도 같은 색이면 함께 바뀝니다. 뺄 컷은 체크를 풀어 주세요.{' '}
        {turn?.some((v) => v.flip) && '좌우 반전한 방향은 원래 방향을 따릅니다.'}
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
                      {i + 1}컷 {current === fill.after && <b>현재</b>}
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
        <small>처음 채운 부분은 그대로 남습니다.</small>
        <i />
        <button onClick={close}>취소</button>
        <button className="primary" disabled={!!left.length || !selected.length} onClick={apply}>
          {left.length ? '색 찾는 중…' : selected.length + '컷 한 번에 적용'}
        </button>
      </div>
    </dialog>
  )
}
