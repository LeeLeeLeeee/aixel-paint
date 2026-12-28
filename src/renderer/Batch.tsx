import { memo, useState, useRef, type PointerEvent } from 'react'
import { grid, windows, type Box } from '../core/batch'
import type { ArtResult, Crop } from '../shared/model'
import { clearEditHaze, selectedChanges } from '../core/pixels'
import { canvas, png, decode, message, type Session } from './session'
import type { Sheet } from './jump'
import { Picture } from './Draw'
import { History } from './History'
import { Running } from './Running'

const Image = memo(Picture)
function pack(frames: HTMLCanvasElement[], boxes: Box[], crops?: Crop[]) {
  // Old answers store the complete sheet of 512 px squares, including unmarked frames.
  const { cols, rows, w, h } = crops
    ? grid(crops.length)
    : { cols: frames.length === 8 ? 4 : 3, rows: 2, w: 512, h: 512 }
  const source = canvas(cols * w, rows * h),
    mask = canvas(source.width, source.height)
  const pen = source.getContext('2d')!,
    select = mask.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  select.fillRect(0, 0, mask.width, mask.height)
  select.fillStyle = '#fff'
  const tiles = (crops ?? frames.map((_, i) => ({ i, x: 0, y: 0 }))).map(({ i, x: sx, y: sy }, n) => {
    const picture = frames[i]
    if (!picture || sx >= picture.width || sy >= picture.height) throw Error('요청한 뒤 컷이 바뀌었습니다.')
    const x = (n % cols) * w,
      y = Math.floor(n / cols) * h
    const sw = crops ? w : picture.width,
      sh = crops ? h : picture.height
    pen.drawImage(picture, sx, sy, sw, sh, x, y, w, h)
    for (const b of boxes) if (b.i === i) select.fillRect(x + b.x - sx, y + b.y - sy, b.w, b.h)
    return { i, x, y, sx, sy, sw, sh }
  })
  return { source, mask, tiles, w, h, cols, rows }
}

async function edit(
  s: Session,
  boxes: Box[],
  text: string,
  stopped: () => boolean,
  archive?: ArtResult
): Promise<Sheet> {
  await s.flush()
  const motion = structuredClone(s.motion!),
    frames = s.bottomFrames
  const crops = archive ? archive.edit?.crops : windows(frames, boxes)
  const { source, mask, tiles, w: tw, h: th, cols, rows } = pack(frames, boxes, crops)
  const bytes = await png(source)
  const saved = archive?.edit
  if (
    archive &&
    (!saved || bytes.length !== saved.source.length || bytes.some((v, i) => v !== saved.source[i]))
  )
    throw Error('요청한 뒤 그림이 바뀌었습니다. 이전 그림으로 되돌린 뒤 열어 주세요.')
  const selection = saved ? await decode(saved.mask) : mask
  const stencil = await png(mask)
  if (stopped()) throw Error('그리기를 멈췄습니다.')
  const result =
    archive?.pictures ??
    (await window.studio.generate({
      text: `${text.trim()}\nReturn exactly ${source.width}x${source.height} pixels. These are intentionally cropped details. Keep ${cols} columns and ${rows} rows in exactly the same positions. Do not zoom, reframe or complete the characters. Apply the same correction to each selected area.`,
      edit: { cut: motion.id, crops, source: bytes, mask: stencil }
    }))
  const answer = await decode(result[0]),
    rx = answer.width / source.width,
    ry = answer.height / source.height
  if (Math.abs(rx / ry - 1) > 0.01) throw Error('받은 그림의 칸 비율이 다릅니다. 다시 요청해 주세요.')
  if (crops && (rx < 1 || ry < 1))
    throw Error('받은 그림이 작아 고친 곳이 흐려집니다. 컷 수를 줄여 다시 요청해 주세요.')
  if (!answer.getContext('2d')!.getImageData(0, 0, answer.width, answer.height).data.some((v, k) => k % 4 === 3 && v > 8))
    throw Error('받은 그림이 비어 있습니다. 다시 요청해 주세요.')
  for (const { i, x, y, sx, sy, sw, sh } of tiles) {
    const frame = frames[i],
      { width: w, height: h } = frame
    const next = canvas(w, h),
      ctx = next.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(selection, x, y, tw, th, sx, sy, sw, sh)
    const maskData = ctx.getImageData(0, 0, w, h).data
    let selected = false
    for (let k = 3; k < maskData.length; k += 4) {
      maskData[k] = maskData[k - 3]
      if (maskData[k]) selected = true
    }
    if (!selected) continue
    ctx.clearRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(answer, x * rx, y * ry, tw * rx, th * ry, sx, sy, sw, sh)
    const before = frame.getContext('2d')!.getImageData(0, 0, w, h)
    const after = ctx.getImageData(0, 0, w, h)
    clearEditHaze(before.data, after.data)
    const base = new Uint32Array(before.data.buffer)
    const merged = selectedChanges(base, base, new Uint32Array(after.data.buffer), maskData, false)
    if (!merged.changed) continue
    base.set(merged.pixels)
    ctx.putImageData(before, 0, 0)
    frames[i] = next
    motion.frames[i].image = crypto.randomUUID()
  }
  return { frames, motion, ground: s.doc.ground! }
}

