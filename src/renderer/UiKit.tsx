import { useState, useEffect, useMemo, useRef, type PointerEvent } from 'react'
import type { Book, Profile } from '../shared/model'
import { piece, labels, sliced, guideKey, type Piece, type Batch } from '../shared/ui'
import { barInset, fillChoice, patternScale, tooNarrow, guides, matchTail, tailOverlap, splitUi, uneven } from '../core/ui'
import { canvas, decode, message, png, Session } from './session'
import { History } from './History'
import { Running } from './Running'
import { Picture } from './Draw'
import { ink, pixels, sceneFor, scenes, uiScene, type Scene } from './uiScene'
import './kit.css'

const groups: [string, Piece[]][] = [
  ['하트', ['heart-full', 'heart-empty']],
  ['체력 막대', ['bar-frame', 'bar-fill']],
  ['말풍선', ['bubble', 'bubble-tail']],
  ['대화 상자', ['dialog']],
  ['창', ['window']],
  ['단추', ['button-normal', 'button-hover', 'button-pressed']],
  ['고른 단추 표시', ['pointer']]
]
export function newUi(game?: Profile) {
  const s = Session.create('게임 UI 한 벌', canvas(1920, 1080), game)
  s.doc.kind = 'ui'
  s.doc.ui = {
    parts: {},
    text: '따뜻한 나무 테두리와 크림색 종이, 모서리에 빨간 열매와 작은 잎',
    inset: [0, 0, 0, 0]
  }
  s.doc.outputWidth = 1920
  s.doc.outputHeight = 1080
  return s
}
function fromPixels(w: number, h: number, data: Uint8ClampedArray) {
  const c = canvas(w, h)
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0)
  return c
}
// The three button pictures share one setting, so a seam in any of them counts.
function choose(s: Session, key: Piece) {
  const { parts } = s.doc.ui!
  const { slice } = parts[guideKey(key)]!
  const choices = piece.options.flatMap((k) => {
    const c = guideKey(k) === guideKey(key) && s.image(parts[k]?.image)
    return c ? [fillChoice(k, pixels(c), slice)] : []
  })
  return choices.find((c) => c.stretch) ?? choices[0]
}
function Lines({ s, inset }: { s: Session; inset: boolean }) {
  const fresh = useRef(false)
  const kit = s.doc.ui!,
    key = s.uiKey,
    c = s.picture
  const part = kit.parts[guideKey(key)]
  if (!part || !sliced(key))
    return (
      <div className="single">
        <Picture source={c} />
      </div>
    )
  const edges = inset ? kit.inset : part.slice
  const data = pixels(c)
  const [x, y] = inset || part.stretch ? [-1, -1] : uneven(key, data, edges)
  const choice = choose(s, key)
  const narrow = !inset && tooNarrow(key, edges)
  const max = Math.min(207 / c.width, 129 / c.height)
  function move(e: PointerEvent<HTMLButtonElement>, i: number) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.parentElement!.getBoundingClientRect()
    const fraction = i % 2 ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width
    const n = i % 2 ? c.height : c.width
    const next = Math.max(
      0,
      Math.min(
        n - edges[(i + 2) % 4] - 1,
        key === 'bubble' ? 64 : n,
        Math.round(n * (i < 2 ? fraction : 1 - fraction))
      )
    )
    if (next === edges[i]) return
    // A click without a move must not use up an undo or drop the redo list.
    if (fresh.current) s.remember()
    fresh.current = false
    edges[i] = next
    s.changed()
  }
  return (
    <>
      <div className="slice">
        <div
          style={{
            width: c.width * max,
            height: c.height * max,
            position: 'relative'
          }}
        >
          <Picture source={c} />
          {edges.map((v, i) => (
            <button
              key={i}
              aria-label={['왼쪽', '위', '오른쪽', '아래'][i] + ' 자름선'}
              title={v + ' px'}
              className={i % 2 ? 'across' : 'down'}
              style={{ [['left', 'top', 'right', 'bottom'][i]]: v * max - 6 }}
              onPointerDown={(e) => {
                fresh.current = true
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => move(e, i)}
            />
          ))}
          {x >= 0 && <b style={{ left: x * max - 1, top: 0, width: 2, height: '100%' }} />}
          {y >= 0 && <b style={{ top: y * max - 1, left: 0, height: 2, width: '100%' }} />}
        </div>
      </div>
      <div className="row">
        <small className={x >= 0 || y >= 0 || narrow ? 'warn' : ''}>
          {x >= 0 || y >= 0
            ? '빨간 곳에서 선이 어긋납니다'
            : inset
              ? '채울 범위를 끌어 맞춥니다'
              : narrow
                ? '점선 사이가 좁아 무늬가 사라집니다'
              : choice.stretch === !!part.stretch
                ? choice.reason
                : choice.stretch
                  ? '늘이면 이음새가 줄어듭니다'
                  : '되풀이해도 잘 맞습니다'}
        </small>
        <i />
        <button
          onClick={() => {
            s.remember()
            if (inset) kit.inset = barInset(data)
            else {
              part.slice = guides(guideKey(key), pixels(s.image(part.image)!))
              part.stretch = choose(s, key).stretch
              part.picked = undefined
            }
            s.changed()
          }}
        >
          자동
        </button>
      </div>
      {!inset && (
        <nav>
          {['되풀이', '늘이기'].map((label, i) => (
            <button
              key={label}
              aria-pressed={!!part.stretch === !!i}
              className={!!part.stretch === !!i ? 'on' : ''}
              onClick={() => {
                if (!!part.stretch === !!i) return
                s.remember()
                part.stretch = !!i
                part.picked = true
                s.changed()
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
    </>
  )
}

export function UiKit({
  s,
  works,
  edit,
  preview,
  hold
}: {
  s: Session
  works: Book['works']
  edit: () => void
  preview: boolean
  hold: (v: boolean) => void
}) {
  const kit = s.doc.ui!,
    k = s.uiKey,
    part = s.selectedPiece
  const [scene, show] = useState<Scene>('대화'),
    [dark, night] = useState(false),
    [zoom, crop] = useState(false)
  const [share, fill] = useState(66),
    [speech, say] = useState('도토리 하나만 빌려줄래?')
  const [sizes, resize] = useState<Record<string, number>>({
    bubble: 624,
    dialog: 864,
    window: 650,
    'bar-frame': 192
  })
  const [inset, adjust] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [recalled, recall] = useState<string>(),
    [ref, see] = useState<HTMLCanvasElement | null>()
  const image = (key: Piece) => s.image(kit.parts[key]?.image)
  const chars = works.filter((w) => w.kind === 'character' || w.kind === 'prop')
  useEffect(() => {
    let live = true
    see(undefined)
    if (kit.reference)
      void window.studio
        .reference(kit.reference)
        .then(decode)
        .then((c) => {
          if (live) see(c)
        })
        .catch((e) => {
          if (!live) return
          see(null)
          fail(message(e))
        })
    return () => {
      live = false
    }
  }, [kit.reference])
  const key = k === 'bubble-tail' ? 'bubble' : k === 'bar-fill' ? 'bar-frame' : k
  const width = sizes[key] ?? 624
  const { c, boxes } = useMemo(
    () => uiScene(s, scene, dark, share, width, speech, zoom),
    [s, s.get(), scene, dark, share, width, speech, zoom]
  )
  const handle = boxes.find((b) => b.key === key && sizes[key])
  const layout = kit.parts[guideKey(k)]
  const target = boxes.find((b) => b.key === key)
  const [left, top, right, padBottom] = k === 'bar-fill' ? kit.inset : [0, 0, 0, 0]
  const scale =
    layout?.stretch && target && part
      ? patternScale(
          k,
          pixels(s.picture),
          layout.slice,
          target.w - left - right,
          target.h - top - padBottom
        )
      : 1
  // Undo brings back the old pictures, so the notice goes with them.
  const note = !!recalled && Object.values(kit.parts).some((p) => p?.image === recalled)
  function select(next: Piece, target = sceneFor(next)) {
    s.uiKey = next
    show(target)
    adjust(false)
    recall(undefined)
    s.notify()
  }
  function drag(e: PointerEvent<HTMLButtonElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !handle) return
    const r = e.currentTarget.parentElement!.getBoundingClientRect()
    const pos = ((e.clientX - r.left) * 1600) / r.width
    const min = key === 'window' ? 536 : key === 'bar-frame' ? 94 : 284
    const value = key === 'window' || key === 'dialog' ? (pos - 800) * 2 : pos - handle.x
    resize({
      ...sizes,
      [key]: Math.min(key === 'bar-frame' ? 740 : 1420, Math.max(min, Math.round(value / 2) * 2))
    })
  }
  async function apply(batch: Batch, bytes: Uint8Array) {
    const sheet = await decode(bytes)
    const results = splitUi({ width: sheet.width, height: sheet.height, data: pixels(sheet) }, batch)
    const kit = s.doc.ui! // Undo may have replaced it while the picture was read.
    s.remember()
    for (const { name, width, height, data, slice } of results) {
      const image = s.add(fromPixels(width, height, data))
      const { id, stretch, picked } = kit.parts[name] ?? {}
      const next = { id: id ?? crypto.randomUUID(), image, slice, stretch, picked }
      s.replaceBottom(next)
      kit.parts[name] = next
      if (name === 'bar-frame') kit.inset = barInset(data)
    }
    for (const { name } of results) {
      const part = kit.parts[guideKey(name)]
      if (sliced(name) && part && !part.picked) part.stretch = choose(s, name).stretch
    }
    if (batch !== 'all') select(batch)
    s.changed()
  }
  async function generate(batch: Batch) {
    fail('')
    hold(true)
    wait(true)
    try {
      if (!s.doc.revision) s.changed()
      await s.flush()
      const sample = batch === 'all' ? ref : kit.parts[batch] && s.bottom(kit.parts[batch])
      const [bytes] = await window.studio.generate({
        text: kit.text,
        ui: { key: batch, ref: sample ? await png(sample) : undefined }
      })
      await apply(batch, bytes)
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      wait(false)
    }
  }
  async function backdrop(file: File) {
    try {
      const src = await decode(new Uint8Array(await file.arrayBuffer()))
      s.remember()
      s.doc.layers[0].image = s.add(canvas(1920, 1080, src))
      s.changed()
      fail('')
    } catch (e) {
      fail(message(e))
    }
  }
  const group = groups.find(([, keys]) => keys.includes(k))!
  const bubble = image('bubble'),
    tail = image('bubble-tail')
  const bottom = bubble ? tailOverlap(pixels(bubble)) : 0
  const thumbnail = useMemo(() => {
    if (!bubble || !tail) return bubble
    const thumb = canvas(bubble.width, bubble.height + tail.height - bottom)
    const ctx = thumb.getContext('2d')!
    ctx.drawImage(bubble, 0, 0)
    ctx.drawImage(tail, (bubble.width - tail.width) / 2, bubble.height - bottom)
    return thumb
  }, [bubble, tail, bottom])
  const full = piece.options.every((p) => kit.parts[p])
  return (
    <div className="kit">
      <aside>
        <h3>기준 그림</h3>
        <div className="sample">{ref ? <Picture source={ref} /> : <small>그림체를 맞출 그림</small>}</div>
        <select
          aria-label="기준 그림"
          value={kit.reference ?? ''}
          disabled={busy}
          onChange={(e) => {
            kit.reference = e.target.value || undefined
            s.changed()
          }}
        >
          <option value="">그림 없이 시작</option>
          {chars.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <hr />
        <h3>
          <label htmlFor="uiText">한 벌의 느낌</label>
        </h3>
        <textarea
          id="uiText"
          disabled={busy}
          maxLength={1200}
          value={kit.text}
          onChange={(e) => {
            kit.text = e.target.value
            s.changed()
          }}
        />
        {busy ? (
          <Running />
        ) : (
          <button
            className={full ? 'soft' : 'primary'}
            disabled={!kit.text.trim() || (!!kit.reference && ref === undefined)}
            onClick={() => generate('all')}
          >
            {full ? '한 벌 다시 부탁하기' : '한 벌 부탁하기'}
          </button>
        )}
        <History
          kind="ui"
          fail={fail}
          busy={busy}
          load={async (m, r) => {
            if (!m.ui) return
            await apply(m.ui, r.pictures[0])
            recall(s.doc.ui!.parts[m.ui === 'all' ? 'window' : m.ui]!.image)
          }}
        />
        <hr />
        <h3>
          <span className="sceneName" title={s.doc.game?.name}>
            {s.doc.game?.name || '게임 장면'}
          </span>
          <i />
          <label className="load">
            장면 바꾸기
            <input
              type="file"
              accept="image/png"
              hidden
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void backdrop(f)
                e.target.value = ''
              }}
            />
          </label>
        </h3>
        <small>16:9 화면 캡처 · 미리 보기용</small>
        <label>
          <input type="checkbox" checked={zoom} onChange={(e) => crop(e.target.checked)} /> 위쪽 안내 가리기
        </label>
      </aside>
      <section>
        <div className="row">
          <nav>
            {scenes.map((n) => (
              <button
                key={n}
                className={scene === n ? 'on' : ''}
                onClick={() =>
                  select(
                    n === '플레이'
                      ? 'bar-frame'
                      : n === '대화'
                        ? 'bubble'
                        : n === '일시정지'
                          ? 'window'
                          : 'button-normal',
                    n
                  )
                }
              >
                {n}
              </button>
            ))}
          </nav>
          <i />
          <nav>
            {['☀ 밝게', '☾ 어둡게'].map((t, i) => (
              <button key={i} className={dark === !!i ? 'on' : ''} onClick={() => night(!!i)}>
                {t}
              </button>
            ))}
          </nav>
        </div>
        <div className="gameShot">
          <Picture source={c} />
          {!full && <div className="empty">기준 그림과 느낌을 정하고 한 벌을 부탁하세요</div>}
          {!preview &&
            boxes.map((b, i) => (
              <button
                key={i}
                aria-label={'장면의 ' + labels[b.key]}
                className={k === b.key ? 'focus' : ''}
                style={{
                  left: b.x / 16 + '%',
                  top: b.y / 9 + '%',
                  width: b.w / 16 + '%',
                  height: b.h / 9 + '%'
                }}
                onClick={() => select(b.key, scene)}
              />
            ))}
          {!preview && handle && (
            <button
              className="pull"
              aria-label="너비 조절"
              style={{
                left: (handle.x + handle.w) / 16 + '%',
                top: (handle.y + handle.h / 2) / 9 + '%'
              }}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={drag}
            >
              ↔
              <b>
                {labels[key]}　{width} px
              </b>
            </button>
          )}
        </div>
        <div className="row">
          {error ? (
            <button className="warn" onClick={() => fail('')}>
              {error} ×
            </button>
          ) : (
            <small className={!note && scale > 2 ? 'warn' : ''}>
              {note
                ? '시안을 새로 잘라 그림과 자름선이 바뀌었습니다. 되돌리기로 돌아갑니다.'
                : scale > 2
                ? '무늬가 ' + scale.toFixed(1) + '배로 커집니다. 「되풀이」와 견줘 보세요.'
                : preview
                  ? '게임에 보이는 모양 · 조절선 숨김'
                  : handle
                    ? '↔ 오른쪽 손잡이를 끌어 너비를 바꿔 보세요.'
                    : '그림을 눌러 바꿀 곳을 고르세요.'}
            </small>
          )}
          <i />
          <small>4배 원본 · 화면 맞춤</small>
        </div>
      </section>
      <aside inert={busy}>
        <h3>
          {group[0]}
          <i />
          {part && (
            <small>
              {s.picture.width} × {s.picture.height} px
            </small>
          )}
        </h3>
        {group[1].length > 1 && (
          <nav>
            {group[1].map((v) => (
              <button key={v} className={k === v ? 'on' : ''} onClick={() => select(v, scene)}>
                {labels[v]}
              </button>
            ))}
          </nav>
        )}
        {part && (
          <>
            <Lines s={s} inset={inset && k === 'bar-frame'} />
            {(key === 'bubble' || key === 'dialog') && (
              <>
                <hr />
                <h3>
                  대사로 보기
                  <i />
                  <small>미리 보기용</small>
                </h3>
                <textarea
                  rows={2}
                  maxLength={120}
                  value={speech}
                  aria-label="대사"
                  onChange={(e) => say(e.target.value)}
                />
                {bubble && tail && key === 'bubble' && (
                  <button
                    className="soft"
                    onClick={() => {
                      const data = matchTail(pixels(bubble), pixels(s.bottom(kit.parts['bubble-tail']!)), bottom)
                      select('bubble-tail')
                      s.edit(fromPixels(tail.width, tail.height, data), s.stack?.[0])
                    }}
                  >
                    꼬리 색과 이음 맞추기
                  </button>
                )}
              </>
            )}
            {key === 'bar-frame' && (
              <>
                <hr />
                <h3>남은 체력</h3>
                <nav>
                  {[0, 1, 50, 100].map((n) => (
                    <button key={n} className={share === n ? 'on' : ''} onClick={() => fill(n)}>
                      {n}%
                    </button>
                  ))}
                </nav>
                {k === 'bar-frame' && (
                  <button className="soft" onClick={() => adjust(!inset)}>
                    {inset ? '테두리 조절로' : '채움 위치 맞추기'}
                  </button>
                )}
              </>
            )}
            {sliced(k) && !k.startsWith('bar') && (
              <small>
                글자색　
                {ink(s.picture, kit.parts[guideKey(k)]?.slice ?? [0, 0, 0, 0]) === '#241f2b'
                  ? '● 짙은색'
                  : '○ 밝은색'}
              </small>
            )}
            <i />
            <button className="soft" onClick={edit}>
              일부만 고치기
            </button>
            <button className="primary" disabled={!kit.text.trim()} onClick={() => generate(k)}>
              {labels[k]}만 다시 부탁하기
            </button>
          </>
        )}
      </aside>
      <footer>
        <h3>
          한 벌에 든 그림
          <i />
          <small>{full ? '12장 · 글자는 게임에서 붙입니다.' : '그림 12장을 한 번에 받습니다.'}</small>
        </h3>
        <div>
          {groups.map(([label, keys]) => {
            const src = keys[0] === 'bubble' ? thumbnail : image(keys[0])
            return (
              <button
                key={label}
                className={keys.includes(k) ? 'picked' : ''}
                onClick={() => select(keys[0])}
              >
                {src ? <Picture source={src} /> : <span />}
                {label}
              </button>
            )
          })}
        </div>
      </footer>
    </div>
  )
}
