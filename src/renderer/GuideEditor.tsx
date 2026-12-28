import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { defaultRig, poseAt } from '../core/quadruped'
import { joints, type Guide, type Point, type Joint } from '../shared/pose'
import { canvas, type Session } from './session'
import { changeGuide } from './GuideChoice'
import { detect, paintPose, squareSource, overlay } from './poseSheet'
import { Picture } from './Draw'
import { ToolIcon } from './common/ToolIcon'

const names = {
  front: '가까운 앞발',
  back: '가까운 뒷발',
  farFront: '먼 앞발',
  farBack: '먼 뒷발',
  head: '머리',
  body: '몸통',
  tail: '꼬리'
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)))
const wrap = (n: number) => (n + 8) % 8
type Handle = Joint | 'floor' | 'headSize' | 'bodySize'

export function GuideEditor({ s, guide, close }: { s: Session; guide: Guide; close: () => void }) {
  const [fit, setFit] = useState(false),
    [joint, pick] = useState<Joint>('front')
  const [index, select] = useState(Math.max(0, s.selected)),
    [mode, play] = useState<'loop' | 'neighbors'>()
  const [step, tick] = useState(0),
    [art, show] = useState(!!s.motion)
  const [draft, preview] = useState<Guide>()
  const [mark, marking] = useState(false),
    [actual, locate] = useState<Point>()
  const drag = useRef<{ key: Handle; start: Point; original: Guide }>(undefined)
  const g = draft ?? guide,
    r = g.rig
  const visible = mode === 'neighbors' ? wrap(index - 1 + (step % 3)) : mode ? wrap(index + step) : index
  const p = poseAt(g, visible)
  const ref = useMemo(() => squareSource(s.bottomBase, 1000), [s.bottomBase])
  const source = s.frames[visible]
  const drawing = useMemo(() => overlay(s, visible), [s, visible, source, s.motion])
  const model = useMemo(() => {
    const c = canvas(1000, 1000)
    paintPose(c.getContext('2d')!, poseAt(g, visible))
    return c
  }, [visible, g])
  const overlayArt = !!drawing && art
  const target = p.points[joint]
  function jump(i: number) {
    play(undefined)
    select(wrap(i))
    marking(false)
    locate(undefined)
  }
  function run(type: 'loop' | 'neighbors') {
    setFit(false)
    tick(0)
    play(type)
    marking(false)
  }
  useEffect(() => {
    if (!mode) return
    const ms = mode === 'neighbors' ? 210 : (s.motion?.frames[visible].ms ?? 125)
    const timer = setTimeout(() => {
      if (mode === 'neighbors' && step === 5) play(undefined)
      else tick(step + 1)
    }, ms)
    return () => clearTimeout(timer)
  }, [step, mode, s, visible])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || drag.current) return
      if (e.target instanceof HTMLElement && e.target.closest('input,select,textarea')) return
      if (e.key === 'ArrowLeft') jump(visible - 1)
      else if (e.key === 'ArrowRight') jump(visible + 1)
      else if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement))
        mode ? jump(visible) : run('loop')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function at(e: PointerEvent<SVGSVGElement>) {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
    return { x: pt.x, y: pt.y }
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    if (mode || drag.current) return
    if (mark) {
      locate(at(e))
      marking(false)
      return
    }
    const key = (e.target as Element).getAttribute('data-joint') as Handle | null
    if (!key) return
    if (!fit && joint !== key) {
      pick(key as Joint)
      locate(undefined)
    }
    drag.current = { key, start: at(e), original: guide }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const active = drag.current
    if (!active) return
    const { key, start, original } = active,
      pt = at(e),
      dx = pt.x - start.x,
      dy = pt.y - start.y
    const next = structuredClone(original),
      rig = next.rig
    if (key === 'floor') rig.floor = clamp(rig.floor + dy, rig.body.y + 35, 980)
    else if (key === 'headSize' || key === 'bodySize') {
      const box = key === 'headSize' ? rig.head : rig.body
      box.w = clamp(box.w + 2 * dx, 50, 950)
      box.h = clamp(box.h + 2 * dy, 50, 950)
    } else if (fit) {
      if (key !== 'head' && key !== 'body' && key !== 'tail') return
      const q = rig[key]
      if (!q) return
      q.x = clamp(q.x + dx, 20, 980)
      q.y = clamp(q.y + dy, 20, key === 'body' ? rig.floor - 35 : 980)
    } else {
      const old = poseAt(original, index).points[key]!
      const shift = next.cuts[index][key] ?? { x: 0, y: 0 }
      next.cuts[index][key] = {
        x: clamp(shift.x + dx, Math.max(-1000, 15 - old.x + shift.x), Math.min(1000, 985 - old.x + shift.x)),
        y: clamp(shift.y + dy, Math.max(-1000, 15 - old.y + shift.y), Math.min(1000, rig.floor - old.y + shift.y))
      }
    }
    preview(next)
  }
  function end() {
    drag.current = undefined
    if (!draft) return
    changeGuide(s, draft)
    preview(undefined)
    if (!fit) run('neighbors')
  }
  function dot(key: Handle, q: Point) {
    return (
      <circle
        key={key}
        data-joint={key}
        cx={q.x}
        cy={q.y}
        r={fit || key === joint ? 14 : 10}
        className={fit || key === joint ? 'chosen' : ''}
      />
    )
  }
  const fitted = (['head', 'body'] as const).map((k) => {
    const box = r[k]
    return (
      <g key={k}>
        <rect x={box.x - box.w / 2} y={box.y - box.h / 2} width={box.w} height={box.h} />
        <ellipse data-joint={k} cx={box.x} cy={box.y} rx={box.w / 2} ry={box.h / 2} />
        {dot(k, box)}
        {dot(k === 'head' ? 'headSize' : 'bodySize', { x: box.x + box.w / 2, y: box.y + box.h / 2 })}
      </g>
    )
  })
  return (
    <div className="guideEditor">
      <div className="row guideBar">
        <button
          onClick={() => {
            if (s.motion) s.select(visible)
            close()
          }}
        >
          <ToolIcon name="back" />
          동작으로
        </button>
        <ToolIcon name="joint" />
        <strong>네 발 걷기</strong>
        <small>옆뷰　/　8컷</small>
        <i />
        <button
          aria-pressed={fit}
          onClick={() => {
            jump(visible)
            setFit(true)
          }}
        >
          원화에 맞추기
        </button>
        <button aria-pressed={!fit} onClick={() => setFit(false)}>
          자세 편집
        </button>
      </div>
      <section className="guideStage">
        <div>
          <Picture source={fit ? ref : overlayArt ? drawing : model} />
          <svg
            viewBox="0 0 1000 1000"
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={() => {
              drag.current = undefined
              preview(undefined)
            }}
            style={{ cursor: mark ? 'crosshair' : undefined }}
          >
            <path d={'M-700 ' + r.floor + 'h2400'} className="guideGround" />
            {fit ? (
              <>
                {fitted}
                {dot('floor', { x: r.body.x, y: r.floor })}
                {r.tail && dot('tail', r.tail)}
              </>
            ) : (
              <>
                <line x1={p.body.x} y1={p.body.y} x2={p.head.x} y2={p.head.y} />
                {p.tail && <line x1={p.base.x} y1={p.base.y} x2={p.tail.x} y2={p.tail.y} />}
                {p.legs.map((l) => (
                  <polyline
                    key={l.key}
                    className={joint === l.key ? 'chosen' : ''}
                    points={[l.root, l.knee, l.paw].map((q) => q.x + ',' + q.y).join(' ')}
                  />
                ))}
                {!mode && actual && overlayArt && <circle cx={actual.x} cy={actual.y} r="19" className="actual" />}
                {joints
                  .filter((k) => p.points[k])
                  .sort((a, b) => Number(a === joint) - Number(b === joint))
                  .map((k) => dot(k, p.points[k]!))}
              </>
            )}
          </svg>
        </div>
      </section>
      <aside>
        <h3>
          <ToolIcon name="joint" />
          자세 모형
          <i />
          <small>{fit ? '모든 컷' : visible + 1 + '컷'}</small>
        </h3>
        <button className="green" onClick={() => changeGuide(s, { ...guide, enabled: !guide.enabled })}>
          <ToolIcon name={guide.enabled ? 'check' : 'plus'} />
          {guide.enabled ? '부탁할 때 모형 포함' : '모형 없이 부탁'}
        </button>
        <hr />
        {fit ? (
          <>
            <h3>원화 비율</h3>
            <p>
              머리와 몸통은 가운데 점을 끌어 옮기고 오른쪽 아래 점으로 크기를 맞추세요. 발 위치는 아래 점으로 맞춥니다.
            </p>
            <div className="row">
              <button onClick={() => changeGuide(s, { ...guide, rig: detect(s.bottomBase) })}>자동 맞춤</button>
              <button onClick={() => changeGuide(s, { ...guide, rig: defaultRig })}>기본 비율</button>
            </div>
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={!!r.tail}
                  onChange={() => {
                    pick('front')
                    changeGuide(s, { ...guide, rig: { ...r, tail: r.tail ? undefined : defaultRig.tail } })
                  }}
                />{' '}
                꼬리
              </label>
            </p>
            <button className="primary" onClick={() => setFit(false)}>
              8컷 자세 보기
            </button>
          </>
        ) : (
          <>
            {drawing && (
              <p>
                <label>
                  <input
                    type="checkbox"
                    checked={art}
                    onChange={() => {
                      show(!art)
                      marking(false)
                    }}
                  />{' '}
                  그림 위에 겹쳐 보기
                </label>
              </p>
            )}
            <h3>목표 자세</h3>
            <select
              aria-label="관절"
              value={joint}
              onChange={(e) => {
                pick(e.target.value as Joint)
                locate(undefined)
              }}
            >
              {joints
                .filter((k) => p.points[k])
                .map((k) => (
                  <option key={k} value={k}>
                    {names[k]}
                  </option>
                ))}
            </select>
            {target && (
              <p>
                목표 위치
                <i />
                X　{Math.round(target.x)}　 Y　{Math.round(target.y)}
              </p>
            )}
            {overlayArt && (
              <button aria-pressed={mark} onClick={() => marking(!mark)}>
                {mark ? '그림에서 위치를 짚으세요' : '그림에 비교점 찍기'}
              </button>
            )}
            {actual && target && overlayArt && !mode && (
              <p>
                <small>점선 · 그림　　주황 · 목표</small>
              </p>
            )}
            <hr />
            <button
              disabled={!!mode || !Object.keys(g.cuts[index]).length}
              onClick={() => {
                const next = structuredClone(guide)
                next.cuts[index] = {}
                changeGuide(s, next)
              }}
            >
              <ToolIcon name="undo" />
              원래 자세로
            </button>
            <p>
              <small>점을 끌어 놓으면 앞뒤 컷을 함께 재생합니다. 그림은 바뀌지 않습니다.</small>
            </p>
          </>
        )}
      </aside>
      <div className="strip">
        <div className="row">
          <button title={mode ? '멈춤' : '재생'} onClick={() => (mode ? jump(visible) : run('loop'))}>
            <ToolIcon name={mode ? 'stop' : 'play'} />
          </button>
          <b>{visible + 1} / 8 컷</b>
          {mode === 'neighbors' ? '앞뒤 컷 재생 중' : ''}
          <i />
          <button onClick={() => run('neighbors')}>
            <ToolIcon name="loop" />
            앞뒤 컷 재생
          </button>
        </div>
        <div className="guideCuts">
          <small>
            그림
            <br />
            자세 모형
          </small>
          {g.cuts.map((cut, i) => (
            <button
              key={i}
              aria-pressed={!fit && visible === i}
              onClick={() => {
                jump(i)
                setFit(false)
              }}
            >
              {s.frames[i] && <Picture source={s.frames[i]} />}
              <span>{i + 1}컷</span>
              <b>{Object.keys(cut).length ? '◆' : '◇'}</b>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
