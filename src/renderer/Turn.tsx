import { Recipient } from './Recipient'
import { addAttack, Attacks } from './Attacks'
import { useCutPaint } from './CutPaint'
import { walkRepair } from './jump'
import { silhouette, standingCuts } from '../core/standing'
import { strikeSide } from '../core/strikeSide'
import { turnHeight } from '../core/turn'
import { useEffect, useMemo, useRef, useState } from 'react'
import { drawnView, motionName, motionNames, readyMotions, type Padding, type View } from '../shared/model'
import { Picture } from './Draw'
import { oppositeAttack } from './reflectAttack'
import { MirrorAttack, type MirrorPreview } from './MirrorAttack'
import { History } from './History'
import { Running } from './Running'
import { Session, canvas, decode, message } from './session'
import { applyTurn, facingLabels, requestView } from './turnSheet'
import { ToolIcon } from './common/ToolIcon'
import './turn.css'

const beats = ['디딤', '낮춤', '모음', '들기', '반대 디딤', '낮춤', '모음', '들기']

export function Turn({
  s,
  send,
  moving,
  hold,
  tab,
  focus
}: {
  s: Session
  send: (only: string) => void
  moving: boolean
  hold: (value: boolean) => void
  tab: (page: string) => void
  focus: (point?: [number, number]) => void
}) {
  const grid = useRef<HTMLDialogElement>(null)
  const [tool, setTool] = useState<'props' | 'ref' | 'ask'>('props')
  const [mirrorPreview, previewMirror] = useState<MirrorPreview>()
  const [strikes, showStrikes] = useState(false)
  const [overview, seeAll] = useState(false)
  const [error, fail] = useState(''),
    [job, running] = useState<{ list: View[]; target: View; controller: AbortController }>()
  const [play, animate] = useState(false),
    [compare, show] = useState(false)
  const [dark, shade] = useState(true),
    [text, write] = useState('')
  const { doc } = s,
    views = doc.turn!,
    view = s.view!
  const other = views[view.dir === 'e' ? 3 : 1]
  const quarter = doc.game?.camera === 'quarter'
  const labels = facingLabels(quarter)
  const side = !quarter && (view.dir === 'w' || view.dir === 'e')
  const mirror = !!view.flip,
    source = mirror ? other : view
  const kind = moving ? s.active : 'walk'
  const walking = kind === 'walk'
  const attack = moving ? s.attack : undefined
  const title = attack ? motionName(attack) : moving ? motionNames[kind] : '서기'
  const find = (v: View) => moving ? s.motionFor(v) : v.motions.find(m => m.kind === 'walk')
  const motion = moving ? find(source) : undefined
  const stabilize = useMemo(
    () => (!mirror && motion ? walkRepair(s, motion) : undefined),
    [s, s.pictureRevision, motion, mirror]
  )
  const frames = motion?.frames
  const index = Math.min(Math.max(0, s.selected), (frames?.length ?? 1) - 1)
  const frame = frames?.[index]
  const item = frame ?? source
  const image = s.image(item.image)!
  const missing = views.filter((v) => !v.flip && !find(v))
  const done = views.filter((v) => find(drawnView(views, v))).length
  const { names, ready, omitted } = readyMotions(views)
  function timing(i: number, ms: number) {
    animate(false)
    s.remember()
    for (const v of views) {
      const m = find(v)
      if (m) m.frames[i].ms = ms
    }
    s.select(i)
    s.changed()
  }
  const screen = s.receiver?.screenHeight ?? 1080
  const sendHeight = s.destination?.height ?? doc.outputHeight
  const split = !moving && side && compare
  const scale = (motion?.scale ?? 100) / 100
  const height = Math.round(turnHeight(sendHeight) * scale)
  const difference = useMemo(() => {
    if (!moving) return ''
    function measure(id: string) {
      const c = s.image(id)!
      const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      return silhouette(pixels.data, c.width, c.height).height
    }
    // Compare upright poses with their own standing drawing. Ignore a raised weapon on the strike.
    const sizes = views.flatMap(v => {
      const action = find(v)
      if (!action || v.flip) return []
      const base = measure(v.image)
      const heights = standingCuts(action).map(i => measure(action.frames[i].image) * action.scale / 100)
      const nearest = heights.sort((a,b) => Math.abs(a-base) - Math.abs(b-base))[0]
      return base && nearest ? [{ dir: v.dir, ratio: nearest/base }] : []
    })
    if (sizes.length < 2) return ''
    const [ref, ...rest] = sizes
    const changes = rest.flatMap(({dir, ratio}) => {
      const pct = Math.round(100 * (ratio / ref.ratio - 1))
      return Math.abs(pct) > 10 ? [labels[dir].slice(2) + ' ' + Math.abs(pct) + '% ' + (pct > 0 ? '큼' : '작음')] : []
    })
    return changes.length ? labels[ref.dir].slice(2) + '보다 ' + changes.join(' · ') : ''
  }, [s.pictureRevision, moving, kind, attack?.id])
  const warnings = useMemo(() => {
    const issues = new Map<View, string>()
    if (!attack) return issues
    // Leave out added space, which would shift and squash the character.
    function sample({ image, pad }: { image: string; pad?: Padding }) {
      const art = s.image(image)!
      const x = 96 / doc.width, y = 96 / doc.height
      const ctx = canvas(96, 96).getContext('2d')!
      ctx.drawImage(art, -(pad?.left ?? 0) * x, -(pad?.top ?? 0) * y, art.width * x, art.height * y)
      return ctx.getImageData(0, 0, 96, 96).data
    }
    for (const v of views) {
      const a = find(v)
      if (v.flip || a?.kind !== 'attack' || !a.frames[a.strike]) continue
      const before = a.frames[a.strike - 1] ?? v
      const side = strikeSide(v.dir, quarter, sample(before), sample(a.frames[a.strike]))
      if (side) issues.set(v, `${labels[v.dir].slice(2)} 타격이 ${side}을 향해요.`)
    }
    return issues
  }, [s, s.pictureRevision, attack?.id, quarter])
  const flagged = warnings.has(view) ? view : warnings.keys().next().value
  const busy = !!job
  const preview = busy && moving
  const drawing = (v: View) => job?.target === drawnView(views, v)
  const waiting = (v: View) => {
    if (!preview) return '아직 그리지 않았습니다.'
    if (drawing(v)) return <b>그리는 중</b>
    return job.list.includes(drawnView(views, v)) ? '대기 중' : '그리기 전'
  }
  const panel = busy || (tool === 'ask' && !mirror && (kind !== 'attack' || attack)) ? 'ask' : tool === 'ref' ? 'ref' : 'props'
  useEffect(() => {
    if (!play || !frames || !frame) return
    const timer = window.setTimeout(() => s.select((index + 1) % frames.length), frame.ms)
    return () => clearTimeout(timer)
  }, [s, play, frames, index, frame])
  const paint = useCutPaint(s, hold, !!frame && !busy && !play && !mirror)
  useEffect(() => {
    if (!frames || !moving || paint.busy || overview) return
    function key(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,dialog')) return
      if (e.code === 'Space' && e.target instanceof HTMLElement && e.target.closest('button,summary')) return
      if (e.code === 'Space' && !e.repeat) animate(!play)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        pick(index + (e.key === 'ArrowLeft' ? -1 : 1))
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function choose(v: View) {
    s.dir = v.dir
    s.selected = moving && (find(v) || v.flip) ? index : -1
    animate(false)
    fail('')
    s.notify()
  }
  function flip(value: boolean) {
    s.remember()
    view.flip = value
    s.changed()
  }
  async function run(list: View[], answer?: Uint8Array) {
    animate(false)
    fail('')
    hold(true)
    const controller = new AbortController()
    try {
      for (const target of list) {
        running({ list, target, controller })
        const data = answer ?? (await requestView(s, target, moving, attack?.text ?? text, controller.signal))[0]
        const sheet = await decode(data)
        // A later direction must not interrupt the cut the user is watching.
        const keep = moving && s.view !== target && !!find(drawnView(views, s.view!))
        applyTurn(s, target, sheet, moving, keep)
        await s.flush()
        if (controller.signal.aborted) return
      }
      write('')
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      running(undefined)
    }
  }
  // The game draws every cut at its own anchor. Follow it during playback,
  // including the reflected view. Keep the canvas still while dragging the anchor.
  function shift(preview: boolean) {
    if (!walking || !frame) return
    const zoom = preview ? 1 : scale
    const x = (mirror ? -1 : 1) * (0.5 - frame.foot[0] / doc.outputWidth) * zoom
    const y = 1 / 3 + (0.5 - frame.foot[1] / doc.outputHeight) * zoom
    return x * 100 + '% ' + ((preview ? 50 : 0) + y * 100) + '%'
  }
  function figure(v: typeof item, flipped: boolean, label?: string) {
    const [x, y] = v.foot
    return (
      <div className="turnArt">
        {label && <span>{label}</span>}
        <div
          className="turnCell"
          style={{
            translate: play ? shift(false) : undefined,
            transformOrigin:
              flipped || (play && walking)
                ? 'center'
                : (x / doc.outputWidth) * 100 + '% ' + (y / doc.outputHeight) * 100 + '%',
            transform: flipped ? 'scaleX(-1)' : undefined,
            scale
          }}
        >
          <Picture source={s.image(v.image)!} />
          {!play &&
            !busy &&
            !flipped &&
            !split &&
            v.spots?.map(([a, b], i) => (
              <button
                className="cut-mark"
                key={i}
                title="이곳을 지우개로 확대"
                onClick={() => edit([a, b])}
                style={{ left: (a / doc.width) * 100 + '%', top: (b / doc.height) * 100 + '%' }}
              />
            ))}
          {!play && !busy && (
            <button
              className="toe"
              title="발 위치"
              disabled={flipped || split}
              style={{ left: (x / doc.outputWidth) * 100 + '%', top: (y / doc.outputHeight) * 100 + '%' }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                s.remember()
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const box = e.currentTarget.parentElement!.getBoundingClientRect()
                const clamp = (p: number) =>
                  Math.max(0, Math.min(doc.outputHeight - 1, Math.round(p * doc.outputHeight)))
                v.foot = [clamp((e.clientX - box.left) / box.width), clamp((e.clientY - box.top) / box.height)]
                if (v === views[0]) doc.ground = v.foot
                s.changed()
              }}
            >
              ＋
            </button>
          )}
        </div>
      </div>
    )
  }
  function edit(point?: [number, number]) {
    focus(point)
    animate(false)
    s.select(frames ? index : -1)
    // The dirt to erase is on the bottom layer.
    if (point && s.drawing) s.picked[s.cut] = s.drawing.id
    tab('draw')
  }
  function pick(i: number) {
    if (!frames) return
    animate(false)
    s.select((i + frames.length) % frames.length)
  }
  const sum = (n: number) => frames?.slice(0, n).reduce((total, f) => total + f.ms, 0)
  function cutName(i: number) {
    if (walking) return beats[i]
    if (motion?.kind === 'attack') return i === motion.strike ? '타격' : i < motion.strike ? '준비' : '거두기'
    return (
      kind === 'hit'
        ? ['움찔', '밀림', '반동', '버팀', '회복', '복귀']
        : ['움찔', '휘청', '주저앉기', '기울기', '넘어짐', '끝']
    )[i]
  }
  const directions = (
    <div className="directions">
      {' '}
      {views.map((v) => (
        <button
          key={v.dir}
          aria-pressed={v === view}
          disabled={preview ? !find(drawnView(views, v)) : !!paint.editor && (!find(v) || v.flip)}
          onClick={() => choose(v)}
        >
          {labels[v.dir]}
          {warnings.has(v) && <span title={warnings.get(v)}><ToolIcon name="alert" size={14} /></span>}
        </button>
      ))}
    </div>
  )
  const request = attack ? (
    <textarea
      rows={2}
      aria-label="공격 방법"
      placeholder="예) 앞발을 휘둘러 올려치기"
      maxLength={180}
      value={attack.text ?? ''}
      onChange={e => {
        for (const m of s.attackSet(attack)) {
          m.text = e.target.value
          m.name ??= motionName(m)
        }
        s.changed()
      }}
    />
  ) : null
  function mirrorButton(target: View, short = false) {
    const pair = !busy && attack && oppositeAttack(s, target)
    if (!pair) return null
    return (
      <button className="soft" title={labels[pair.opposite.dir] + ' 방향을 좌우로 뒤집어 쓰기'} onClick={() => {
        animate(false)
        previewMirror({ target, ...pair })
      }}>
        <ToolIcon name="mirror" size={16} />
        {labels[target.dir].slice(2)}에 {short ? '' : labels[pair.opposite.dir].slice(2) + ' '}뒤집어 쓰기
      </button>
    )
  }
  function surface() {
    if (paint.editor) return paint.editor
    return (
      <div className="layout turn">
        <div className="rail" inert={busy}>
          <button aria-pressed={panel === 'props'} onClick={() => setTool('props')}>
            <ToolIcon name="gear" />
            {moving ? '컷 속성' : '방향 속성'}
          </button>
          {moving ? (
            paint.buttons
          ) : (
            <button disabled={mirror} onClick={() => edit()}>
              <ToolIcon name="brush" />
              그림 수정
            </button>
          )}
          <button aria-pressed={panel === 'ref'} title="기준 그림과 게임 화면" onClick={() => setTool('ref')}>
            <ToolIcon name="image" />
            기준 그림
          </button>
          <button disabled={mirror || (kind === 'attack' && !attack)} aria-pressed={panel === 'ask'} onClick={() => setTool('ask')}>
            <ToolIcon name="wand" />
            {moving ? '동작 부탁' : '그림 부탁'}
          </button>
        </div>
        <aside hidden={panel !== 'ref'}>
          <h3>
            기준 그림
            <i />
            <small>{quarter ? '쿼터뷰' : '탑다운'}</small>
          </h3>
          <div className="reference" style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
            <Picture source={s.image(source.image)!} height={320} />
          </div>
          <hr />
          <h3>
            게임 화면
            <i />
            <small>{screen} px 높이</small>
          </h3>
          <div className={quarter ? 'forest topFloor diamond' : 'forest topFloor'}>
            <div
              style={{
                translate: shift(true),
                transform: mirror ? 'translateX(-50%) scaleX(-1)' : undefined,
                height: ((sendHeight * scale) / screen) * 100 + '%'
              }}
            >
              <Picture source={image} height={Math.round(((sendHeight * scale) / screen) * 216)} />
            </div>
          </div>
          <p>
            키 약 {height} px
            <i />
            <small>화면의 {Math.round((height / screen) * 100)}%</small>
          </p>
        </aside>
        <aside hidden={panel !== 'ask'}>
          <h3>
            {preview ? <>{job.list.length > 1 ? '네 방향' : labels[job.target.dir]} {title}<i /><small>{done} / 4</small></> : labels[view.dir] + ' ' + title + ' 부탁'}
          </h3>
          {job ? (
            <>
              {moving && views.map(v => {
                const action = find(drawnView(views, v))
                const cut = action?.frames[attack?.strike ?? 0]
                return (
                  <button key={v.dir} className={'turnProgress' + (v.flip ? ' mirror' : '')}
                    disabled={!cut} aria-pressed={v === view && !!cut} onClick={() => choose(v)}>
                    <span>{cut && <Picture source={s.image(cut.image)!} height={112} />}</span>
                    {labels[v.dir]}
                    {drawing(v) ? <b>{action && '다시 '}그리는 중</b> : <small>{action ? action.frames.length + '컷' : waiting(v)}</small>}
                  </button>
                )
              })}
              <Running onStop={() => job.controller.abort()} />
              {moving && <small>멈춰도 다 그린 방향은 남습니다.</small>}
            </>
          ) : (
            !mirror && (
              <>
                {warnings.has(view) && <p>{warnings.get(view)}</p>}
                {request ?? <input
                  value={text}
                  placeholder="바꿀 점을 적어 주세요"
                  maxLength={1000}
                  onChange={(e) => write(e.target.value)}
                />}
                <button className="hot" onClick={() => run([view])}>
                  {labels[view.dir]} {title} {moving && !frames ? '' : '다시 '}그리기
                </button>
                <History
                  kind="turn"
                  cells={attack?.planned ?? attack?.frames.length}
                  quarter={quarter}
                  dir={view.dir}
                  motion={moving ? kind : undefined}
                  fail={fail}
                  busy={busy}
                  load={async (_, result) => run([view], result.pictures[0])}
                />
              </>
            )
          )}
        </aside>
        <section className={'turnBoard' + (dark ? ' night' : '')} inert={busy && !moving}>
          <div className="row">
            <h3>{title}</h3>
            {moving && !busy && !frames && directions}
            <i />
            {mirrorButton(view)}
            {moving && done > 0 && (
              <button
                className="soft"
                onClick={() => {
                  animate(false)
                  showStrikes(!!attack)
                  seeAll(true)
                  grid.current?.showModal()
                }}
              >
                네 방향 비교
              </button>
            )}
            {!moving && side && (
              <button className={split ? 'green' : ''} onClick={() => show(!compare)}>
                뒤집은 그림과 비교
              </button>
            )}
            <button onClick={() => shade(!dark)}>{dark ? '밝게' : '어둡게'}</button>
          </div>
          <div className="turnStage">
            {preview && !frame ? (
              <span className="turnWaiting">{labels[job.target.dir]} {title} 그리는 중</span>
            ) : split ? (
              <>
                {figure(view, false, '직접 그린 그림')}
                {figure(other, true, labels[other.dir] + ' 뒤집기')}
              </>
            ) : (
              figure(item, mirror)
            )}
          </div>
          <div className="row">
            {preview && <small>{frame && labels[view.dir] + ' · '}{frame && drawing(view) ? '다시 그리는 중입니다. 지금 보이는 것은 전 그림입니다.' : '다 그리면 수정할 수 있습니다.'}</small>}
            {!busy && !frames && <small>{moving ? '그리기 전 서기 모습입니다.' : '발 표시를 끌어 옮길 수 있습니다.'}</small>}
            <i />
            {!busy && motion && !walking && !mirror && (
              <>
                {difference && <small title="각 방향의 서기 그림에 비해 달라진 키를 비교합니다.">{difference}</small>}
                <label className="turnScale">
                  크기{' '}
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={motion.scale}
                    onPointerDown={() => s.remember()}
                    onKeyDown={(e) => {
                      if (!e.repeat) s.remember()
                    }}
                    onChange={(e) => {
                      motion.scale = e.target.valueAsNumber
                      s.changed()
                    }}
                  />{' '}
                  {motion.scale}%
                </label>
              </>
            )}
            {!busy && (mirror ? '뒤집어 사용 중' : '발 위치　' + item.foot.join(' , '))}
          </div>
        </section>
        <aside hidden={panel !== 'props'} inert={busy}>
          <h3>
            {labels[view.dir]} {title}
            <i />
            <small>{moving ? done : 4} / 4</small>
          </h3>
          {!busy && flagged && attack && (
            <div className="strikeNotice">
              <strong>{warnings.get(flagged)}</strong>
              <div className="row">
                <button onClick={() => {
                  choose(flagged)
                  s.select(attack.strike)
                  setTool('ask')
                }}>다시 부탁하기</button>
                {mirrorButton(flagged, true)}
              </div>
            </div>
          )}
          {kind === 'attack' && (attack ? (
            <div inert={play}>
              <Attacks key={s.attackKey(attack)} s={s} request={request} />
            </div>
          ) : <button className="primary" onClick={() => addAttack(s)}>＋ 공격 추가</button>)}
          {walking && frames && (
            <>
              <div className={mirror ? 'beats mirror' : 'beats'}>
                {[0, 4].map((i) => (
                  <button
                    key={i}
                    onClick={() => {
                      animate(false)
                      s.select(i)
                    }}
                  >
                    <Picture source={s.image(frames[i].image)!} height={200} />
                    <span>{i + 1}컷 {i === attack?.strike && <strong className="impact">타격</strong>}</span>
                  </button>
                ))}
              </div>
              {stabilize && (
                <button
                  className="hot"
                  disabled={busy}
                  onClick={() => {
                    animate(false)
                    stabilize()
                  }}
                >
                  <ToolIcon name="alert" size={16} />
                  흔들림 잡기
                </button>
              )}
              <small>앞에 나온 발이 서로 다른지 보세요.</small>
              <hr />
            </>
          )}
          {!walking && motion && frame && (
            <>
              <p>
                {index + 1}컷 길이
                <i />
                <input
                  key={frame.id + ':' + frame.ms}
                  type="number"
                  min={20}
                  max={2000}
                  step={10}
                  defaultValue={frame.ms}
                  onFocus={() => animate(false)}
                  onBlur={(e) => {
                    const ms = Math.round(e.currentTarget.valueAsNumber)
                    if (ms >= 20 && ms <= 2000 && ms !== frame.ms) timing(index, ms)
                    else e.currentTarget.value = String(frame.ms)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                />{' '}
                ms
              </p>
              <small>네 방향 공통 · 전체 {motion.frames.reduce((a, f) => a + f.ms, 0)} ms</small>
              <hr />
            </>
          )}
          {!moving && side && (
            <>
              <p>뒤집으면 물건을 든 손도 바뀝니다. 모든 동작에 함께 적용됩니다.</p>
              <button className={!mirror ? 'green' : 'soft'} disabled={!mirror} onClick={() => flip(false)}>
                직접 그린 {labels[view.dir].slice(2)} 쓰기
              </button>
              <button
                className={mirror ? 'green' : 'soft'}
                disabled={!!other.flip || mirror}
                onClick={() => (split ? flip(true) : show(true))}
              >
                {split ? labels[view.dir].slice(2) + '에 ' + labels[other.dir].slice(2) + ' 뒤집어 쓰기' : '뒤집은 그림과 비교'}
              </button>
              <hr />
            </>
          )}
          {mirror && moving && (
            <p>
              {labels[other.dir]} {title} 그림을 뒤집어 씁니다. 방향에서 바꿀 수 있습니다.
            </p>
          )}
          {!mirror && (!moving || frames) && (
            <>
              {!!item.spots?.length && (
                <button className="turnHint" onClick={() => edit(item.spots?.[0])}>
                  원 안은 바탕인지 모호해 남겼습니다.<strong>지우개로 확대 →</strong>
                </button>
              )}
            </>
          )}
          <i />
          <Recipient s={s} />
          {!moving ? (
            <button
              className="primary"
              onClick={() => {
                s.choose('walk')
                tab('move')
              }}
            >
              걷기 {missing.length ? '그리기' : '보기'} →
            </button>
          ) : missing.length && (kind !== 'attack' || attack) ? (
            <button className="primary" onClick={() => run(missing)}>
              {missing.length === 4 ? '네 방향' : '남은 ' + missing.length + '방향'} {title} 그리기
            </button>
          ) : null}
          {attack && s.sent && done === 4 && (
            <button onClick={() => send(s.attackKey(attack))}>{title}만 보내기</button>
          )}
          {moving &&
            ready &&
            [...omitted].map(([action, count]) => (
              <small key={action}>
                이번에 빠지는 동작 · {names.get(action)} {count}/4
              </small>
            ))}
        </aside>
      </div>
    )
  }
  return (
    <>
      {surface()}
      {error && <p role="alert">{error}</p>}
      {!busy &&
        Object.entries(s.notes).map(
          ([key, note]) =>
            note && (
              <p role="status" key={key}>
                {note}
              </p>
            )
        )}
      {mirrorPreview && <MirrorAttack s={s} {...mirrorPreview} close={() => previewMirror(undefined)} />}
      <dialog ref={grid} className="turnGrid" onClose={() => seeAll(false)}>
        <div className="row">
          <h3>{title} · 네 방향 비교</h3>
          {attack && <>
            <button aria-pressed={strikes} onClick={() => showStrikes(true)}>타격 컷</button>
            <button aria-pressed={!strikes} onClick={() => showStrikes(false)}>모든 컷</button>
          </>}
          <small>{strikes ? '무기가 화살표 쪽을 향하는지 확인하세요.' : '서기와 같은 손에 들었는지 확인하세요.'} 컷을 누르면 크게 봅니다.</small>
          <i />
          {job && (
            <button className="hot" onClick={() => {
              grid.current?.close()
              job.controller.abort()
              window.studio.stop()
            }}>그리기 멈추기</button>
          )}
          <button className="soft" onClick={() => grid.current?.close()}>
            닫기
          </button>
          {overview && error && <span role="alert">{error}</span>}
        </div>
        {overview && strikes && attack && (
          <div className="strikeGrid">
            {views.map(v => {
              const hit = find(drawnView(views, v))?.frames[attack.strike]
              return (
                <button key={v.dir} disabled={!hit} className={v.flip ? 'mirror' : ''}
                  onClick={() => {
                    grid.current?.close()
                    choose(v)
                    s.select(attack.strike)
                  }}>
                  <b>{labels[v.dir]} <small>{attack.strike + 1}컷 · 타격{hit && drawing(v) && ' · 다시 그리는 중'} {warnings.get(v)}</small></b>
                  {hit ? <Picture source={s.image(hit.image)!} height={512} /> : <span>{waiting(v)}</span>}
                </button>
              )
            })}
          </div>
        )}
        {overview && !strikes &&
          views.map((v) => {
            const origin = v.flip ? views[v.dir === 'e' ? 3 : 1] : v
            const action = find(origin)
            return (
              <div
                className={v.flip ? 'turnLine mirror' : 'turnLine'}
                key={v.dir}
                style={{ gridTemplateColumns: 'repeat(' + ((action?.frames.length ?? frames?.length ?? 6) + 1) + ',1fr)' }}
              >
                <div>
                  {preview && !action ? labels[v.dir] : <>
                    <Picture source={s.image(origin.image)!} height={256} />
                    {labels[v.dir]} {action && drawing(v) ? <b>다시 그리는 중</b> : '서기'}
                  </>}
                </div>
                {action?.frames.map((f, i) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      grid.current?.close()
                      choose(v)
                      s.select(i)
                    }}
                  >
                    <Picture source={s.image(f.image)!} height={256} />
                    <span>{i + 1}컷 {i === attack?.strike && <strong className="impact">타격</strong>}</span>
                  </button>
                )) ?? <small className="turnPending">{waiting(v)}</small>}
              </div>
            )
          })}
      </dialog>
      {frames ? (
        <div className="strip" inert={paint.busy}>
          <div className="row">
            <button title="이전 컷" onClick={() => pick(index - 1)}>
              <ToolIcon name="cut_prev" />
            </button>
            <button title={play ? '멈춤' : '재생'} onClick={() => animate(!play)}>
              <ToolIcon name={play ? 'stop' : 'play'} />
            </button>
            <button title="다음 컷" onClick={() => pick(index + 1)}>
              <ToolIcon name="cut_next" />
            </button>
            <b>
              {sum(index)} / {sum(frames.length)} ms
            </b>
            {directions}
            <i />
            <small>
              {index + 1}컷 · {cutName(index)} · {frame!.ms} ms
            </small>
          </div>
          <div className={mirror ? 'cells mirror' : 'cells'}>
            {frames.map((f, i) => (
              <button
                key={f.id}
                className={index === i ? 'chosen' : ''}
                style={{ flex: f.ms }}
                title={`${i + 1}컷 · ${cutName(i)} · ${f.ms} ms`}
                onClick={() => pick(i)}
              >
                <Picture source={s.image(f.image)!} height={150} />
                <span>
                  {cutName(i) === '타격' ? <strong className="impact">타격</strong> : cutName(i)}
                  {index === i && <span className="cellValue">{f.ms} ms</span>}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="turnStrip" inert={busy}>
          {moving ? (
            <small>
              방향마다 {attack ? attack.planned ?? attack.frames.length : walking ? '여덟' : '여섯'} 컷을 그립니다. {labels.s} 방향을 먼저 그리면 나머지 방향의 박자
              기준이 됩니다.
            </small>
          ) : (
            views.map((v) => (
              <button
                key={v.dir}
                className={(v.flip ? 'mirror ' : '') + (v === view ? 'green' : '')}
                onClick={() => choose(v)}
              >
                <Picture source={s.image(v.flip ? views[v.dir === 'e' ? 3 : 1].image : v.image)!} height={200} />
                <span>
                  {labels[v.dir]}
                  {v.flip ? ' · 뒤집기' : ''}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </>
  )
}
