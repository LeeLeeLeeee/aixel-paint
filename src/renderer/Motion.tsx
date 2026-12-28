import { Recipient } from './Recipient'
import { createPortal } from 'react-dom'
import { Attacks, addAttack } from './Attacks'
import { motionName } from '../shared/model'
import { confirmHeights } from './heightCheck'
import { useCutPaint } from './CutPaint'
import { scaledStride, walkTimes } from '../core/walk'
import { edges } from '../core/repair'
import { repair } from './repair'
import type { ArtResult } from '../shared/model'
import { useBatch } from './Batch'
import { memo, useEffect, useRef, useMemo, useState } from 'react'
import { ToolIcon } from './common/ToolIcon'
import { Picture } from './Draw'
import { History } from './History'
import { Running } from './Running'
import { canvas, message, png, type Session } from './session'
import { footLimit, motionKind, motionNames } from '../shared/model'
import { originalPixels, readSheet, walkRepair, type Sheet } from './jump'
import { clipped, currentCut, lengths, misalignment, landmarks } from '../core/jump'
import { silhouette, standingHeight, alignment as align, sizeCuts } from '../core/standing'
import './motion.css'

const Image = memo(Picture)
// An edit always makes a new canvas, so a measured one never changes.
const bodies = new WeakMap<HTMLCanvasElement, number | undefined>()
const names = ['준비', '도약', '정점', '하강', '착지']
const limit = (x: number, max: number, min = 0) => Math.round(Math.min(max, Math.max(min, x)))
function Outline({ base, foot, w, h }: { base: HTMLCanvasElement; foot: [number, number]; w: number; h: number }) {
  const outline = useMemo(() => {
    const c = canvas(Math.round((560 * base.width) / base.height), 560)
    const ctx = c.getContext('2d')!
    for (const [x, y] of [
      [0, 4],
      [4, 0],
      [0, -4],
      [-4, 0]
    ])
      ctx.drawImage(base, x, y, c.width, c.height)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(base, 0, 0, c.width, c.height)
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent')
    ctx.fillRect(0, 0, c.width, c.height)
    return c
  }, [base])
  return (
    <div
      className="pose outline"
      style={{
        aspectRatio: w + '/' + h,
        transform: 'translate(' + (-100 * foot[0]) / w + '%,' + (-100 * foot[1]) / h + '%)'
      }}
    >
      <Image source={outline} />
    </div>
  )
}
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
type Props = { slot: HTMLDivElement | null; s: Session; check: boolean; hold: (busy: boolean) => void }
export function Motion({ slot, s, check, hold }: Props) {
  const d = s.doc,
    j = s.motion,
    walk = s.active === 'walk',
    label = motionNames[s.active]
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const [movement, setMovement] = useState('')
  const [proposal, propose] = useState<Sheet>()
  const stopped = useRef(false)
  const prompts = {
    walk: movement.trim() || 'Move to the right in the way natural to this character.',
    jump: 'Side view, jump to the right.',
    attack: s.attack?.text?.trim() || 'Attack using the existing equipment or natural anatomy of this character.',
    hit: '오른쪽을 향한 채 앞에서 툭 맞아 움찔한다.',
    defeat: '맥없이 풀썩 쓰러진다.'
  }
  async function draw(bytes?: Uint8Array) {
    let staged = false
    stopped.current = false
    wait(true)
    hold(true)
    fail('')
    try {
      if (!s.doc.revision) s.changed()
      await s.flush()
      let sheet = bytes
      if (!sheet) {
        const ref = await png(s.bottomBase)
        if (stopped.current) throw Error('그리기를 멈췄습니다.')
        const a = s.attack
        const start = s.startingCut
        const motion = { kind: s.active, ref, ...(a && {
          count: a.planned ?? a.frames.length, strike: a.strike,
          start: start ? await png(s.image(start.image)!) : undefined
        }) }
        sheet = (await window.studio.generate({ text: prompts[s.active], motion }))[0]
      }
      const next = await readSheet(s, sheet, movement)
      if (!j) return s.setSheet(next.motion, next.frames, next.ground)
      propose(next)
      staged = true
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
      hold(staged)
    }
  }
  const request = (
    <div className="makeJump">
      {walk && !busy && (
        <input
          aria-label="이동 방법"
          placeholder="예) 통통 튀듯 걷기"
          maxLength={180}
          value={movement}
          onChange={(e) => setMovement(e.target.value)}
        />
      )}
      {s.attack && !busy && (
        <textarea
          rows={2}
          aria-label="공격 방법"
          placeholder="예) 가방을 휘두르기"
          maxLength={180}
          value={s.attack?.text ?? ''}
          onChange={(e) => {
            const a = s.attack
            if (!a) return
            a.text = e.target.value
            a.name ??= motionName(a)
            s.changed()
          }}
        />
      )}
      {busy ? (
        <Running
          onStop={() => {
            stopped.current = true
          }}
        />
      ) : (
        <button className={j ? 'hot' : 'primary'} onClick={() => void draw()}>
          <ToolIcon name="wand" />
          {s.attack ? s.startingCut ? '이어서 그리기' : j ? '공격 다시 그리기' : '공격 그리기'
            : label + (j ? ' 다시 그리기' : walk ? ' 여덟 컷 그리기' : s.active === 'jump' ? ' 다섯 컷 그리기' : ' 여섯 컷 그리기')}
        </button>
      )}
      <History
        kind="sheet"
        cells={s.attack?.planned ?? s.attack?.frames.length}
        motion={s.active}
        key={s.active}
        busy={busy}
        fail={fail}
        load={async (_, res) => draw(res.pictures[0])}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  )
  const actions = (
    <div className="actions">
      {motionKind.options.map((key) =>
        check && !d.motions.some((m) => m.kind === key && m.frames.length) ? null : (
          <button key={key} disabled={busy} aria-pressed={s.active === key} onClick={() => {
            if (key !== 'attack') return s.choose(key)
            if (!s.attacks.length) return addAttack(s)
            s.choose(key, check ? s.attacks.find(m => m.frames.length)?.id : undefined)
          }}>
            {!d.motions.some((m) => m.kind === key) && s.active !== key ? '＋ ' : ''}
            {motionNames[key]}{key === 'attack' && s.attacks.length > 1 && ' ' + s.attacks.length}
          </button>
        )
      )}
    </div>
  )
  if (!j)
    return (
      <div className="noJump">
        <div className="reference">
          <Image source={s.base} height={460} />
        </div>
        <div>
          {actions}
          {s.attack ? <div className="draftAttack">{busy ? request : <Attacks key={s.attack.id} s={s} request={request}/>}</div> : <>
          {s.active === 'attack' ? <button className="primary" onClick={() => addAttack(s)}>＋ 공격 추가</button> : <>
          <h1>
            {walk || s.active === 'jump' ? '오른쪽으로 ' : ''}
            {label}
          </h1>
          <p>
            {walk
              ? '이동 방법을 비워 두면 몸에 맞춰 여덟 자세를 그립니다.'
              : s.active === 'jump'
                ? '기준 그림을 보고 준비부터 착지까지 다섯 자세를 그립니다.'
                : s.active === 'hit'
                    ? '앞에서 맞고 움찔한 뒤 제자리로 돌아옵니다.'
                    : '비틀거리다가 옆으로 쓰러집니다.'}
          </p>
          {request}
          </>}
          </>}
        </div>
      </div>
    )
  return (
    <Timeline
      slot={slot}
      key={j.id}
      proposal={proposal}
      propose={propose}
      finish={() => {
        propose(undefined)
        hold(false)
      }}
      actions={actions}
      s={s}
      check={check}
      hold={hold}
      disabled={busy}
      request={request}
    />
  )
}
function Timeline({
  slot,
  propose,
  proposal,
  finish,
  actions,
  s,
  check,
  hold,
  disabled: drawing,
  request
}: Props & {
  propose: (sheet: Sheet) => void
  proposal?: Sheet
  finish: () => void
  actions: React.ReactNode
  disabled: boolean
  request: React.ReactNode
}) {
  const { doc: d } = s,
    j = s.motion!,
    walk = j.kind === 'walk' ? j : undefined,
    jump = j.kind === 'jump',
    combat = !walk && !jump,
    namesForMotion = walk
      ? ['디딤', '낮춤', '모음', '들기', '반대 디딤', '낮춤', '모음', '들기']
      : jump
        ? names
        : j.kind === 'attack'
          ? j.frames.map((_, i) => (i === j.strike ? '타격' : i < j.strike ? '준비' : '거두기'))
          : j.kind === 'hit'
            ? ['움찔', '밀림', '반동', '버팀', '회복', '복귀']
            : ['움찔', '휘청', '주저앉기', '기울기', '넘어짐', '끝'],
    label = motionName(j),
    w = d.outputWidth,
    h = d.outputHeight
  const [tool, setTool] = useState<'cut' | 'ref' | 'ask'>('cut')
  const [playing, play] = useState(false),
    [repeat, loop] = useState(true)
  const [elapsed, seek] = useState(0),
    [error, fail] = useState(''),
    [sending, wait] = useState(false)
  const drag = useRef<{ start: number; ms: number; ratio: number; moved?: boolean }>(null)
  const mark = useRef<{ x: number; y: number; pos: [number, number]; ratio: number }>(null)
  const [work, working] = useState(false)
  const batch = useBatch(s, hold, propose)
  const [repairing, repairingNow] = useState(false)
  const stopRepair = useRef(false)
  const game = check || !work
  const [previous, keep] = useState<number[]>([])
  const offered = proposal?.motion.frames.flatMap((f, i) => (f.image === j.frames[i].image ? [] : [i])) ?? []
  const accept = (i: number) => offered.includes(i) && !previous.includes(i)
  const count = offered.filter(accept).length
  const images = s.frames.map((c, i) => (proposal && accept(i) ? proposal.frames[i] : c))
  const frames = j.frames.map((f, i) => (proposal && accept(i) ? proposal.motion.frames[i] : f))
  function close(apply: boolean) {
    if (proposal && apply && count) {
      const mixed = structuredClone(proposal.motion)
      j.frames.forEach((f, i) => {
        if (!accept(i)) mixed.frames[i] = f
      })
      s.setSheet(mixed, images, proposal.ground)
      s.select(index)
    }
    play(false)
    keep([])
    finish()
  }
  const stabilize = useMemo(
    () => (!proposal && walk ? walkRepair(s, walk) : undefined),
    [s, s.pictureRevision, walk, proposal]
  )
  const strides = walk?.frames.map((f, i) => {
    const stride = proposal?.motion.kind === 'walk' && accept(i) ? proposal.motion.frames[i].stride : f.stride
    return scaledStride(stride, j.scale)
  })
  const distance = strides?.reduce((a, b) => a + b, 0) ?? 0
  const durations = 'airMs' in j ? lengths(j, game) : strides ? walkTimes(strides) : frames.map((f) => f.ms)
  const skip = check && jump
  const sum = (end: number) => Math.round(durations.slice(0, end).reduce((a, b) => a + b, 0))
  const total = sum(frames.length)
  const index = playing ? currentCut(durations, elapsed) : Math.max(skip ? 1 : 0, s.selected)
  const f = frames[index],
    pic = images[index],
    selected = sum(index)
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    let handle = 0
    function step(now: number) {
      const t = now - start
      if (!repeat && t >= total) {
        play(false)
        s.select(frames.length - 1)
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
    s.select(skip ? ((n + 3) % 4) + 1 : (n + frames.length) % frames.length)
  }
  function change(fn: () => void) {
    s.remember()
    fn()
    s.changed()
  }
  const missing = useMemo(() => check ? s.attacks.filter(m => !m.frames.length || m.frames.some(f => {
    const c = s.image(f.image)!
    return !c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 2)
  })) : [], [s, check, s.pictureRevision])
  const included = d.motions.filter(m => m.kind !== 'attack' || !missing.includes(m))
  async function send(only?: string) {
    if (!confirmHeights(s, included.filter(m => !only || m.id === only))) return
    hold(true)
    wait(true)
    fail('')
    try {
      await s.flush()
      await s.send(only)
      s.notify()
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      wait(false)
    }
  }
  const paint = useCutPaint(
    s,
    hold,
    !playing && !drawing && !repairing && !check && !proposal && !batch.active && !sending
  )
  const disabled = drawing || repairing || paint.busy
  const scale = j.scale / 100
  const screen = s.receiver?.screenHeight ?? 1080
  const sendHeight = s.destination?.height ?? h
  function position(i: number, floor = 0) {
    const { foot, pad } = frames[i]
    const x = ((foot[0] * d.width) / w + (pad?.left ?? 0)) / images[i].width
    const y = ((foot[1] * d.height) / h + (pad?.top ?? 0)) / images[i].height
    return 'translate(' + -100 * x + '%,' + 100 * (floor - y) + '%)'
  }
  const stamp = (i: number, cls: string) => {
    if (walk) i = (i + frames.length) % frames.length
    const frame = frames[i]
    if (!frame) return null
    return (
      <div
        key={i}
        className={'pose ' + cls}
        style={
          {
            transform: position(i),
            '--size': (scale * images[i].height) / d.height,
            aspectRatio: images[i].width + '/' + images[i].height
          } as React.CSSProperties
        }
      >
        <Image source={images[i]} height={560} />
      </div>
    )
  }
  const size = (100 * sendHeight) / screen
  const imageIds = frames.map((f) => f.image).join()
  const marks = useMemo(
    () => (!jump ? [] : images.map((c, i) => landmarks(originalPixels(c, d, frames[i].pad), d.width, d.height, w, h))),
    [imageIds, w, h, jump]
  )
  const { ground, air } = 'airMs' in j ? misalignment(j, marks, w, h) : { ground: false, air: [] }
  const cropped = useMemo(
    () =>
      images.flatMap((image, i) => {
        // Mending redraws the bottom layer, so a star touching the edge is not a cut to mend.
        const c = proposal && accept(i) ? image : s.bottom(j.frames[i])
        const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        const cut = frames[i].pad
          ? Object.values(edges(data, c.width, c.height)).some(Boolean)
          : clipped(data, c.width, c.height)
        return cut ? [i] : []
      }),
    [imageIds]
  ).filter((i) => !s.ignored.has(frames[i].image))
  const pair = useMemo(() => {
    if (!proposal) return
    const pics = [s.frames[index], proposal.frames[index]]
    const pivots = [j.frames[index], proposal.motion.frames[index]].map((f) => ({
      x: Math.round((f.foot[0] * d.width) / w) + (f.pad?.left ?? 0),
      y: Math.round((f.foot[1] * d.height) / h) + (f.pad?.top ?? 0)
    }))
    const x = Math.max(...pivots.map((a) => a.x)),
      y = Math.max(...pivots.map((a) => a.y))
    const width = x + Math.max(...pics.map((c, i) => c.width - pivots[i].x))
    const height = y + Math.max(...pics.map((c, i) => c.height - pivots[i].y))
    return pics.map((c, i) => {
      if (c.width === width && c.height === height) return c
      const out = canvas(width, height)
      out.getContext('2d')!.drawImage(c, x - pivots[i].x, y - pivots[i].y)
      return out
    })
  }, [proposal, index])
  const broken = cropped.includes(index) ? index : cropped[0]
  async function extend(archive?: ArtResult) {
    pick(broken)
    stopRepair.current = false
    hold(true)
    repairingNow(true)
    fail('')
    try {
      const sheet = await repair(s, broken, () => stopRepair.current, archive)
      propose(sheet)
    } catch (e) {
      fail(message(e))
      hold(false)
    } finally {
      repairingNow(false)
    }
  }
  const measurements = useMemo(() => {
    if (check || proposal) return
    const measure = (c: HTMLCanvasElement, i?: number) => {
      const data = originalPixels(c, d, i === undefined ? undefined : frames[i].pad)
      // Include what was drawn in the added space, or a mended hat still counts as missing height.
      const full = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      return {
        shape: silhouette(full, c.width, (h * c.height) / d.height),
        mark: landmarks(data, d.width, d.height, w, h)
      }
    }
    return {
      base: measure(s.bottomBase),
      poses: images.map((_, i) => (sizeCuts(j).includes(i) ? measure(s.bottom(j.frames[i]), i) : undefined))
    }
  }, [check, proposal, j.kind, imageIds, s.bottomBase, h, w])
  const fit =
    measurements && standingHeight(j.kind, j.scale, measurements.base.shape, (i) => measurements.poses[i]!.shape, sizeCuts(j))
  const alignment =
    !jump && measurements?.base.mark &&
    d.ground &&
    align(d.motions.filter(m=>m.frames.length), j, w, measurements.base.shape.height, d.ground[0], measurements.base.mark, (m, i) => {
      if (m.id === j.id) return measurements.poses[i]?.mark?.body
      const c = s.bottom(m.frames[i])
      if (!bodies.has(c)) {
        const data = originalPixels(c, d, m.frames[i].pad)
        bodies.set(c, landmarks(data, d.width, d.height, w, h)?.body)
      }
      return bodies.get(c)
    })

  const panel = repairing ? (
    <Running
      onStop={() => {
        stopRepair.current = true
      }}
    />
  ) : (
    batch.panel
  )
  const side = panel || proposal ? 'cut' : drawing ? 'ask' : tool
  useEffect(() => setTool('cut'), [check, proposal])
  function togglePlayback() {
    if (playing) return pick(index)
    seek(0)
    play(true)
  }
  useEffect(() => {
    if (disabled || sending || batch.active) return
    function key(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || mark.current || drag.current) return
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,dialog')) return
      if (e.code === 'Space' && e.target instanceof HTMLElement && e.target.closest('button,summary')) return
      if (e.key === 'ArrowLeft') pick(index - 1)
      else if (e.key === 'ArrowRight') pick(index + 1)
      else if (e.code === 'Space' && !e.repeat) togglePlayback()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const fixes = (stabilize || fit || alignment) && (
    <div className="fixes">
      <h3>
        <ToolIcon name="alert" size={16} />
        고칠 것
      </h3>
      {stabilize && (
        <div className="row">
          위치·박자 튐<i />
          <button
            title="컷 위치와 박자를 함께 맞춥니다."
            onClick={() => {
              play(false)
              stabilize()
            }}
          >
            흔들림 잡기
          </button>
        </div>
      )}
      {fit && (
        <div className="row">
          키 {fit.current} px · 기준 {fit.base} px
          <i />
          <button
            className="fitHeight"
            title={`${fit.cuts.join('·')}컷 기준으로 ${fit.after} px (${fit.target}%)로 맞춥니다.`}
            onClick={() => change(() => (j.scale = fit.target))}
          >
            키 맞추기
          </button>
        </div>
      )}
      {alignment && (
        <>
          <div className="row">
            서기보다 {alignment.pixels < 0 ? '왼쪽' : '오른쪽'} {Math.abs(alignment.pixels)}px
            <i />
            <button
              className="alignBody"
              disabled={playing}
              onClick={() =>
                change(() => {
                  if (alignment.ground !== undefined) {
                    d.ground = [alignment.ground, d.ground![1]]
                    return
                  }
                  for (const frame of j.frames) frame.foot[0] += alignment.shift
                })
              }
            >
              {alignment.ground !== undefined ? '기준 발' : '동작 전체'} 맞추기
            </button>
          </div>
          {'others' in alignment && !!alignment.others.length && (
            <small>{alignment.others.map((k) => motionNames[k]).join('·')}도 이어서 확인</small>
          )}
        </>
      )}
    </div>
  )
  const clock =
    j.kind !== 'jump' && j.kind !== 'walk' ? (
      <>
        {check && j.kind === 'attack' && <b className="strike">타격 컷 · {j.strike + 1}번째</b>}
        <div className="row">
          그림 전체 <b>{total} ms</b>
          {j.kind === 'attack' && <><i />다시 공격까지 약 <b>{Math.max(600, total + 180)} ms</b></>}
        </div>
        {j.kind === 'attack' && (
          <>
            <small>기본 스킬 기준으로 타격 정지와 설정에 따라 달라집니다.</small>
            {check && s.sent && (
              <p>타격 컷을 옮겼다면 게임의 기존 스킬도 고쳐 주세요.</p>
            )}
          </>
        )}
      </>
    ) : j.kind === 'walk' ? (
      <>
        <div
          className="row"
          title="1초에 한 바퀴입니다. 게임에서는 이동 속도에 따라 재생 속도가 달라집니다. 게임의 이동 속도는 바뀌지 않습니다."
        >
          걸음에 맞는 속도
          <i />
          {distance} px/초
        </div>
      </>
    ) : (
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
        <p>점프 높이는 게임에서 정합니다.</p>
        <p>게임은 오르내리는 속도에 따라 2~4컷을 고릅니다. 여기서는 세 컷을 같은 길이로 보여 줍니다.</p>
        <p>제자리에 착지하면 마지막 컷을 {frames[4].ms} ms 보여 줍니다.</p>
      </>
    )
  const attackPanel = s.attack && side !== 'ask'
  function cutInspector(cut: React.ReactNode) {
    if (!attackPanel) return cut
    if (drawing) return <><div inert={playing}>{request}<hr /></div>{cut}</>
    return (
      <div inert={playing}>
        <Attacks key={j.id} s={s} request={<>{clock}{request}</>}>
          {cut}
        </Attacks>
      </div>
    )
  }
  function surface() {
    if (paint.editor) return paint.editor
    return (
      <div className="layout">
        <div className="rail" inert={disabled || sending || batch.active || !!proposal}>
          <button aria-pressed={side === 'cut'} onClick={() => setTool('cut')}>
            <ToolIcon name="gear" />
            {check ? '보내기' : '컷 속성'}
          </button>
          {!check && (
            <>
              {paint.buttons}
              <button disabled={playing} title="여러 컷 고치기" onClick={batch.start}>
                <ToolIcon name="stack" />
                여러 컷
              </button>
            </>
          )}
          <button aria-pressed={side === 'ref'} title="기준 그림과 게임 화면 보기" onClick={() => setTool('ref')}>
            <ToolIcon name="image" />
            기준 그림
          </button>
          {!check && (
            <button aria-pressed={side === 'ask'} onClick={() => setTool('ask')}>
              <ToolIcon name="wand" />
              동작 부탁
            </button>
          )}
        </div>
        <aside hidden={side !== 'ref'}>
          <h3>
            <ToolIcon name="pivot" />
            기준 그림
            <i />
            <small>옆모습</small>
          </h3>
          <div className="reference">
            <div className="baseFoot" style={{ aspectRatio: w + '/' + h }}>
              <Image source={s.base} height={230} />
              {!check && !batch.active && !proposal && !disabled && d.ground && (
                <button
                  className="footMark"
                  aria-label="기준 그림 발 위치 옮기기"
                  title="서 있을 때의 발 위치를 끌어 맞춥니다."
                  style={{ left: (d.ground[0] * 100) / w + '%', top: (d.ground[1] * 100) / h + '%' }}
                  onPointerDown={(e) => {
                    mark.current = {
                      x: e.clientX,
                      y: e.clientY,
                      pos: d.ground!,
                      ratio: w / e.currentTarget.parentElement!.getBoundingClientRect().width
                    }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    const a = mark.current
                    if (!a || !d.ground) return
                    const x = limit(a.pos[0] + (e.clientX - a.x) * a.ratio, w - 1),
                      y = limit(a.pos[1] + (e.clientY - a.y) * a.ratio, h - 1)
                    if (x === d.ground[0] && y === d.ground[1]) return
                    if (d.ground === a.pos) s.remember()
                    d.ground = [x, y]
                    s.changed()
                  }}
                  onLostPointerCapture={() => (mark.current = null)}
                >
                  ⊕
                </button>
              )}
            </div>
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
                height: (size * scale * pic.height) / d.height + '%',
                transform: position(index, 1)
              }}
            >
              <Image source={pic} height={100} />
            </div>
          </div>
          <p>
            컷 높이 {Math.round(sendHeight * scale)} px
            <i />
            <small>화면의 {Math.round(size * scale)}%</small>
          </p>
        </aside>
        <aside hidden={side !== 'ask'} inert={playing}>
          <h3>{label} 부탁</h3>
          {(!s.attack || side === 'ask') && request}
        </aside>
        {batch.center ??
          (proposal && !playing ? (
            <section className="compareCuts">
              <h3>
                {label} · {index + 1}번째 그림 · {namesForMotion[index]}
              </h3>
              {offered.includes(index) ? (
                [false, true].map((next) => (
                  <button
                    key={String(next)}
                    aria-pressed={accept(index) === next}
                    onClick={() =>
                      keep(next ? previous.filter((i) => i !== index) : [...previous.filter((i) => i !== index), index])
                    }
                  >
                    <Image source={pair![Number(next)]} height={520} />
                    <b>
                      {accept(index) === next ? '✓ ' : ''}
                      {next ? '새 그림' : '이전 그림'}
                    </b>
                  </button>
                ))
              ) : (
                <div>
                  <Image source={s.frames[index]} height={520} />
                  <b>그대로 둔 컷</b>
                </div>
              )}
            </section>
          ) : (
            <section
              inert={disabled || !!proposal}
              className={'lightbox' + (check ? ' inGame' : '')}
              style={{ '--size': scale, '--height': (check ? sendHeight : h) + 'px' } as React.CSSProperties}
            >
              <div className="row">
                {!proposal && actions}
                <b>{proposal ? '고른 그림 재생 중' : check ? '게임 크기 · 1:1' : '오른쪽'}</b>
                <i />
              </div>
              <div className="groundline">
                <small>발 위치</small>
              </div>
              {!check && !playing && paint.onion && stamp(index - 1, 'prev')}
              {!check && !playing && paint.onion && stamp(index + 1, 'next')}
              {!playing && (fit || alignment) && d.ground && <Outline base={s.bottomBase} foot={d.ground} w={w} h={h} />}
              {stamp(index, 'now')}
              {!check && !playing && (
                <button
                  className="footMark"
                  aria-label="발 위치 옮기기"
                  onPointerDown={(e) => {
                    const box = e.currentTarget.parentElement!.querySelector('.now')!.getBoundingClientRect()
                    mark.current = {
                      x: e.clientX,
                      y: e.clientY,
                      pos: f.foot,
                      ratio: (w * pic.width) / d.width / box.width
                    }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    const a = mark.current
                    if (!a) return
                    const foot: [number, number] = [
                      limit(a.pos[0] + (e.clientX - a.x) * a.ratio, footLimit(d, f.pad)[0]),
                      limit(a.pos[1] + (e.clientY - a.y) * a.ratio, footLimit(d, f.pad)[1])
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
          ))}
        <aside
          hidden={side !== 'cut'}
          className={batch.active ? 'pickPanel batchPanel' : proposal ? 'pickPanel' : ''}
          inert={(disabled && !repairing) || sending}
        >
          {panel ??
            (proposal ? (
              <>
                <h3>컷마다 그림 고르기</h3>
                <p>아래에서 컷을 누르고 남길 그림을 고르세요. 재생하면 고른 그림이 이어집니다.</p>
                <div className="row">
                  <button onClick={() => keep(offered)}>모두 이전</button>
                  <button onClick={() => keep([])}>모두 새 그림</button>
                </div>
                <hr />
                <b>
                  새 그림 {count}컷 · 이전 그림 {frames.length - count}컷
                </b>
                <i />
                <button className="primary" disabled={!count} onClick={() => close(true)}>
                  고른 그림 적용
                </button>
                <button onClick={() => close(false)}>취소</button>
              </>
            ) : check ? (
              <>
                <h3>게임에 보내기</h3>
                <Recipient s={s} />
                <p>
                  캐릭터 · 기준 그림
                  {included.map((m) => ' · ' + motionName(m) + ' ' + m.frames.length + '컷')}
                </p>
                {s.attack && <Attacks s={s} check/>}
                {!!missing.length && <p className="warn">이번에 빠짐 · {missing.map(motionName).join(', ')} (빈 컷 있음)</p>}
                {s.sent && <p>전에 보낸 공격은 ‘게임에서도 빼기’를 골라야 빠집니다.</p>}
                <hr />
                {fixes}
                {clock}
                {slot && createPortal(
                  <button className="primary" onClick={()=>send()} disabled={disabled || sending || !d.layers[0].visible || !included.length}>
                    {s.sent ? '고쳐 보내기' : '확정하고 보내기'}
                  </button>,
                  slot
                )}
                {s.sent && s.attack && included.includes(j) && <button disabled={!d.layers[0].visible} onClick={()=>send(j.id)}>{label}만 보내기</button>}
                {!d.layers[0].visible && <p>그리기에서 그림을 표시해 주세요.</p>}
                {error && <p role="alert">{error}</p>}
                {s.sent && (
                  <p>
                    {s.sent.version}판 보냄 {s.sent.revision !== d.revision ? '· 이후 변경 있음' : ''}
                  </p>
                )}
              </>
            ) : (
              cutInspector(<>
                <h3>
                  {index + 1}번째 그림 · {namesForMotion[index]}
                  <i />
                  <small>{Math.round(durations[index])} ms</small>
                </h3>
                {!s.attack && <div className="neighbors">
                  {[index - 1, index + 1]
                    .map((n) => (walk ? (n + 8) % 8 : n))
                    .map((n, i) => (
                      <button disabled={!frames[n]} key={i} onClick={() => pick(n)}>
                        {frames[n] ? <Image source={s.frames[n]} height={132} /> : <span />}
                        <small>{i ? '다음' : '이전'}</small>
                      </button>
                    ))}
                </div>}
                <div inert={playing}>
                  {walk && (
                    <div className="row">
                      이동 거리
                      <i />
                      <NumberBox
                        label="이동 거리"
                        min={1}
                        max={4096}
                        value={walk.frames[index].stride}
                        set={(v) => change(() => (walk.frames[index].stride = v))}
                      />
                      px
                    </div>
                  )}
                  {!walk && (combat || !game || index === 4) && (
                    <div className="row">
                      {combat ? '컷 길이' : index === 4 ? '착지 길이' : '작업용 길이'}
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
                          max={footLimit(d, f.pad)[i]}
                          value={f.foot[i]}
                          set={(v) => change(() => (f.foot[i] = v))}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="row">
                    {label} 전체 배율
                    <i />
                    <NumberBox
                      label={label + ' 전체 배율'}
                      min={60}
                      max={140}
                      value={j.scale}
                      set={(v) => change(() => (j.scale = v))}
                    />
                    %
                  </div>
                  {fixes}
                  <hr />
                  {attackPanel && !drawing ? null : game ? (
                    clock
                  ) : (
                    <p>작업용은 준비부터 다섯 컷을 차례로 보여 줍니다. 게임에는 착지 길이만 반영됩니다.</p>
                  )}
                </div>
              </>)
            ))}
          {!batch.active && !!cropped.length && (
            <div className="warn">
              {cropped.map((i) => i + 1 + '번째 ' + namesForMotion[i]).join(', ')} 그림이 칸 끝에 닿았습니다.
              {!proposal && !check && !repairing && (
                <>
                  <button className="green" disabled={playing} onClick={() => void extend()}>
                    {cropped.length > 1 && broken + 1 + '번째 · '}여백을 늘려 이어 그리기
                  </button>
                  <button
                    disabled={playing}
                    onClick={() => {
                      s.ignored.add(frames[broken].image)
                      s.notify()
                    }}
                  >
                    이 컷은 그대로 두기
                  </button>
                  <History
                    kind="edit"
                    cut={j.id}
                    repair={frames[broken].id}
                    busy={disabled}
                    load={(_, result) => extend(result)}
                    fail={fail}
                  />
                  {error && <p role="alert">{error}</p>}
                </>
              )}
            </div>
          )}
          {!batch.active && ground && <p className="warn">준비와 착지의 발이 어긋납니다. 발 위치를 맞춰 주세요.</p>}
          {!batch.active && !!air.length && (
            <p className="warn">{air.map((i) => names[i]).join('·')}에서 몸이 좌우로 튑니다. 앞뒤를 겹쳐 확인하세요.</p>
          )}
        </aside>
      </div>
    )
  }
  return (
    <div className="motion">
      {surface()}
      <div className="strip" inert={disabled || sending || batch.busy}>
        <div className="row">
          {batch.active ? (
            <b>{batch.marked.size}컷 선택 · 고칠 컷을 눌러 주세요</b>
          ) : (
            <>
              <button title="이전 컷" onClick={() => pick(index - 1)}>
                <ToolIcon name="cut_prev" />
              </button>
              <button title={playing ? '멈춤' : '재생'} onClick={togglePlayback}>
                <ToolIcon name={playing ? 'stop' : 'play'} />
              </button>
              <button title="다음 컷" onClick={() => pick(index + 1)}>
                <ToolIcon name="cut_next" />
              </button>
              <b>
                {playing ? Math.floor(elapsed) : selected} / {total} ms
              </b>
              <button aria-pressed={repeat} onClick={() => loop(!repeat)}>
                반복
              </button>
              {!check && jump && (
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
              {proposal ? (
                <small>비교할 컷을 고르세요</small>
              ) : walk ? (
                <small>
                  {index + 1}컷 · {namesForMotion[index]} · {Math.round(durations[index])} ms · 이동 {strides![index]}{' '}
                  px
                </small>
              ) : (
                !check && <small>{combat ? '각 컷' : '착지 컷'}의 오른쪽 끝을 끌어 길이 조절</small>
              )}
            </>
          )}
        </div>
        <div className="cells">
          {frames.map((frame, i) => (
            <button
              key={frame.id}
              className={i === index ? 'chosen' : ''}
              disabled={skip && i === 0}
              title={`${i + 1}컷 · ${namesForMotion[i]} · ${Math.round(durations[i])} ms${strides ? ' · ' + strides[i] + ' px' : ''}`}
              style={{ flex: batch.active || proposal ? 1 : durations[i] || 110 }}
              onClick={() => pick(i)}
            >
              <Image source={images[i]} height={150} />
              <span>
                {j.kind === 'attack' && i === j.strike ? <strong className="impact">타격</strong> : namesForMotion[i]}
                <span className="cellValue">
                  {batch.active ? (
                    batch.marked.has(i) ? (
                      <strong>선택함</strong>
                    ) : (
                      ''
                    )
                  ) : proposal ? (
                    accept(i) ? (
                      <strong>새 그림</strong>
                    ) : (
                      '이전 그림'
                    )
                  ) : i !== index ? null : strides ? (
                    Math.round(durations[i]) + ' ms'
                  ) : jump && game && i < 4 ? (
                    i === 0 ? (
                      '게임에서 생략'
                    ) : (
                      '속도에 따라'
                    )
                  ) : (
                    frame.ms + ' ms'
                  )}
                </span>
              </span>
              {!batch.active && !proposal && !walk && !check && (combat || i === 4) && (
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
      {!paint.editor && (
        <div className="status">
          {!batch.active && <span>Space　재생·멈춤　　 ← →　컷 이동</span>}
          <i />
          <output>
            {index + 1} / {frames.length} 컷
          </output>
          <output>
            발 X {f.foot[0]}　Y {f.foot[1]}
          </output>
          <span>동작 배율 {j.scale}%</span>
        </div>
      )}
    </div>
  )
}
