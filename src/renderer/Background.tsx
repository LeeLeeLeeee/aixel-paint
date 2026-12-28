import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { part, names, type Book, type Profile, type Part } from '../shared/model'
import { clearDraftHaze } from '../core/pixels'
import { filledStrip, joinStrip, standingRow, wash } from '../core/landscape'
import { Session, canvas, decode, png, message } from './session'
import { Running } from './Running'
import { History } from './History'
import { Picture } from './Draw'
import './background.css'

export function landscape(game?: Profile) {
  const h = game?.screenHeight ?? 1080,
    w = Math.round((h * 16) / 9)
  if (w > 4096) throw Error('가로 4096px까지 보낼 수 있습니다.')
  const s = Session.create('새 배경', canvas(w, h), game)
  Object.assign(s.doc, { kind: 'background', outputWidth: w, outputHeight: h })
  s.doc.scene = {
    text: '',
    planes: part.options.map((part, i) => ({ part, speed: [0, 0.17, 0.56, 1][i], wash: [0, 12, 22, 0][i] }))
  }
  return s
}
// Moving one slider must not wash the other layers again.
const washed = new WeakMap<HTMLCanvasElement, { amount: number; copy: HTMLCanvasElement }>()
function soften(c: HTMLCanvasElement, amount: number) {
  if (!amount) return c
  const last = washed.get(c)
  if (last?.amount === amount) return last.copy
  const copy = canvas(c.width, c.height, c),
    ctx = copy.getContext('2d')!
  const pix = ctx.getImageData(0, 0, c.width, c.height)
  wash(pix.data, amount)
  ctx.putImageData(pix, 0, 0)
  washed.set(c, { amount, copy })
  return copy
}
async function connect(src: HTMLCanvasElement, part: Part) {
  const { width: w, height: h } = src
  const view = canvas(w, h),
    ctx = view.getContext('2d')!,
    x = Math.floor(w / 2)
  ctx.drawImage(src, -x, 0)
  ctx.drawImage(src, w - x, 0)
  const source = await png(view)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#fff'
  ctx.fillRect(Math.round(0.38 * w), 0, Math.round(0.24 * w), h)
  const mask = await png(view)
  const detail = {
    sky: '',
    hills: 'Continue the distant contours across the join.',
    trees: 'Preserve the gaps between nearby shapes.',
    land: 'Keep the straight top edge at exactly the same height and continue the surface texture.'
  }
  const text =
    'Fix ONLY the vertical seam in the center of this single transparent panoramic layer. Redraw the central strip x=38% to 62% using natural continuous brush strokes, matching the exact color, scale and contours on both sides. Do not extend the canvas or move any part. Keep all negative space transparent. No background or added objects. ' +
    detail[part]
  const [answer] = await window.studio.generate({
    text,
    edit: { source, mask, cut: crypto.randomUUID(), part }
  })
  return { source, answer }
}
async function fit(bytes: Uint8Array, part: Part, w: number, h: number, source?: Uint8Array) {
  const src = await decode(source ?? bytes)
  const ctx = src.getContext('2d')!,
    { width, height } = src
  const pixels = ctx.getImageData(0, 0, width, height)
  if (source) {
    const answer = await decode(bytes)
    if (Math.abs(answer.width / answer.height / (width / height) - 1) > 0.04)
      throw Error('이어 그린 그림의 비율이 원래 그림과 다릅니다. 양 끝을 다시 이어 주세요.')
    const edited = canvas(width, height, answer)
      .getContext('2d')!
      .getImageData(0, 0, width, height)
    if (part !== 'sky' && filledStrip(pixels.data, edited.data, width))
      throw Error('이어 그린 자리의 바탕이 투명하지 않습니다. 양 끝을 다시 이어 주세요.')
    joinStrip(pixels.data, edited.data, width)
  }
  if (part !== 'sky') {
    clearDraftHaze(pixels.data, width)
    ctx.putImageData(pixels, 0, 0)
    const empty = pixels.data.some((v, i) => i % 4 === 3 && v === 0)
    if (!empty) throw Error('바탕이 투명하지 않습니다. 이 겹만 다시 그려 주세요.')
  }
  if (part !== 'land') return canvas(w, h, src)
  const row = standingRow(pixels.data, width)
  if (row === undefined) throw Error('땅이 양 끝까지 이어지지 않습니다. 땅을 다시 그려 주세요.')
  const out = canvas(w, h),
    g = out.getContext('2d')!
  const foot = Math.round((h * 8) / 9)
  const scale = Math.min(w / width, ((h - foot) / Math.max(1, height - row)) * 2)
  const drawHeight = Math.max(Math.ceil(((h - foot) * height) / (height - row)), Math.ceil(height * scale))
  g.drawImage(src, 0, foot - Math.floor((row * drawHeight) / height), w, drawHeight)
  return out
}
type Hero = Book['works'][number]
export function Background({
  actions,
  s,
  hold,
  heroes
}: {
  actions: HTMLDivElement | null
  s: Session
  hold: (busy: boolean) => void
  heroes: Hero[]
}) {
  const d = s.doc,
    scene = d.scene!,
    planes = scene.planes,
    w = d.width,
    h = d.height
  const [pick, select] = useState(0),
    [error, fail] = useState(''),
    [busy, wait] = useState(''),
    [solo, only] = useState(false)
  const [show, choose] = useState(heroes[0]?.id ?? ''),
    [ref, set] = useState<HTMLCanvasElement>()
  const hero = heroes.find((t) => t.id === show)?.hero
  const view = useRef<HTMLCanvasElement>(null)
  const [x, move] = useState(0),
    [play, run] = useState(false)
  const stopped = useRef(false)
  const slide = useRef<{ key: string; from: Session['past'][number] }>(null)
  const active = planes[pick]
  const land = planes.find((p) => p.part === 'land')!
  const ground = s.image(land.image)
  const detected = useMemo(() => {
    if (ground) return standingRow(ground.getContext('2d')!.getImageData(0, 0, w, h).data, w)
  }, [ground, w, h])
  const foot = land.standingY ?? detected ?? Math.round((h * 8) / 9)
  const editingLine = active === land && !!ground && !busy
  const drag = useRef(0)
  const done = planes.filter((p) => p.image).length
  const unjoined = planes.find((p) => p.speed && p.image && !p.joined)
  const sent = s.sent?.revision === d.revision && s.status === '저장됨'
  useEffect(() => {
    let live = true
    set(undefined)
    if (show)
      void window.studio
        .reference(show)
        .then(decode)
        .then((pic) => {
          if (live) set(pic)
        })
        .catch((e) => fail(message(e)))
    return () => {
      live = false
    }
  }, [show])
  useEffect(() => {
    if (!play) return
    const id = setInterval(() => move((last) => (last >= 4 * w ? 0 : last + Math.round(w / 192))), 1000 / 30)
    return () => clearInterval(id)
  }, [play, w])
  const images = useMemo(
    () => planes.map((p) => (p.image ? soften(s.image(p.image)!, p.wash) : undefined)),
    [planes]
  )
  useEffect(() => {
    const ctx = view.current!.getContext('2d')!
    ctx.clearRect(0, 0, w, h)
    images.forEach((pic, i) => {
      if (!pic || (solo && i !== pick)) return
      const shift = Math.round(planes[i].speed * x) % w
      ctx.drawImage(pic, -shift, 0)
      if (shift) ctx.drawImage(pic, w - shift, 0)
    })
    if (ref && hero && !solo) {
      const width = (hero.height * ref.width) / ref.height
      ctx.drawImage(ref, (w - width) / 2, foot - hero.foot, width, hero.height)
    }
  }, [images, ref, hero, w, h, solo, x, pick, planes, foot])
  function change(i: number, patch: Partial<typeof active>, picture?: HTMLCanvasElement) {
    // One drag of a slider is one step back, however many values it passes.
    const key = picture ? '' : i + Object.keys(patch)[0]
    if (!key || slide.current?.key !== key || slide.current.from !== s.past.at(-1)) {
      s.remember()
      slide.current = { key, from: s.past.at(-1)! }
    }
    if (picture) patch.image = s.add(picture)
    scene.planes = scene.planes.with(i, { ...scene.planes[i], ...patch })
    if (picture || patch.wash !== undefined) {
      const base = canvas(w, h)
      scene.planes.forEach((p) => {
        const image = s.image(p.image)
        if (image) base.getContext('2d')!.drawImage(soften(image, p.wash), 0, 0)
      })
      d.layers[0].image = s.add(base)
    }
    s.changed()
  }
  async function apply(i: number, bytes: Uint8Array, source?: Uint8Array, keepLine = false) {
    const image = await fit(bytes, planes[i].part, w, h, source)
    change(i, { joined: !!source, standingY: keepLine ? scene.planes[i].standingY : undefined }, image)
  }
  function setLine(y: number) {
    const next = Math.max(0, Math.min(h - 1, Math.round(y)))
    if (next !== foot) change(pick, { standingY: next })
  }
  async function draw(indices: number[], onlyJoin = false) {
    fail('')
    hold(true)
    run(false)
    stopped.current = false
    try {
      if (!s.doc.revision) s.changed()
      await s.flush()
      for (const i of indices) {
        if (stopped.current) break
        const part = planes[i].part
        select(i)
        let original = s.image(scene.planes[i].image)
        if (!onlyJoin) {
          wait(names[part])
          const sky = s.image(scene.planes[0].image)
          const ref = i && sky ? await png(sky) : undefined
          if (stopped.current) break
          const [raw] = await window.studio.generate({ background: { part, ref }, text: scene.text })
          await apply(i, raw)
          await s.flush()
          if (!planes[i].speed) continue
          original = await decode(raw)
        }
        if (stopped.current || !original) break
        wait(names[part] + ' 양 끝 잇기')
        const { answer, source } = await connect(original, part)
        await apply(i, answer, source, true)
        await s.flush()
      }
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      wait('')
    }
  }
  async function send() {
    hold(true)
    wait('보내는 중')
    fail('')
    run(false)
    try {
      await s.flush()
      s.sent = await window.studio.send(d.revision)
      s.notify()
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      wait('')
    }
  }
  return (
    <section className="landscape">
      <article>
        <div className="row options">
          <b>{solo ? names[active.part] : '게임 화면'}</b>
          <button onClick={() => only(!solo)}>{solo ? '모든 겹 보기' : '고른 겹만 보기'}</button>
          <i />
          {editingLine && (
            <>
              {land.standingY !== undefined ? '직접 맞춘 선' : detected !== undefined ? '자동으로 찾은 선' : '예상 위치'}
              {' · 끌어서 조절 · ↑↓ 1px'}
              {land.standingY !== undefined && (
                <button
                  onClick={() => {
                    change(pick, { standingY: undefined })
                    slide.current = null
                  }}
                >
                  자동으로
                </button>
              )}
            </>
          )}
          <span>{done} / 4겹</span>
        </div>
        <div className="scenery-area">
          <div className="scenery" style={{ width: `min(100cqw, ${(100 * w) / h}cqh)` }}>
            <canvas ref={view} width={w} height={h} />
            {editingLine && (
              <button
                className="standing-line"
                style={{ top: `${(100 * foot) / h}%` }}
                aria-label="서는 선"
                onPointerDown={(e) => {
                  // The line may have been reset or moved with the keys since the last drag.
                  slide.current = null
                  drag.current = e.clientY - foot * (view.current!.getBoundingClientRect().height / h)
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    setLine(((e.clientY - drag.current) * h) / view.current!.getBoundingClientRect().height)
                }}
                onLostPointerCapture={() => (slide.current = null)}
                onBlur={() => (slide.current = null)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                  e.preventDefault()
                  setLine(foot + (e.key === 'ArrowDown' ? 1 : -1))
                }}
              >
                <b style={foot < h * 0.1 ? { top: '50%', bottom: 'auto' } : undefined}>↕ 서는 선 {foot}px</b>
              </button>
            )}
            {!done && !hero && <b>오른쪽에 풍경을 적어 주세요</b>}
          </div>
        </div>
        <div className="row options">
          <button className="hot" onClick={() => run(!play)}>
            {play ? '멈추기' : '이동해 보기'}
          </button>
          <input
            type="range"
            aria-label="카메라"
            value={x}
            max={4 * w}
            onChange={(e) => {
              run(false)
              move(+e.target.value)
            }}
          />
          <span>{(x / w).toFixed(1)} 화면</span>
        </div>
        <div role="group" className="layer-strip" aria-label="뒤에서 앞으로">
          <small>뒤에서<br />앞으로</small>
          {planes.map((p, i) => (
            <button
              key={p.part}
              disabled={!!busy}
              aria-pressed={pick === i}
              onClick={() => select(i)}
            >
              {p.image ? <Picture source={s.image(p.image)!} /> : <em>{i + 1}</em>}
              <strong>{names[p.part]}</strong>
              <small>{Math.round(p.speed * 100)}%</small>
            </button>
          ))}
        </div>
      </article>
      <aside>
        <h3>어떤 풍경인가요?</h3>
        <textarea
          disabled={!!busy}
          maxLength={1200}
          value={scene.text}
          placeholder="이른 아침의 숲길, 햇살이 비치는 푸른 잎과 황토색 흙"
          onChange={(e) => {
            scene.text = e.target.value
            s.changed()
          }}
        />
        {busy && busy !== '보내는 중' ? (
          <>
            <b>{busy}</b>
            <Running
              onStop={() => {
                stopped.current = true
              }}
            />
          </>
        ) : (
          done < 4 && (
            <button
              className="primary"
              disabled={!scene.text.trim() || !!busy}
              onClick={() => draw(planes.flatMap((p, i) => (p.image ? [] : [i])))}
            >
              {done ? '남은 겹 이어 그리기' : 'AI로 네 겹 그리기'}
            </button>
          )
        )}
        <hr />
        <h3>{names[active.part]}</h3>
        <div className="row">
          이동 속도
          <i />
          {active.speed ? Math.round(active.speed * 100) + '%' : '고정'}
        </div>
        <input
          type="range"
          aria-label="이동 속도"
          onPointerUp={() => (slide.current = null)}
          onBlur={() => (slide.current = null)}
          disabled={!!busy || active.part === 'sky'}
          value={Math.round(active.speed * 100)}
          onChange={(e) => change(pick, { speed: +e.target.value / 100 })}
        />
        <div className="row">
          대비 낮추기
          <i />
          {active.wash}%
        </div>
        <input
          type="range"
          aria-label="대비 낮추기"
          onPointerUp={() => (slide.current = null)}
          onBlur={() => (slide.current = null)}
          disabled={!!busy}
          value={active.wash}
          max={80}
          onChange={(e) => change(pick, { wash: +e.target.value })}
        />
        <button disabled={!!busy || !scene.text.trim()} onClick={() => draw([pick])}>
          {names[active.part]}만 {active.image ? '다시 ' : ''}그리기
        </button>
        {!!active.speed && active.image && !active.joined && (
          <button disabled={!!busy} onClick={() => draw([pick], true)}>
            양 끝 이어 그리기
          </button>
        )}
        <History
          kind="background"
          part={active.part}
          busy={!!busy}
          load={async (_, r) => apply(pick, r.pictures[0], r.edit?.source)}
          fail={fail}
        />
        {error && <p role="alert">{error}</p>}
        <hr />
        <p>
          {unjoined && !busy
            ? names[unjoined.part] + ' 겹을 고르고 양 끝을 이어 주세요.'
            : done < 4
              ? '움직이는 겹마다 AI가 한 번 더 그려 양 끝을 잇습니다.'
              : land.speed !== 1
                ? `바닥 겹이 ${land.speed ? Math.round(land.speed * 100) + '%' : '고정'}입니다. 걸을 때 발과 땅이 함께 움직이려면 이동 속도를 100%로 맞추세요.`
                : `바닥 겹에서 서는 선(${foot}px)을 조절하고 방 그림에서 ‘서는 선 맞추기’를 눌러 주세요.`}
        </p>
        <hr />
        <h3>게임에서 보기</h3>
        <b>
          {w} × {h}
        </b>
        <p>{d.game?.name ?? d.game?.folderName ?? '옆모습 게임'} · 가로 한 폭 반복</p>
        <select aria-label="크기 비교" value={show} onChange={(e) => choose(e.target.value)}>
          <option value="">캐릭터 숨기기</option>
          {heroes.map((a) => (
            <option value={a.id} key={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {hero && <p>기준 그림 {hero.height}px · 비교용</p>}
      </aside>
      {actions && createPortal(
        <button className="primary" disabled={done < 4 || !!unjoined || !!busy || sent} onClick={send}>
          {busy === '보내는 중'
            ? busy
            : sent
              ? s.sent?.version + '판 보냄'
              : s.sent
                ? '고쳐 보내기'
                : '게임에 보내기'}
        </button>,
        actions
      )}
    </section>
  )
}
