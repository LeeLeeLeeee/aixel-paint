import { createPortal } from 'react-dom'
import { NewArt, useRequestText } from './NewArt'
import { useState, useMemo, useEffect, useRef } from 'react'
import { isStageEffect, stageNames, type StageKind, type Book, type Profile, type StageData } from '../shared/model'
import { cutSize, initialStageSize, picturePixels, stageArt, platformThickness } from '../core/stage'
import { Session, canvas, decode, message } from './session'
import { Picture } from './Draw'
import { History } from './History'
import { Running } from './Running'
import './stage.css'

const prompts = {
  platform: '초여름 숲길에 떠 있는 폭신한 잔디 발판',
  item: '짙은 갈색 깍정이에 연두색 잎이 달린 황금 도토리 한 알',
  attack: '오른쪽으로 주먹을 휘두를 때 반짝이는 꿀빛 별과 빛줄기',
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
  redo,
  draftKey
}: {
  draftKey?: string
  redo?: Session
  kind: StageKind
  pick: (v: StageKind) => void
  game?: Profile
  works: Book['works']
  start: (s: Session) => void
  busy: boolean
  wait: (b: boolean) => void
}) {
  const [text, write] = useRequestText(draftKey, redo?.doc.stage?.prompt ?? prompts[kind]),
    [error, fail] = useState('')
  const [key, choose] = useState(
    redo
      ? (works.find((w) => w.name === redo.doc.stage?.reference)?.id ?? '')
      : (works.find((w) => w.kind === 'background')?.id ?? works[0]?.id ?? '')
  )
  const size = redo?.doc.stage?.size ?? initialStageSize(kind, game?.referenceHeight)
  const tile = game?.tileSize?.width ?? 64
  const thickness = kind === 'platform' ? platformThickness(tile) : undefined
  // An item leaves room to float inside its cut. Compare the picture itself.
  const shown = picturePixels(kind, size)
  const selected = works.find((w) => w.id === key)
  async function create(bytes: Uint8Array, reference?: string, prompt = text) {
    const source = await decode(bytes)
    if (isStageEffect(kind) && Math.abs((source.width * 2) / (source.height * 3) - 1) > 0.04)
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
    s.doc.stage = { kind, reference, prompt, size }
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
      if (draftKey) sessionStorage.removeItem(draftKey)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <NewArt game={game} works={works} busy={busy} label={stageNames[kind]}
      length={kind === 'platform' ? size : undefined}
      height={thickness?.max ?? shown} minThickness={thickness?.min} width={kind === 'platform' ? size * tile : shown}>
      <div className="row">
        <h3>
          {redo
            ? stageNames[kind] + ' 다시 그리기'
            : isStageEffect(kind)
              ? '이펙트'
              : stageNames[kind] + ' 부탁'}
        </h3>
        {!redo &&
          isStageEffect(kind) &&
          (['spark', 'dust', 'attack'] as const).map((k) => (
            <button key={k} className={kind === k ? 'active' : ''} disabled={busy} onClick={() => pick(k)}>
              {stageNames[k]}
            </button>
          ))}
      </div>
      <div className="prompt">
        <textarea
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
      <h3>색과 선 참고</h3>
        <select disabled={busy} aria-label="참고 그림" value={key} onChange={(e) => choose(e.target.value)}>
          <option value="">참고 없이 그리기</option>
          {works.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <History
          kind={kind}
          busy={busy}
          fail={fail}
          load={async (m, data) => create(data.pictures[0], m.reference, m.text)}
        />
      {error && <p role="alert">{error}</p>}
    </NewArt>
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
  spec,
  preview,
  ms,
  backdrop,
  screenHeight,
  hero,
  surface,
  height,
  drag,
  tile
}: {
  spec: StageData
  preview?: number
  frames: HTMLCanvasElement[]
  ms: number
  backdrop?: string
  screenHeight: number
  hero?: Work
  surface: number
  height: number
  drag: (n?: number, done?: boolean) => void
  tile: number
}) {
  const { kind } = spec
  const start = useRef(0)
  const corner = useRef<{ x: number; y: number; scale: number; vx: number; vy: number } | null>(null)
  const width = preview ?? frames[0].width
  const frameHeight = preview ?? frames[0].height
  const edge = picturePixels(kind, width)
  const ground = surface * frameHeight / frames[0].height
  const platform = kind === 'platform',
    feet = platform || kind === 'dust'
  const compare = backdrop !== undefined
  const shift = compare && !feet ? Math.round((width + height) * 0.27) : 0
  const viewport = useRef<HTMLDivElement>(null)
  const [room, measure] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect))
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [])
  // Leaving this view mid-drag drops the value, as a cancelled drag does.
  useEffect(() => () => {
    if (corner.current) drag()
  }, [])
  // Fit both subjects at the same scale. Keep the handle in screen pixels.
  const above = compare ? (hero?.hero?.foot ?? height) : 0
  const below = compare ? height - above : 0
  const high = Math.max(above, feet ? ground : 0)
  const low = Math.max(below, feet ? frameHeight - ground : 0)
  const needed = Math.max(platform ? 8 * tile : width, compare ? height : 0) + shift * 2
  const scale = room.width
    ? Math.min(1, Math.max(1, room.width - 96) / needed,
        Math.max(1, room.height - 40) / Math.max(frameHeight, high + low))
    : 1
  const foot = backdrop && !platform
    ? Math.max(high + 20 / scale, room.height / scale - Math.max(low + 20 / scale, Math.round(screenHeight / 9)))
    : (room.height / scale + high - low) / 2
  const top = compare && feet ? foot - ground : (room.height / scale - frameHeight) / 2
  const [index, show] = useState(0)
  const effect = frames.length === 6
  const [paused, pause] = useState(false)
  useEffect(() => {
    if (!ms || paused || preview !== undefined) return
    const id = setInterval(() => show((i) => (i + 1) % (effect ? 16 : frames.length)), ms)
    return () => clearInterval(id)
  }, [frames, ms, effect, paused, preview !== undefined])
  function grab(x: number, y: number) {
    // The picture grows about its centre. In comparison mode it also moves away from the hero.
    const shiftRate = compare && !feet ? 0.27 * spec.size / picturePixels(kind, spec.size) : 0
    const vx = 0.5 + shiftRate, vy = compare && feet ? surface / spec.size : 0.5
    corner.current = { x, y, scale, vx, vy }
  }
  function dragged(x: number, y: number) {
    const { vx, vy, ...origin } = corner.current!
    const dx = (x - origin.x) / origin.scale
    const dy = (origin.y - y) / origin.scale
    const delta = (dx * vx + dy * vy) / (vx * vx + vy * vy)
    return cutSize(spec, picturePixels(kind, spec.size) + delta)
  }
  return (
    <>
      <div ref={viewport} className="stage-screen">
        <div
          className="stage-scene"
          style={{
            zoom: scale,
            backgroundImage: backdrop ? 'url(' + backdrop + ')' : undefined,
            backgroundPosition: platform ? 'center' : 'center bottom'
          }}
        >
          {compare && <ScaleFigure hero={hero} foot={foot + 'px'} left={-shift} height={height} />}
          <div
            className="stage-object"
            style={{
              visibility: index >= frames.length && preview === undefined ? 'hidden' : 'visible',
              left: 'calc(50% + ' + (shift - width / 2) + 'px)',
              top,
              transform: preview === undefined ? undefined : 'scale(' + width / frames[0].width + ')'
            }}
          >
            <Picture source={preview !== undefined && !effect ? frames[0] : frames[index] ?? frames[2] ?? frames[0]} />
          </div>
        </div>
        {!platform && (
          <div className="cut-outline" style={{
            left: 'calc(50% + ' + (shift - edge / 2) * scale + 'px)',
            top: (top + (frameHeight - edge) / 2) * scale,
            width: edge * scale,
            height: edge * scale
          }}>
            <button
              className="cut-grip"
              title="모서리를 끌어 크기 조절"
              onPointerDown={(e) => {
                if (e.button !== 0 || corner.current) return
                grab(e.clientX, e.clientY)
                e.currentTarget.setPointerCapture(e.pointerId)
                drag(spec.size)
              }}
              onPointerMove={(e) => {
                if (corner.current && e.currentTarget.hasPointerCapture(e.pointerId)) drag(dragged(e.clientX, e.clientY))
              }}
              onPointerUp={(e) => {
                if (!corner.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
                drag(dragged(e.clientX, e.clientY), true)
                corner.current = null
              }}
              onLostPointerCapture={() => {
                if (corner.current) drag()
                corner.current = null
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M3 13 13 3M7 3h6v6M3 7v6h6"/>
              </svg>
            </button>
            {preview !== undefined && <output>{edge}px</output>}
          </div>
        )}
        {platform && (
          <button
            className="grip"
            title="오른쪽 끝을 끌어 길이 바꾸기"
            style={{
              left: 'calc(50% + ' + (width * scale / 2 + 6) + 'px)',
              top: compare ? (foot - surface + frames[0].height / 2) * scale : '50%'
            }}
            onPointerDown={(e) => {
              start.current = e.clientX - width * scale / 2
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              drag(Math.max(3, Math.min(8, Math.round(((e.clientX - start.current) * 2) / (tile * scale)))))
            }}
            onPointerUp={() => drag(width / tile, true)}
            onPointerCancel={() => drag()}
          >
            ↔
          </button>
        )}
        <small className="canvasInfo">{scale === 1 ? '1:1' : Math.round(scale * 100) + '%'}</small>
      </div>
      {effect && (
        <div className="stage-timeline">
          <button className="stage-play" onClick={() => pause(!paused)}>
            {paused ? '다시 재생' : '멈춤'}
          </button>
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
        </div>
      )}
    </>
  )
}
export function Stage({
  slot,
  works,
  s,
  edit,
  hold
}: {
  works: Book['works']
  s: Session
  slot: HTMLDivElement | null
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
  // Scale the current frame while dragging. Rebuild the aligned strip once on release.
  const baked = platform ? size : spec.size
  const art = useMemo(() => prepare(s.base, { ...spec, size: baked }, tile), [s.base, kind, baked, tile])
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
  const visible = picturePixels(kind, size)
  const min = picturePixels(kind, 16), max = picturePixels(kind, 512)
  const presets = [32, 64, ...(item ? [87] : []), 96, 112, 128, 160, 192, 224, 256, 320, 384, ...(item ? [399] : [448, 512])]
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
      <article className={mode === '밝게' ? 'light' : ''}>
        <div className="row options">
          <strong>게임에서 보기</strong>
          {art.frames && <small>{platform ? art.width : size} × {platform ? art.height : size}px</small>}
          <i />
          {['게임 배경', '밝게', '어둡게'].map((m) => (
            <button key={m} aria-pressed={m === mode} onClick={() => choose(m)}>
              {m === '게임 배경' && !background ? '크기 비교' : m}
            </button>
          ))}
        </div>
        {art.frames ? (
          <Playback
            spec={spec}
            preview={platform ? undefined : dragging}
            surface={art.surface}
            tile={tile}
            hero={hero}
            screenHeight={d.game?.screenHeight ?? 1080}
            height={comparisonHeight}
            drag={(n, done) => {
              drag(done ? undefined : n)
              // An undo during the drag would change the size it started from.
              if (!platform) hold(n !== undefined && !done)
              if (done && n) resize(n)
            }}
            backdrop={mode === '게임 배경' ? backdrop : undefined}
            frames={art.frames}
            ms={art.ms}
          />
        ) : (
          <p role="alert">{art.error}</p>
        )}
        <div className="status">
          {mode === '게임 배경' && <output>{hero?.name ?? '비교용 사람'} · {comparisonHeight}px</output>}
          {platform ? '오른쪽 끝을 끌어 길이 조절' : item ? '12컷 · 0.96초마다 위아래로 떠오릅니다.' : '6컷 · 0.3초 동안 한 번 퍼집니다.'}
          <i />
          {d.game?.name || d.game?.folderName || d.game?.gameId || '게임 미지정'}
        </div>
      </article>
      <aside>
        <div className="stage-settings">
          <h3>받은 그림<i /><small>{d.width} × {d.height}px</small></h3>
          <Picture source={s.base} />
          <p>{spec.reference ? '색과 선 참고 · ' + spec.reference : '참고 그림 없음'}</p>
          <div className="row">
            <button onClick={() => toggle(true)}>다시 그리기</button>
            <button onClick={edit}>일부만 고치기</button>
          </div>
          <hr />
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
              <p>한 칸 {tile}px · 양 끝을 두고 가운데만 잇습니다.</p>
              <p>길이를 눌러 미리 보고, 보낼 길이에 체크하세요.</p>
            </>
          ) : (
            <>
              <div className="cut-size">
                <input
                  type="number"
                  key={visible}
                  aria-label={item ? '그림 크기' : '한 컷의 크기'}
                  min={min}
                  max={max}
                  defaultValue={visible}
                  onBlur={(e) => {
                    const next = cutSize(spec, e.currentTarget.valueAsNumber)
                    e.currentTarget.value = String(picturePixels(kind, next))
                    resize(next)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') e.currentTarget.value = String(visible)
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                  }}
                />
                <small>px</small>
                <select aria-label="크기 빠른 선택" value="" onChange={(e) => resize(cutSize(spec, Number(e.target.value)))}>
                  <option value="" disabled>빠른 선택</option>
                  {presets.map(n => <option value={n} key={n}>{n}px</option>)}
                </select>
              </div>
              <p><small>{min}~{max}px · 그림 오른쪽 위 모서리를 끌어 조절</small></p>
            </>
          )}
        </div>
        <div className="stage-send">
          <p>
            {platform
              ? '옆뷰 방에 새로 놓으면 발판이 됩니다.'
              : item
                ? '방에 아이템을 놓으면 공중에 떠 있습니다.'
                : kind === 'attack'
                  ? '게임에서 스킬에 붙이고 ‘휘두를 때’를 고르세요.'
                  : kind === 'spark'
                    ? '게임에서 아이템을 주울 때 쓸 이펙트로 고르세요.'
                    : '게임에서 캐릭터의 착지 이펙트로 고르세요.'}
          </p>
          {slot && createPortal(
            <button className="primary" disabled={busy || sent || !art.frames || !included.length} onClick={() => save()}>
              {busy
                ? '저장 중'
                : platform
                  ? platformStatus()
                  : sent
                    ? s.sent?.version + '판 보냄'
                    : s.sent
                      ? '고쳐 보내기'
                      : '게임에 보내기'}
            </button>,
            slot
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      </aside>
    </section>
  )
}
