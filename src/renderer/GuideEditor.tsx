import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { aim, fitRig, newGuide, poseAt, reverseSteps, stridePercent } from '../core/walkPose'
import type { Guide, Joint, Point } from '../shared/pose'
import { canvas, type Session } from './session'
import { ToolIcon } from './common/ToolIcon'
import './guide.css'

function detect(image: HTMLCanvasElement, biped: boolean) {
  const ctx = canvas(192, 192).getContext('2d')!,
    scale = 192 / Math.max(image.width, image.height)
  const w = image.width * scale,
    h = image.height * scale
  ctx.drawImage(image, (192 - w) / 2, (192 - h) / 2, w, h)
  return newGuide(fitRig(ctx.getImageData(0, 0, 192, 192).data, 192, biped), biped)
}

// Invert the in-game foot alignment. SVG coordinates are relative to the square original.
function viewBox(s: Session) {
  const frame = s.motion?.frames[s.selected],
    ground = s.doc.ground
  if (!frame || !ground || !s.motion) return '0 0 1000 1000'
  const { outputWidth: w, outputHeight: h } = s.doc
  const scale = s.motion.scale / 100,
    unit = 1000 / Math.max(w, h)
  const image = s.frames[s.selected]
  const x = ground[0] - (frame.foot[0] + ((frame.pad?.left ?? 0) * w) / s.doc.width) * scale
  const y = ground[1] - (frame.foot[1] + ((frame.pad?.top ?? 0) * h) / s.doc.height) * scale
  return [
    500 + (x - w / 2) * unit,
    500 + (y - h / 2) * unit,
    (image.width * scale * unit * w) / s.doc.width,
    (image.height * scale * unit * h) / s.doc.height
  ].join(' ')
}

