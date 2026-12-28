import { ToolIcon } from './common/ToolIcon'
import { useState, useMemo, useEffect, useRef } from 'react'
import { stageNames, type StageKind, type Book, type Profile, type StageData } from '../shared/model'
import { stageArt } from '../core/stage'
import { Session, canvas, decode, message } from './session'
import { Picture } from './Draw'
import { History } from './History'
import { Running } from './Running'
import './stage.css'

const prompts = {
  platform: '초여름 숲길에 떠 있는 폭신한 잔디 발판',
  item: '짙은 갈색 깍정이에 연두색 잎이 달린 황금 도토리 한 알',
  spark: '도토리를 주울 때 밝게 번지는 황금빛 별가루',
  dust: '풀밭에 착지하면 발 옆으로 퍼지는 부드러운 모랫빛 먼지'
}
export function NewStage({
  kind,
  pick,
  game,
  works,
  start,
  busy,
  wait,
  redo
}: {
  redo?: Session
  kind: StageKind
  pick: (v: StageKind) => void
  game?: Profile
  works: Book['works']
  start: (s: Session) => void
  busy: boolean
  wait: (b: boolean) => void
}) {
  const [text, write] = useState(redo?.doc.stage?.prompt ?? prompts[kind]),
    [error, fail] = useState('')
  const [key, choose] = useState(
    redo
      ? (works.find((w) => w.name === redo.doc.stage?.reference)?.id ?? '')
      : (works.find((w) => w.kind === 'background')?.id ?? works[0]?.id ?? '')
  )
  const selected = works.find((w) => w.id === key)
  async function create(bytes: Uint8Array, reference?: string, prompt = text) {
    const source = await decode(bytes)
    if ((kind === 'spark' || kind === 'dust') && Math.abs((source.width * 2) / (source.height * 3) - 1) > 0.04)
      throw Error('여섯 컷의 가로세로 비율이 달라 나눌 수 없습니다. 다시 그려 주세요.')
    if (redo) {
      const { width, height } = redo.doc
      const replacement = canvas(width, height)
      const scale = Math.min(width / source.width, height / source.height)
      const w = source.width * scale,
        h = source.height * scale
      replacement.getContext('2d')!.drawImage(source, (width - w) / 2, (height - h) / 2, w, h)
      redo.edit(replacement, redo.stack?.[0])
      redo.doc.stage = { ...redo.doc.stage!, prompt, reference }
      start(redo)
      return
    }
    const s = Session.create(stageNames[kind], source, game, bytes)
    s.doc.kind = 'stage'
    s.doc.stage = { kind, reference, prompt, size: kind === 'platform' ? 5 : kind === 'item' ? 112 : 224 }
    s.changed()
    start(s)
  }
  async function generate() {
    wait(true)
    fail('')
    try {
      if (redo) await redo.flush()
      const ref = selected ? await window.studio.reference(selected.id) : undefined
      const [bytes] = await window.studio.generate({ text, stage: { kind, reference: selected?.name, ref } })
      await create(bytes, selected?.name)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="row">
        <h1>
          {redo
            ? stageNames[kind] + ' 다시 그리기'
            : kind === 'spark' || kind === 'dust'
              ? '어떤 이펙트를 그릴까요?'
              : '어떤 ' + stageNames[kind] + '을 그릴까요?'}
        </h1>
        {!redo &&
          (kind === 'spark' || kind === 'dust') &&
          (['spark', 'dust'] as const).map((k) => (
            <button key={k} className={kind === k ? 'active' : ''} disabled={busy} onClick={() => pick(k)}>
              {stageNames[k]}
            </button>
          ))}
      </div>
      <div className="prompt">
        <ToolIcon name="wand" />
        <input
          aria-label="그림 설명"
          maxLength={1200}
          value={text}
          disabled={busy}
          onChange={(e) => write(e.target.value)}
        />
        {busy ? (
          <Running />
        ) : (
          <button className="primary" disabled={!text.trim()} onClick={generate}>
            AI로 그리기
          </button>
        )}
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        색과 선 참고
        <select disabled={busy} aria-label="참고 그림" value={key} onChange={(e) => choose(e.target.value)}>
          <option value="">참고 없이 그리기</option>
          {works.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <i />
        <History
          kind={kind}
          busy={busy}
          fail={fail}
          load={async (m, data) => create(data.pictures[0], m.reference, m.text)}
        />
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
function prepare(c: HTMLCanvasElement, spec: StageData, tile: number) {
  try {
    const raw = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    const { frames, width, height, ms, surface } = stageArt(spec, tile, raw.data, c.width, c.height)
    return {
      width,
      height,
      ms,
      surface,
      frames: frames.map((data) => {
        const frame = canvas(width, height)
        frame.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
        return frame
      })
    }
  } catch (e) {
    return { error: message(e) }
  }
}
type Work = Book['works'][number]
function ScaleFigure({
  hero,
  foot,
  left,
  height
}: {
  hero?: Work
  foot: string
  left: number
  height: number
}) {
  const [image, set] = useState<HTMLCanvasElement>()
  const id = hero?.id
  useEffect(() => {
    if (!id) return
    let active = true
    void window.studio
      .reference(id)
      .then(decode)
      .then((pic) => {
        if (active) set(pic)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [id])
  const x = image ? (hero?.hero?.x ?? (height * image.width) / image.height / 2) : height * 0.25
  return (
    <div
      className="figure"
      style={{
        left: 'calc(50% + ' + (left - x) + 'px)',
        top: foot,
        marginTop: -(image ? (hero?.hero?.foot ?? height) : height)
      }}
    >
      {image ? (
        <Picture source={image} height={height} />
      ) : (
        <svg
          height={height}
          width={height / 2}
          viewBox="0 0 50 100"
          fill="var(--muted)"
          aria-label="키 비교용 사람"
        >
          <circle cx="25" cy="11" r="11" />
          <path d="M18 24 Q8 25 7 35L3 60H10L16 41L14 99H23L25 65L28 99H37L34 41L40 60H47L43 35Q42 25 32 24Z" />
        </svg>
      )}
    </div>
  )
}
function Playback({
  frames,
  ms,
  backdrop,
  screenHeight,
  hero,
  kind,
  surface,
  height,
  drag,
  tile
}: {
  frames: HTMLCanvasElement[]
  ms: number
  backdrop?: string
  screenHeight: number
  hero?: Work
  kind: StageKind
  surface: number
  height: number
  drag: (n?: number, done?: boolean) => void
  tile: number
}) {
  const start = useRef(0)
  const width = frames[0].width
  const platform = kind === 'platform',
    feet = platform || kind === 'dust'
  const foot =
    backdrop && !platform
      ? 'calc(100% - ' + Math.round(screenHeight / 9) + 'px)'
      : 'calc(50% + ' + Math.round(height * 0.39) + 'px)'
  const compare = backdrop !== undefined
  const shift = compare && !feet ? Math.min(180, Math.round((width + height) * 0.28)) : 0
  const [index, show] = useState(0)
  const effect = frames.length === 6
  const [paused, pause] = useState(false)
  useEffect(() => {
    if (!ms || paused) return
    const id = setInterval(() => show((i) => (i + 1) % (effect ? 16 : frames.length)), ms)
    return () => clearInterval(id)
  }, [frames, ms, effect, paused])
  return (
    <>
      <div
        className="stage-screen"
        style={{
          backgroundImage: backdrop ? 'url(' + backdrop + ')' : undefined,
          backgroundPosition: backdrop ? (platform ? 'center center' : 'center bottom') : undefined
        }}
      >
        {compare && <ScaleFigure hero={hero} foot={foot} left={-shift} height={height} />}
        <div
          className="stage-object"
          style={{
            visibility: index >= frames.length ? 'hidden' : 'visible',
            left: 'calc(50% + ' + (shift - width / 2) + 'px)',
            top: compare && feet ? foot : '50%',
            marginTop: compare && feet ? -surface : -frames[0].height / 2
          }}
        >
          <Picture source={frames[index] ?? frames[0]} />
          {platform && (
            <button
              className="grip"
              title="오른쪽 끝을 끌어 길이 바꾸기"
              onPointerDown={(e) => {
                start.current = e.clientX - width / 2
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  drag(Math.max(3, Math.min(8, Math.round(((e.clientX - start.current) * 2) / tile))))
              }}
              onPointerUp={() => drag(width / tile, true)}
              onPointerCancel={() => drag()}
            >
              ↔
            </button>
          )}
        </div>
      </div>
      {effect && (
        <>
          {paused && (
            <button className="resume" onClick={() => pause(false)}>
              다시 재생
            </button>
          )}
          <div className="stage-strip">
            {frames.map((f, i) => (
              <button
                type="button"
                aria-label={i + 1 + '컷'}
                title={paused && index === i ? '다시 재생' : '이 컷에서 멈추기'}
                onClick={() => {
                  pause(!paused || index !== i)
                  show(i)
                }}
                key={i}
                className={index === i ? 'playing' : ''}
              >
                <Picture source={f} />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
export function Stage({
  works,
  s,
  edit,
  hold
}: {
  works: Book['works']
  s: Session
  edit: () => void
  hold: (b: boolean) => void
}) {
  const background = works.find((w) => w.kind === 'background')?.id
  const hero = works.find((w) => w.hero)
  const [again, toggle] = useState(false)
  const [dragging, drag] = useState<number>()
  const d = s.doc,
    spec = d.stage!,
    { kind } = spec,
    size = dragging ?? spec.size,
    platform = kind === 'platform',
    item = kind === 'item'
  const tile = d.game?.tileSize?.width ?? 64
  const comparisonHeight = hero?.hero?.height ?? d.game?.referenceHeight ?? Math.round((d.game?.screenHeight ?? 1080) * 0.3556)
  const art = useMemo(() => prepare(s.base, { ...spec, size }, tile), [s.base, kind, size, tile])
  const [backdrop, setBackdrop] = useState('')
  const [mode, choose] = useState('게임 배경')
  useEffect(() => {
    if (!background) return
    let url = '',
      active = true
    void window.studio
      .reference(background)
      .then((bytes) => {
        if (!active) return
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
        setBackdrop(url)
      })
      .catch(() => {
        if (active) choose('밝게')
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [background])
  const dark = mode === '어둡게'
  const [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const sent = s.sent?.revision === d.revision && s.status === '저장됨'
  function resize(n: number) {
    if (spec.size === n) return
    s.remember()
    d.stage = platform ? { ...spec, size: n, lengths: spec.lengths ?? [spec.size] } : { ...spec, size: n }
    s.changed()
  }
  const lengths = [3, 4, 5, 6, 7, 8]
  const included = [...(spec.lengths ?? [spec.size])].sort((a, b) => a - b)
  function platformStatus() {
    if (!included.length) return '보낼 길이를 고르세요'
    const sizes = included.join('·') + '칸'
    if (!sent) return sizes + ' 보내기'
    const changed = s.sent?.changed
    if (!changed || changed.length === included.length) return sizes + ' 보냄'
    if (!changed.length) return '바뀐 발판이 없습니다'
    return changed.slice().sort((a, b) => a - b).join('·') + '칸만 보냄'
  }
  function include(n: number) {
    s.remember()
    d.stage = {
      ...spec,
      lengths: included.includes(n) ? included.filter((v) => v !== n) : [...included, n]
    }
    s.changed()
  }
  const visible = item ? Math.round(size * 0.78) : size
  async function save() {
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
  if (again)
    return (
      <fieldset>
        <NewStage
          kind={kind}
          pick={() => {}}
          redo={s}
          works={works}
          game={d.game}
          start={() => toggle(false)}
          busy={busy}
          wait={(v) => {
            wait(v)
            hold(v)
          }}
        />
        <button disabled={busy} onClick={() => toggle(false)}>
          돌아가기
        </button>
      </fieldset>
    )
  return (
    <section className="landscape preview-stage" inert={busy}>
      <aside>
        <h3>받은 그림</h3>
        <Picture source={s.base} />
        <p>{spec.reference ? '색과 선 참고 · ' + spec.reference : '참고 그림 없음'}</p>
        <button onClick={() => toggle(true)}>다시 그리기</button>
        <button onClick={edit}>일부만 고치기</button>
        <hr />
        <h3>게임 크기</h3>
        <p>{d.game?.name || d.game?.folderName || d.game?.gameId || '게임 미지정'}</p>
        {art.frames && <b>{item ? '그림 긴 변 ' + visible + 'px' : art.width + ' × ' + art.height + 'px'}</b>}
        {mode === '게임 배경' && (
          <p>
            {hero?.name ?? '비교용 사람'} ·{' '}
            {comparisonHeight}px
          </p>
        )}
        <p>
          {platform
            ? '한 칸 ' + tile + 'px · 양 끝을 두고 가운데만 잇습니다.'
            : item
              ? '12컷 · 0.96초마다 위아래로 떠오릅니다.'
              : '6컷 · 0.3초 동안 한 번 퍼집니다.'}
        </p>
      </aside>
      <article className={dark ? 'night' : mode === '밝게' ? 'light' : ''}>
        <div className="row">
          <b>게임에서 보기 · 1:1</b>
          <i />
          {['게임 배경', '밝게', '어둡게'].map((m) => (
            <button key={m} aria-pressed={m === mode} onClick={() => choose(m)}>
              {m === '게임 배경' && !background ? '크기 비교' : m}
            </button>
          ))}
        </div>
        {art.frames ? (
          <Playback
            kind={kind}
            surface={art.surface}
            tile={tile}
            hero={hero}
            screenHeight={d.game?.screenHeight ?? 1080}
            height={comparisonHeight}
            drag={(n, done) => {
              drag(done ? undefined : n)
              if (done && n) resize(n)
            }}
            backdrop={mode === '게임 배경' ? backdrop : undefined}
            frames={art.frames}
            ms={art.ms}
          />
        ) : (
          <p role="alert">{art.error}</p>
        )}
      </article>
      <aside>
        <h3>{platform ? '발판 길이' : item ? '그림 크기 · 긴 변' : '한 컷의 크기'}</h3>
        {platform ? (
          <>
            <div className="lengths">
              {lengths.map((n) => (
                <div key={n}>
                  <button
                    aria-pressed={n === size}
                    className={n === size ? 'active' : ''}
                    onClick={() => resize(n)}
                  >
                    {n}칸
                  </button>
                  <input
                    type="checkbox"
                    aria-label={n + '칸 보내기'}
                    checked={included.includes(n)}
                    onChange={() => include(n)}
                  />
                </div>
              ))}
            </div>
            <p>길이를 눌러 미리 보고, 보낼 길이에 체크하세요.</p>
          </>
        ) : (
          <select
            aria-label={item ? '그림 크기' : '한 컷의 크기'}
            value={visible}
            onChange={(e) => resize(Math.round(Number(e.target.value) / (item ? 0.78 : 1)))}
          >
            {[
              ...new Set([
                32,
                64,
                ...(item ? [87] : []),
                96,
                112,
                128,
                160,
                192,
                224,
                256,
                320,
                384,
                ...(item ? [399] : [448, 512]),
                visible
              ])
            ]
              .sort((a, b) => a - b)
              .map((n) => (
                <option value={n} key={n}>
                  {n}px
                </option>
              ))}
          </select>
        )}
        <hr />
        <h3>게임에 보내기</h3>
        <p>
          {platform
            ? '방에 소품을 놓고 통행을 ‘발판’으로 고르세요.'
            : item
              ? '방에 아이템을 놓으면 공중에 떠 있습니다.'
              : kind === 'spark'
                ? '게임에서 아이템을 주울 때 쓸 이펙트로 고르세요.'
                : '게임에서 캐릭터의 착지 이펙트로 고르세요.'}
        </p>
        <button className="primary" disabled={sent || !art.frames || !included.length} onClick={() => save()}>
          {busy
            ? '저장 중'
            : platform
              ? platformStatus()
              : sent
                ? s.sent?.version + '판 보냄'
                : s.sent
                  ? '고쳐 보내기'
                  : '게임에 보내기'}
        </button>
        {error && <p role="alert">{error}</p>}
      </aside>
    </section>
  )
}