export function useBatch(s: Session, hold: (v: boolean) => void, propose: (sheet: Sheet) => void) {
  const [active, setActive] = useState(false),
    [busy, wait] = useState(false)
  const [boxes, set] = useState<Box[]>([]),
    [text, write] = useState(''),
    [error, fail] = useState('')
  const drag = useRef<{ x: number; y: number } | null>(null)
  const stopped = useRef(false)
  const i = s.selected,
    marked = new Set(boxes.filter((b) => b.w && b.h).map((b) => b.i))
  const { width, height } = s.bottom(s.target),
    ratio = width / height
  const point = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const coord = (v: number, size: number) => Math.max(0, Math.min(size, Math.round(size * v)))
    return {
      x: coord((e.clientX - r.left) / r.width, width),
      y: coord((e.clientY - r.top) / r.height, height)
    }
  }
  function close() {
    setActive(false)
    set([])
    fail('')
  }
  async function run(archive?: ArtResult) {
    stopped.current = false
    wait(true)
    fail('')
    try {
      const next = await edit(s, boxes, text, () => stopped.current, archive)
      const first = next.motion.frames.findIndex((f, n) => f.image !== s.motion!.frames[n].image)
      if (first < 0) throw Error('선택한 곳에 바뀐 그림이 없습니다.')
      s.select(first)
      propose(next)
      close()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  const pct = (v: number, size: number) => (100 * v) / size + '%'
  return {
    active,
    busy,
    marked,
    start: () => {
      // Undo can return to the standing picture, which is not one of the cuts.
      if (s.selected < 0) s.select(0)
      hold(true)
      setActive(true)
    },
    center: active ? (
      <section className="batch">
        <h3>{i + 1}번째 컷 · 고칠 곳을 드래그하세요</h3>
        <div
          className="batchArea"
          style={{ aspectRatio: ratio, width: `min(100cqw,calc((100cqh - 35px)*${ratio}))` }}
          inert={busy}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = point(e)
            set([...boxes, { i, ...drag.current, w: 0, h: 0 }])
          }}
          onPointerMove={(e) => {
            const a = drag.current
            if (!a || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const b = point(e)
            set((list) => [
              ...list.slice(0, -1),
              {
                i,
                x: Math.min(a.x, b.x),
                y: Math.min(a.y, b.y),
                w: Math.abs(a.x - b.x),
                h: Math.abs(a.y - b.y)
              }
            ])
          }}
          onLostPointerCapture={() => {
            drag.current = null
            set((list) => list.filter((b) => b.w && b.h))
          }}
        >
          <Image source={s.bottom(s.target)} height={600} />
          {boxes.map(
            (b, n) =>
              b.i === i && (
                <span
                  key={n}
                  style={{
                    left: pct(b.x, width),
                    top: pct(b.y, height),
                    width: pct(b.w, width),
                    height: pct(b.h, height)
                  }}
                />
              )
          )}
        </div>
      </section>
    ) : null,
    panel: active ? (
      <>
        <h3>여러 컷 고치기</h3>
        <p>아래에서 컷을 바꿔 가며 같은 부분을 고르세요. 고른 곳만 바뀝니다.</p>
        <button disabled={busy || !marked.has(i)} onClick={() => set(boxes.filter((b) => b.i !== i))}>
          이 컷 선택 지우기
        </button>
        <textarea
          aria-label="함께 고칠 내용"
          maxLength={800}
          disabled={busy}
          value={text}
          placeholder="예) 떨어진 포도알을 몸과 같은 포도주색으로 바꿔 주세요."
          onChange={(e) => write(e.target.value)}
        />
        {error && <p className="warn">{error}</p>}
        <History kind="edit" cut={s.motion!.id} busy={busy} load={(_, result) => run(result)} fail={fail} />
        {busy ? (
          <Running
            onStop={() => {
              stopped.current = true
            }}
          />
        ) : (
          <>
            <button
              onClick={() => {
                close()
                hold(false)
              }}
            >
              취소
            </button>
            <button className="primary" disabled={!marked.size || !text.trim()} onClick={() => void run()}>
              {marked.size}컷 함께 고치기
            </button>
          </>
        )}
      </>
    ) : null
  }
}
