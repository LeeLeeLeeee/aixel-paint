import { memo, useEffect, useRef, useMemo, useState } from 'react'
import { Picture, Icon } from './Draw'
import { History } from './History'
import { Running } from './Running'
import { message, png, type Session } from './session'
import { useSheet } from './jump'
import { clipped, currentCut, lengths, misalignment, landmarks } from '../core/jump'
import './motion.css'

const Image = memo(Picture)
const names = ['준비', '도약', '정점', '하강', '착지']
const limit = (x: number, max: number, min = 0) => Math.round(Math.min(max, Math.max(min, x)))
function NumberBox({
  label,
  value,
  min,
  max,
  set
}: {
  label: string
  value: number
  min: number
  max: number
  set: (v: number) => void
}) {
  return (
    <input
      key={value}
      aria-label={label}
      type="number"
      min={min}
      max={max}
      defaultValue={value}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const n = limit(Number(e.target.value) || 0, max, min)
        e.target.value = String(n)
        if (n !== value) set(n)
      }}
    />
  )
}
type Props = { s: Session; check: boolean; edit: () => void; hold: (busy: boolean) => void }
export function Motion({ s, check, edit, hold }: Props) {
  const d = s.doc,
    j = d.jump
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  async function draw(bytes?: Uint8Array) {
    wait(true)
    hold(true)
    fail('')
    try {
      await s.flush()
      const sheet =
        bytes ??
        (
          await window.studio.generate({
            text: 'Side view, jump to the right.',
            jump: { ref: await png(s.base) }
          })
        )[0]
      await useSheet(s, sheet)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
      hold(false)
    }
  }
  const request = (
    <div className="makeJump">
      {busy ? (
        <Running />
      ) : (
        <button className={j ? 'hot' : 'primary'} onClick={() => void draw()}>
          <Icon name="spark" />
          {j ? '점프 다시 그리기' : '점프 다섯 컷 그리기'}
        </button>
      )}
      <History kind="sheet" busy={busy} fail={fail} load={async (_, res) => draw(res.pictures[0])} />
      {error && <p role="alert">{error}</p>}
    </div>
  )
  if (!j)
    return (
      <div className="noJump">
        <div className="reference">
          <Image source={s.base} height={460} />
        </div>
        <div>
          <h1>오른쪽으로 점프</h1>
          <p>기준 그림을 보고 준비부터 착지까지 다섯 자세를 그립니다.</p>
          {request}
        </div>
      </div>
    )
  return <Timeline s={s} check={check} edit={edit} hold={hold} disabled={busy} request={request} />
}
function Timeline({
  s,
  check,
  edit,
  hold,
  disabled,
  request
}: Props & { disabled: boolean; request: React.ReactNode }) {
  const { doc: d } = s,
    j = d.jump!,
    { frames } = j,
    w = d.outputWidth,
    h = d.outputHeight
  const [playing, play] = useState(false),
    [repeat, loop] = useState(true),
    [onion, show] = useState(true)
  const [elapsed, seek] = useState(0),
    [error, fail] = useState(''),
    [sending, wait] = useState(false)
  const drag = useRef<{ start: number; ms: number; ratio: number; moved?: boolean }>(null)
  const mark = useRef<{ x: number; y: number; pos: [number, number]; ratio: number }>(null)
  const [work, working] = useState(false)
  const game = check || !work
  const durations = lengths(j, game)
  const sum = (end: number) => Math.round(durations.slice(0, end).reduce((a, b) => a + b, 0))
  const total = sum(5)
  const index = playing ? currentCut(durations, elapsed) : Math.max(check ? 1 : 0, s.selected)
  const f = frames[index],
    pic = s.frames[index],
    selected = sum(index)
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    let handle = 0
    function step(now: number) {
      const t = now - start
      if (!repeat && t >= total) {
        play(false)
        s.select(4)
        return
      }
      seek(t % total)
      handle = requestAnimationFrame(step)
    }
    handle = requestAnimationFrame(step)
    return () => cancelAnimationFrame(handle)
  }, [playing, repeat, total, s, game])
  function pick(n: number) {
    play(false)
    s.select(check ? ((n + 3) % 4) + 1 : (n + 5) % 5)
  }
  function change(fn: () => void) {
    s.remember()
    fn()
    s.changed()
  }
  async function send() {
    hold(true)
    wait(true)
    fail('')
    try {
      await s.flush()
      s.sent = await window.studio.send(d.revision)
      s.notify()
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      wait(false)
    }
  }
  const scale = j.scale / 100
  const screen = d.game?.screenHeight ?? 1080
  const stamp = (i: number, cls: string) => {
    const frame = frames[i]
    if (!frame) return null
    return (
      <div
        key={i}
        className={'pose ' + cls}
        style={{
          transform: 'translate(' + (-100 * frame.foot[0]) / w + '%,' + (-100 * frame.foot[1]) / h + '%)',
          aspectRatio: w + '/' + h
        }}
      >
        <Image source={s.frames[i]} height={560} />
      </div>
    )
  }
  const size = (100 * h) / screen
  const marks = useMemo(
    () =>
      s.frames.map((c) =>
        landmarks(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height, w, h)
      ),
    [s.frames, w, h]
  )
  const { ground, air } = misalignment(j, marks, w, h)
  const cropped = useMemo(
    () =>
      s.frames.flatMap((c, i) =>
        clipped(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height) ? [i] : []
      ),
    [s.frames]
  )
  const target = d.game?.name || d.game?.folderName || d.game?.gameId || '게임 미지정 · 공용 보관함'
  const clock = (
    <>
      <h3>게임에서 뛰는 시간</h3>
      <div className="row">
        <NumberBox
          label="게임에서 뛰는 시간"
          value={j.airMs}
          min={1}
          max={10000}
          set={(v) => change(() => (j.airMs = v))}
        />{' '}
        ms <small>미리 보기용</small>
      </div>
      <p>게임은 오르내리는 속도에 따라 2~4컷을 고릅니다. 여기서는 세 컷을 같은 길이로 보여 줍니다.</p>
      <p>제자리에 착지하면 마지막 컷을 {frames[4].ms} ms 보여 줍니다.</p>
    </>
  )
  return (
    <div className="motion">
      <div className="layout">
        <aside>
          <h3>
            <Icon name="pin" />
            기준 그림
            <i />
            <small>옆모습</small>
          </h3>
          <div className="reference">
            <Image source={s.base} height={230} />
          </div>
          <hr />
          <h3>
            게임 화면
            <i />
            <small>예시 배경</small>
          </h3>
          <div className="forest">
            <div
              style={{
                height: size * scale + '%',
                transform: 'translate(' + (-f.foot[0] / w) * 100 + '%,' + (1 - f.foot[1] / h) * 100 + '%)'
              }}
            >
              <Image source={pic} height={100} />
            </div>
          </div>
          <p>
            컷 높이 {Math.round(h * scale)} px
            <i />
            <small>화면의 {Math.round(size * scale)}%</small>
          </p>
          {!check && (
            <>
              <hr />
              <div inert={playing}>{request}</div>
            </>
          )}
        </aside>
        <section
          className={'lightbox' + (check ? ' inGame' : '')}
          style={{ '--size': scale, '--height': h + 'px' } as React.CSSProperties}
        >
          <div className="row">
            <b>{check ? '게임 크기 · 1:1' : '점프 · 오른쪽'}</b>
            <i />
            {!check && (
              <button aria-pressed={onion} onClick={() => show(!onion)}>
                앞뒤 겹치기
              </button>
            )}
          </div>
          <div className="groundline">
            <small>발 위치</small>
          </div>
          {!check && !playing && onion && stamp(index - 1, 'prev')}
          {!check && !playing && onion && stamp(index + 1, 'next')}
          {stamp(index, 'now')}
          {!check && !playing && (
            <button
              className="footMark"
              aria-label="발 위치 옮기기"
              onPointerDown={(e) => {
                const box = e.currentTarget.parentElement!.querySelector('.now')!.getBoundingClientRect()
                mark.current = { x: e.clientX, y: e.clientY, pos: f.foot, ratio: w / box.width }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                const a = mark.current
                if (!a) return
                const foot: [number, number] = [
                  limit(a.pos[0] + (e.clientX - a.x) * a.ratio, w - 1),
                  limit(a.pos[1] + (e.clientY - a.y) * a.ratio, h - 1)
                ]
                if (foot[0] === f.foot[0] && foot[1] === f.foot[1]) return
                if (f.foot === a.pos) s.remember()
                f.foot = foot
                s.changed()
              }}
              onLostPointerCapture={() => (mark.current = null)}
            >
              ⊕
            </button>
          )}
        </section>
        <aside inert={disabled || sending}>
          {check ? (
            <>
              <h3>게임에 보내기</h3>
              <b>{target}</b>
              <p>캐릭터 · 기준 그림과 점프 5컷</p>
              <hr />
              {clock}
              <button className="primary" onClick={send} disabled={!d.layers[0].visible}>
                {s.sent ? '고쳐 보내기' : '확정하고 보내기'}
              </button>
              {!d.layers[0].visible && <p>그리기에서 그림을 표시해 주세요.</p>}
              {error && <p role="alert">{error}</p>}
              {s.sent && (
                <p>
                  {s.sent.version}판 보냄 {s.sent.revision !== d.revision ? '· 이후 변경 있음' : ''}
                </p>
              )}
            </>
          ) : (
            <>
              <h3>
                {index + 1}번째 그림 · {names[index]}
                <i />
                <button
                  className="hot"
                  disabled={playing}
                  onClick={() => {
                    s.select(index)
                    edit()
                  }}
                >
                  컷 고치기
                </button>
              </h3>
              <div className="neighbors">
                {[index - 1, index + 1].map((n, i) => (
                  <button disabled={!frames[n]} key={i} onClick={() => pick(n)}>
                    {frames[n] ? <Image source={s.frames[n]} height={132} /> : <span />}
                    <small>{i ? '● 다음' : '● 이전'}</small>
                  </button>
                ))}
              </div>
              <div inert={playing}>
                {(!game || index === 4) && (
                  <div className="row">
                    {index === 4 ? '착지 길이' : '작업용 길이'}
                    <i />
                    <NumberBox
                      label="컷 길이"
                      min={20}
                      max={2000}
                      value={f.ms}
                      set={(v) => change(() => (f.ms = v))}
                    />
                    ms
                  </div>
                )}
                <div className="row">
                  발 위치
                  <i />
                  {(['X', 'Y'] as const).map((key, i) => (
                    <label key={key}>
                      {key}{' '}
                      <NumberBox
                        label={'발 ' + key}
                        min={0}
                        max={(i ? h : w) - 1}
                        value={f.foot[i]}
                        set={(v) => change(() => (f.foot[i] = v))}
                      />
                    </label>
                  ))}
                </div>
                <div className="row">
                  점프 전체 배율
                  <i />
                  <NumberBox
                    label="점프 전체 배율"
                    min={60}
                    max={140}
                    value={j.scale}
                    set={(v) => change(() => (j.scale = v))}
                  />
                  %
                </div>
                <hr />
                {game ? (
                  clock
                ) : (
                  <p>작업용은 준비부터 다섯 컷을 차례로 보여 줍니다. 게임에는 착지 길이만 반영됩니다.</p>
                )}
              </div>
            </>
          )}
          {!!cropped.length && (
            <p className="warn">
              {cropped.map((i) => names[i]).join(', ')} 그림이 칸 끝에서 잘렸습니다. 컷을 고치거나 점프를 다시 그려
              주세요.
            </p>
          )}
          {ground && <p className="warn">준비와 착지의 발이 어긋납니다. 발 위치를 맞춰 주세요.</p>}
          {!!air.length && (
            <p className="warn">
              {air.map((i) => names[i]).join('·')}에서 몸이 좌우로 튑니다. 앞뒤를 겹쳐 확인하세요.
            </p>
          )}
        </aside>
      </div>
      <div className="strip" inert={disabled || sending}>
        <div className="row">
          <button title="이전 컷" onClick={() => pick(index - 1)}>
            ◁
          </button>
          <button
            title={playing ? '멈춤' : '재생'}
            onClick={() => {
              if (playing) pick(index)
              else {
                seek(0)
                play(true)
              }
            }}
          >
            {playing ? 'Ⅱ' : '▶'}
          </button>
          <button title="다음 컷" onClick={() => pick(index + 1)}>
            ▷
          </button>
          <b>
            {playing ? Math.floor(elapsed) : selected} / {total} ms
          </b>
          <button aria-pressed={repeat} onClick={() => loop(!repeat)}>
            반복
          </button>
          {!check && (
            <select
              aria-label="재생 방식"
              value={game ? 'game' : 'work'}
              onChange={(e) => {
                pick(index)
                working(e.target.value === 'work')
              }}
            >
              <option value="game">게임 미리 보기</option>
              <option value="work">작업용 재생</option>
            </select>
          )}
          <i />
          {!check && <small>착지 컷의 오른쪽 끝을 끌어 길이 조절</small>}
        </div>
        <div className="cells">
          {frames.map((frame, i) => (
            <button
              key={frame.id}
              className={i === index ? 'chosen' : ''}
              disabled={check && i === 0}
              style={{ flex: durations[i] || 110 }}
              onClick={() => pick(i)}
            >
              <Image source={s.frames[i]} height={150} />
              <span>
                {names[i]}
                <br />
                {game && i < 4 ? (i === 0 ? '게임에서 생략' : '속도에 따라') : frame.ms + ' ms'}
              </span>
              {!check && i === 4 && (
                <em
                  title={i + 1 + '컷 길이 조절'}
                  onPointerDown={(e) => {
                    pick(i)
                    drag.current = {
                      start: e.clientX,
                      ms: frame.ms,
                      ratio: total / e.currentTarget.parentElement!.parentElement!.clientWidth
                    }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    const a = drag.current
                    if (!a) return
                    const ms = limit(a.ms + (e.clientX - a.start) * a.ratio, 2000, 20)
                    if (ms === frame.ms) return
                    if (!a.moved) s.remember()
                    a.moved = true
                    frame.ms = ms
                    s.changed()
                  }}
                  onLostPointerCapture={() => (drag.current = null)}
                />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