function limb({ root, knee, paw }: ReturnType<typeof poseAt>['legs'][number]) {
  return `M${root.x} ${root.y}Q${knee.x} ${knee.y} ${paw.x} ${paw.y}`
}
function Mini({ guide }: { guide: Guide }) {
  const [i, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => (n + 1) % 8), 150)
    return () => clearInterval(timer)
  }, [])
  const p = poseAt(guide, i)
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 1000 1000"
      strokeWidth="66"
      strokeLinecap="round"
      fill="none"
      stroke="currentColor"
    >
      <circle cx={p.head.x} cy={p.head.y} r={p.head.h * 0.37} fill="currentColor" />
      <path d={`M${p.hip.x} ${p.hip.y}L${p.shoulder.x} ${p.shoulder.y}L${p.head.x} ${p.head.y}`} />
      {p.legs.map((l) => (
        <path key={l.key} d={limb(l)} opacity={l.near ? 1 : 0.54} />
      ))}
    </svg>
  )
}
type Handle = Joint | 'shoulder' | 'hip' | 'floor' | 'headSize' | 'bodySize'
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
function point(e: PointerEvent<SVGSVGElement>) {
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
}
export function useGuide(s: Session, available: boolean, busy: boolean, placement: CSSProperties) {
  const [shown, show] = useState(s.showGuide),
    opacity = s.guideOpacity
  const [edit, editing] = useState(false),
    [assist, link] = useState(false)
  const [draft, preview] = useState<Guide>(),
    [limited, warn] = useState(false)
  const [fit, fitting] = useState(false)
  const [step, tick] = useState<number>()
  const [joint, pick] = useState<Joint>('front')
  const sliderStep = useRef<Session['past'][number]>(undefined)
  const finish = () => { sliderStep.current = undefined }
  function adjust(only?: 'guideOpacity') {
    if (sliderStep.current && sliderStep.current === s.past.at(-1)) return
    s.remember(only)
    sliderStep.current = s.past.at(-1)
  }
  const sliding = useRef(false)
  const drag = useRef<{ key: Handle; start: Point; original: Guide }>(undefined)
  const index = Math.max(0, s.selected),
    source = s.bottomBase
  const enabled = available && shown
  const choices = useMemo(
    () => (enabled ? [detect(source, false), detect(source, true)] : undefined),
    [source, enabled]
  )
  const g = draft ?? s.doc.guide ?? choices?.[Number(choices[0].rig.body.w < choices[0].rig.head.h * 0.8)]
  useEffect(() => {
    warn(false)
    tick(undefined)
  }, [index, available])
  useEffect(() => {
    if (step === undefined) return
    const timer = setTimeout(() => tick(step === 5 ? undefined : step + 1), 210)
    return () => clearTimeout(timer)
  }, [step])
  // Picking a drawing tool means the next press is for the picture, even on a joint.
  const release = () => editing(false)
  if (!available) return { release }
  function change(next: Guide, keyboard = false) {
    if (keyboard) adjust()
    else s.remember()
    s.doc.guide = next
    s.changed()
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    if (!g || drag.current || busy || !(edit || fit)) return
    const key = (e.target as Element).getAttribute('data-joint') as Handle | null
    if (!key) return
    tick(undefined)
    warn(false)
    if (!fit) pick(key as Joint)
    drag.current = { key, start: point(e), original: g }
    e.currentTarget.setPointerCapture(e.pointerId)
    preview(g)
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const active = drag.current
    if (!active) return
    const { key, start, original } = active,
      pt = point(e)
    const dx = pt.x - start.x,
      dy = pt.y - start.y
    const next = structuredClone(original),
      r = next.rig
    if (key === 'shoulder' || key === 'hip') {
      const b = r.body
      let top = b.y - b.h / 2,
        bottom = b.y + b.h / 2
      if (key === 'shoulder') top = clamp(top + dy, 0, bottom - 30)
      else bottom = clamp(bottom + dy, top + 30, r.floor - 30)
      b.y = (top + bottom) / 2
      b.h = bottom - top
      b.x = clamp(b.x + dx, 20, 980)
    } else if (key === 'floor') r.floor = clamp(r.floor + dy, r.body.y + (next.biped ? r.body.h / 2 : 0) + 30, 1000)
    else if (key === 'headSize' || key === 'bodySize') {
      const box = key === 'headSize' ? r.head : r.body
      box.w = clamp(box.w + 2 * dx, 50, 950)
      box.h = clamp(box.h + 2 * dy, 50, 950)
    } else if (fit) {
      if (key !== 'head' && key !== 'body' && key !== 'tail') return
      const q = r[key]
      if (!q) return
      q.x = clamp(q.x + dx, 20, 980)
      q.y = clamp(q.y + dy, 20, key === 'body' ? r.floor - 35 : 980)
    } else {
      const old = poseAt(original, index).points[key]!
      const target = { x: clamp(old.x + dx, 10, 990), y: clamp(old.y + dy, 10, r.floor) }
      if (key === 'head' || key === 'body' || key === 'tail') {
        const shift = next.cuts[index][key] ?? { x: 0, y: 0 }
        next.cuts[index][key] = { x: shift.x + target.x - old.x, y: shift.y + target.y - old.y }
      } else warn(aim(next, index, key, target, assist))
    }
    preview(next)
  }
  function end() {
    const active = drag.current
    drag.current = undefined
    preview(undefined)
    if (!active || !draft || active.original === draft) return
    change(draft)
    if (!fit) tick(0)
  }
  const legend = '주황 실선은 가까운 쪽, 흰 점선은 먼 쪽입니다.'
  const tools = (
    <div className="guideBar row" title={legend}>
      <button
        aria-pressed={shown}
        disabled={!!draft}
        onClick={() => {
          show((s.showGuide = !shown))
          fitting(false)
          editing(false)
          warn(false)
          tick(undefined)
        }}
      >
        <ToolIcon name="joint" />
        자세 모형 겹쳐 보기
      </button>
      {choices && g && (
        <>
          {choices.map((choice, n) => (
            <button
              key={n}
              disabled={busy || !!draft}
              aria-pressed={!!g.biped === !!n}
              title={legend + ' 몸을 바꿔도 이 그림을 닫기 전까지는 앞에 고친 자세를 기억합니다.'}
              onClick={() => {
                if (!!g.biped === !!n) return
                const other = s.otherGuide
                s.otherGuide = s.doc.guide
                change(other && !!other.biped === !!n ? other : choice)
                warn(false)
                tick(undefined)
              }}
            >
              <Mini guide={choice} />
              {n ? '두 발' : '네 발'}
            </button>
          ))}
          <label>
            모형 불투명도
            <input
              aria-label="자세 모형 불투명도"
              type="range"
              min="5"
              max="100"
              value={opacity}
              disabled={busy}
              onBlur={finish}
              onPointerDown={finish}
              onLostPointerCapture={finish}
              onChange={(e) => {
                adjust('guideOpacity')
                s.guideOpacity = +e.target.value
                s.notify()
              }}
            />
            {opacity}%
          </label>
          <i />
          {!edit && !fit && (
            <>
              <button
                aria-pressed={!!g.reverse}
                disabled={busy || !!draft}
                title={legend + ' 여덟 자세를 네 컷씩 옮깁니다.'}
                onClick={() => {
                  change(reverseSteps(g))
                  warn(false)
                  tick(undefined)
                }}
              >
                발 순서 바꾸기
              </button>
              <label title="다리 길이 안에서 여덟 컷의 보폭을 맞춥니다.">
                보폭
                <input
                  type="range"
                  min="5"
                  max="95"
                  aria-label="모형 보폭"
                  disabled={busy}
                  value={stridePercent(g)}
                  onChange={(e) => {
                    const next = { ...g, stride: +e.target.value }
                    if (sliding.current) preview(next)
                    else change(next, true)
                  }}
                  onBlur={finish}
                  onPointerDown={(e) => {
                    finish()
                    sliding.current = true
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerUp={() => {
                    if (draft) change(draft)
                    preview(undefined)
                  }}
                  onLostPointerCapture={() => {
                    sliding.current = false
                    preview(undefined)
                  }}
                />
              </label>
            </>
          )}
          {!fit && (
            <button
              disabled={busy || !!draft}
              aria-pressed={edit && !busy}
              onClick={() => {
                editing(!edit)
                warn(false)
                tick(undefined)
              }}
            >
              관절 이동
            </button>
          )}
          {!edit && (
            <button
              disabled={busy || !!draft}
              aria-pressed={fit}
              onClick={() => {
                fitting(!fit)
                warn(false)
                tick(undefined)
              }}
            >
              {fit ? '맞춤 끝' : '원화에 맞추기'}
            </button>
          )}
          {fit && (
            <small>
              {g.biped
                ? '어깨, 엉덩이, 발바닥 선을 원화에 맞춥니다.'
                : '가운데 점으로 위치를, 오른쪽 아래 점으로 크기를 맞춥니다.'}
            </small>
          )}
          {edit && (
            <label>
              <input
                type="checkbox"
                checked={assist}
                disabled={!!draft}
                onChange={() => {
                  link(!assist)
                  warn(false)
                }}
              />
              몸통 연동
            </label>
          )}
          {edit && (
            <button
              disabled={busy || !!draft || !Object.keys(g.cuts[index]).length}
              onClick={() => {
                const next = structuredClone(g)
                next.cuts[index] = {}
                change(next)
                warn(false)
                tick(undefined)
              }}
            >
              <ToolIcon name="undo" />
              원래 자세로
            </button>
          )}
        </>
      )}
    </div>
  )
  if (!choices || !g) return { tools, release }
  const visible = step === undefined ? index : (index + 7 + (step % 3)) % 8
  const p = poseAt(g, visible),
    r = g.rig
  const editable = (edit || fit) && !busy && step === undefined
  function dot(key: Handle, q: Point) {
    return (
      <circle
        key={key}
        cx={q.x}
        cy={q.y}
        r={editable ? 14 : 10}
        data-joint={key}
        className={joint === key && editable ? 'chosen' : ''}
      />
    )
  }
  const overlay = (
    <>
      <svg
        className={'guideLines' + (editable ? ' movable' : '')}
        viewBox={fit ? '0 0 1000 1000' : viewBox(s)}
        style={{ ...(fit ? {} : placement), opacity: opacity / 100 }}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onLostPointerCapture={() => {
          drag.current = undefined
          preview(undefined)
        }}
      >
        {fit ? (
          <>
            {(['head', 'body'] as const).map((k) => {
              const b = r[k]
              if (k === 'body' && g.biped)
                return (
                  <g key={k}>
                    {(['shoulder', 'hip', 'floor'] as const).map((key) => {
                      const y = key === 'floor' ? r.floor : b.y + ((key === 'shoulder' ? -1 : 1) * b.h) / 2
                      return (
                        <g key={key}>
                          <path d={'M0 ' + y + 'h1000'} strokeDasharray="12 9" />
                          <text x={20} y={y - 10}>
                            {key === 'shoulder' ? '어깨' : key === 'hip' ? '엉덩이' : '발바닥'}
                          </text>
                          {dot(key, { x: b.x, y })}
                        </g>
                      )
                    })}
                  </g>
                )
              return (
                <g key={k}>
                  <rect
                    x={b.x - b.w / 2}
                    y={b.y - b.h / 2}
                    width={b.w}
                    height={b.h}
                    strokeDasharray="9 12"
                    strokeWidth={2}
                  />
                  <ellipse cx={b.x} cy={b.y} rx={b.w / 2} ry={b.h / 2} />
                  {dot(k, b)}
                  {dot(k === 'head' ? 'headSize' : 'bodySize', { x: b.x + b.w / 2, y: b.y + b.h / 2 })}
                </g>
              )
            })}
            {!g.biped && (
              <>
                <path d={'M0 ' + r.floor + 'h1000'} />
                {dot('floor', { x: r.body.x, y: r.floor })}
              </>
            )}
            {r.tail && dot('tail', r.tail)}
          </>
        ) : (
          <>
            <path d={`M${p.hip.x} ${p.hip.y}L${p.shoulder.x} ${p.shoulder.y}L${p.head.x} ${p.head.y}`} />
            {p.tail && <path d={`M${p.hip.x} ${p.hip.y}L${p.tail.x} ${p.tail.y}`} />}
            {p.legs
              .slice()
              .reverse()
              .map((l) => (
                <g key={l.key} className={l.near ? 'near' : 'far'}>
                  <path d={limb(l)} />
                  {dot(l.key, l.paw)}
                </g>
              ))}
            {dot('body', p.body)}
            {dot('head', p.head)}
            {p.tail && dot('tail', p.tail)}
          </>
        )}
      </svg>
      {limited && (
        <span className="reachNotice" role="status">
          {assist ? '몸통을 기울여도 여기까지 닿습니다.' : '닿는 데까지 옮겼습니다. 몸통 연동을 켜고 다시 끌어 보세요.'}
        </span>
      )}
      {step !== undefined && <small className="guidePlaying">앞뒤 자세 · {visible + 1}컷</small>}
    </>
  )
  return { tools, release, overlay, fit, dragging: !!draft || fit }
}
