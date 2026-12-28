import { History } from './History'
import { useMemo, useRef, useState } from 'react'
import { canvas, decode, message, png, type Session } from './session'
import { selectedChanges, clearEditHaze, clippedChanges } from '../core/pixels'
import { area } from '../core/resize'
import { cutoutMask } from '../core/looseEdges'
import { Running } from './Running'

function read(c: HTMLCanvasElement) {
  return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
}
// A long bar often comes back squeezed. Keep its actual pixels centred in a square.
function square(image: HTMLCanvasElement, margin: number, mask = false) {
  if (!margin) return image
  const out = canvas(image.width, image.width)
  const ctx = out.getContext('2d')!
  if (mask) ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(image, 0, margin)
  return out
}

function strip(image: HTMLCanvasElement, margin: number) {
  if (!margin) return image
  const out = canvas(image.width, image.height - 2 * margin)
  out.getContext('2d')!.drawImage(image, 0, -margin)
  return out
}

// A UI piece comes back several times larger. The canvas skips pixels at that ratio and frays thin lines.
function shrink(image: HTMLCanvasElement, w: number, h: number) {
  if (image.width <= w) return canvas(w, h, image)
  const out = canvas(w, h)
  const data = new Uint8ClampedArray(area(read(image), image.width, image.height, w, h))
  out.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0)
  return out
}

type Answer = {
  cutId: string
  base: Uint8ClampedArray
  proposal: Uint8ClampedArray
  mask: Uint8ClampedArray
  cut?: ReturnType<typeof clippedChanges>
  wide?: boolean
}
export function useRedraw(s: Session, brush: () => void, hole?: HTMLCanvasElement) {
  const picture = hole ?? s.bottom(s.target),
    { width, height } = picture
  // Bars and buttons. The other pieces are 2:1 or closer to a square.
  const margin = s.selectedPiece && width > 2 * height ? (width - height) / 2 : 0
  const cancelled = useRef(false)
  const layer = useRef<HTMLCanvasElement>(null)
  const [text, write] = useState(''),
    [error, fail] = useState('')
  const [busy, wait] = useState(false),
    [answer, set] = useState<Answer>()
  const [pick, choose] = useState<'mine' | 'ai'>(),
    [split, slide] = useState(50)
  const [size, resize] = useState(84)
  const [marked, mark] = useState(false)
  const original = s.ink
  const required = useMemo(() => hole && cutoutMask(read(original), read(hole)), [original, hole])
  const ready = marked || !!required?.count
  function clear() {
    layer.current!.getContext('2d')!.clearRect(0, 0, width, height)
    mark(false)
    fail('')
  }
  async function submit() {
    const mask = read(layer.current!)
    const selection = canvas(width, height)
    const binary = new ImageData(width, height)
    let count = 0
    for (let i = 0; i < mask.length; i += 4) {
      if (required?.pixels[i + 3]) mask[i + 3] = 255
      const inside = mask[i + 3] >= 128
      if (inside) count++
      binary.data.fill(inside ? 255 : 0, i, i + 3)
      binary.data[i + 3] = 255
    }
    if (!count) {
      fail('먼저 바꿀 곳을 칠해 주세요.')
      return
    }
    selection.getContext('2d')!.putImageData(binary, 0, 0)
    cancelled.current = false
    wait(true)
    fail('')
    choose(undefined)
    slide(50)
    brush()
    try {
      const cut = s.cut
      if (!s.doc.revision) s.changed()
      await s.flush()
      const [source, stencil] = await Promise.all([png(square(picture, margin)), png(square(selection, margin, true))])
      if (cancelled.current) throw Error('그리기를 멈췄습니다.')
      const [bytes] = await window.studio.generate({ text, edit: { cut, source, mask: stencil } })
      await present(cut, bytes, picture, mask, margin)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  async function present(
    cut: string,
    bytes: Uint8Array,
    picture: HTMLCanvasElement,
    mask: Uint8ClampedArray,
    padding: number
  ) {
    const generated = await decode(bytes)
    if (cancelled.current) throw Error('그리기를 멈췄습니다.')
    const sentHeight = height + 2 * padding
    if (Math.abs((generated.width * sentHeight) / (generated.height * width) - 1) > 0.01)
      throw Error('받은 그림의 가로세로 비율이 달라 겹칠 수 없습니다. 다시 부탁해 주세요.')
    const base = read(picture),
      proposal = read(strip(s.selectedPiece ? shrink(generated, width, sentHeight) : canvas(width, sentHeight, generated), padding))
    clearEditHaze(base, proposal)
    if (s.cut !== cut) throw Error('원래 컷에서 제안을 확인해 주세요.')
    set({ cutId: cut, base, proposal, mask, cut: clippedChanges(base, proposal, mask, width) })
  }
  const result = useMemo(() => {
    if (!answer || answer.cutId !== s.cut) return
    const merged = selectedChanges(
      new Uint32Array(answer.base.buffer),
      new Uint32Array(read(picture).buffer),
      new Uint32Array(answer.proposal.buffer),
      answer.wide && answer.cut ? answer.cut.mask : answer.mask,
      pick === 'ai'
    )
    const next = canvas(width, height)
    next
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(merged.pixels.buffer), width, height), 0, 0)
    return { changed: merged.changed, conflicts: merged.conflicts, next }
  }, [answer, picture, pick, width, height, s.cut])
  const remaining = useMemo(() => {
    if (hole && result) return cutoutMask(read(original), read(hole), read(result.next))
  }, [original, hole, result])
  function dismiss() {
    clear()
    set(undefined)
    write('')
    brush()
  }
  const cut = answer?.cut
  const item = s.stack?.[0] ?? s.doc.layers[0]
  const blocked = item.locked || !item.visible || s.layer !== s.stack?.[0]
  const request = <>
    <p>{hole ? '도려낸 자리는 포함했습니다. 더 바꿀 곳만 칠하세요.' : '바꿀 곳만 칠하세요. 보라색은 그림에 남지 않습니다.'}</p>
    <p>
      붓 크기
      <i />
      {size} px
    </p>
    <input
      type="range"
      aria-label="범위 붓 크기"
      min="2"
      max="300"
      value={size}
      onChange={(e) => resize(+e.target.value)}
    />
    <button className="hot" onClick={clear} disabled={!marked}>
      {hole ? '덧칠 지우기' : '범위 지우기'}
    </button>
    {!hole && <><hr /><h3>어떻게 바꿀까요?</h3></>}
    <textarea
      maxLength={1000}
      placeholder={hole ? '예) 빈자리에 짧은 팔을 그려 줘' : '예) 뚜껑만 민트색으로 바꿔 줘'}
      value={text}
      onChange={(e) => write(e.target.value)}
    />
    <p>{ready ? '그림과 선택 범위를 Codex에 보냅니다.' : '먼저 바꿀 곳을 칠해 주세요.'}</p>
    <button className="primary" disabled={!ready || !text.trim() || blocked} onClick={submit}>
      {error ? '다시 부탁하기' : 'AI로 다시 그리기'}
    </button>
  </>
  const running = <Running onStop={() => { cancelled.current = true }} />
  const panel = (
    <div className="edit">
      <h3>칠한 곳만 다시 그리기</h3>
      {busy ? (
        <>
          {running}
          <p>기다리는 동안 손으로 그려도 됩니다. 겹친 곳은 나중에 고릅니다.</p>
        </>
      ) : result ? (
        <>
          <p>{text}</p>
          <hr />
          <h3>전후 비교</h3>
          <p>
            현재 그림
            <i />
            제안 적용
          </p>
          <input type="range" aria-label="전후 비교" value={split} onChange={(e) => slide(+e.target.value)} />
          {answer?.wide && cut ? (
            <b>선택 밖 {cut.added.toLocaleString()}픽셀까지 넓힘</b>
          ) : (
            <b>✓ 선택 밖 변경 없음</b>
          )}
          <p>바뀔 곳 {result.changed.toLocaleString()}픽셀</p>
          {cut && (
            <>
              <p>선택 경계에서 선이 잘릴 수 있는 곳이 {cut.marks.length}곳 있습니다.</p>
              <button
                className="hot"
                onClick={() => {
                  set({ ...answer, wide: !answer.wide })
                  choose(undefined)
                  slide(0)
                }}
              >
                {answer.wide
                  ? '칠한 범위로 되돌리기'
                  : `잘린 곳까지 넓히기 (+${cut.added.toLocaleString()}픽셀)`}
              </button>
            </>
          )}
          {result.conflicts > 0 && (
            <>
              <p role="alert">
                손으로 고친 {result.conflicts.toLocaleString()}픽셀이 겹칩니다. 어느 쪽을 남길까요?
              </p>
              <div className="row conflict" role="group" aria-label="겹친 곳에 남길 그림">
                <button aria-pressed={pick === 'mine'} onClick={() => choose('mine')}>
                  내 그림
                </button>
                <button aria-pressed={pick === 'ai'} onClick={() => choose('ai')}>
                  AI 그림
                </button>
              </div>
            </>
          )}
          <hr />
          <button
            className="primary"
            disabled={blocked || !result.changed || (!!result.conflicts && !pick)}
            onClick={() => {
              if (answer?.cutId !== s.cut) return
              s.edit(result.next, s.stack?.[0])
              dismiss()
            }}
          >
            적용하기
          </button>
          <button onClick={dismiss}>제안 버리기</button>
        </>
      ) : (
        <>
          <History
            kind="edit"
            cut={s.cut}
            busy={busy}
            fail={fail}
            load={async (m, res) => {
              if (!res.edit || m.cut !== s.cut) return
              const source = await decode(res.edit.source)
              // Older bar edits were sent without padding.
              const padding = source.height === height ? 0 : margin
              if (source.width !== width || source.height !== height + 2 * padding)
                throw Error('이 제안을 받은 뒤 컷에 여백이 붙었거나 빠졌습니다. 그때 그림으로 되돌린 뒤 열어 주세요.')
              cancelled.current = false
              const binary = read(strip(await decode(res.edit.mask), padding))
              for (let i = 0; i < binary.length; i += 4) binary[i + 3] = binary[i]
              fail('')
              choose(undefined)
              slide(50)
              write(m.text)
              await present(m.cut, res.pictures[0], strip(source, padding), binary, padding)
            }}
          />
          {request}
        </>
      )}
    </div>
  )
  return {
    layer,
    required,
    remaining,
    marks: answer?.wide ? undefined : cut?.marks,
    busy,
    result,
    panel,
    request,
    running,
    dismiss,
    error,
    size,
    mark,
    split
  }
}
