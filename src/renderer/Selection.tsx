import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import type { Padding } from '../shared/model'
import type { FillArea } from '../core/pixels'
import type { Fill, Paste } from './BatchFill'
import { usePiece } from './Piece'
import { inkBounds } from './layers'
import { ToolIcon } from './common/ToolIcon'
import { canvas, type Session } from './session'

type Point = { x: number; y: number }
type Box = Point & { w: number; h: number; angle: number }
type Patch = { patch: HTMLCanvasElement; box: Box; path: string }
type Copy = { source: Patch; box: Box; pad?: Padding; original?: Paste['original'] }
const clipboard = new WeakMap<Session, Copy>()
// Clipboard coordinates are relative to the original cut, before extra margins.
function rebase(box: Box, from?: Padding, to?: Padding): Box {
  return {
    ...box,
    x: box.x - (from?.left ?? 0) + (to?.left ?? 0),
    y: box.y - (from?.top ?? 0) + (to?.top ?? 0)
  }
}
function sameBox(a: Box, b: Box) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.angle === b.angle
}
function center(b: Box) {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
}
function rotate(x: number, y: number, a: number) {
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
function bounds(a: Point, b: Point): Box {
  return { angle: 0, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

function lift(image: HTMLCanvasElement, box: Box, path: string, lasso: boolean) {
  const { x, y, w, h } = box
  const base = canvas(image.width, image.height, image)
  const ctx = base.getContext('2d')!
  const patch = canvas(w, h)
  const ink = patch.getContext('2d')!
  ink.translate(-x, -y)
  ink.fill(new Path2D(path), 'evenodd')
  const mask = ink.getImageData(0, 0, w, h).data
  const pixels = ctx.getImageData(x, y, w, h)
  const rest = ctx.getImageData(x, y, w, h)
  // Split each pixel once, so moving back to the original position leaves no seam.
  for (let i = 3; i < mask.length; i += 4) {
    if (mask[i] >= 128) rest.data[i] = 0
    else pixels.data[i] = 0
  }
  ink.putImageData(pixels, 0, 0)
  ctx.putImageData(rest, x, y)
  return { base, patch, box, path: lasso ? path : '', region: { x, y, w, h, mask } }
}

function drawPatch(ctx: CanvasRenderingContext2D, patch: HTMLCanvasElement, box: Box) {
  // Always sample the original patch, never the last preview.
  const c = center(box)
  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate(box.angle)
  ctx.drawImage(patch, -box.w / 2, -box.h / 2, box.w, box.h)
  ctx.restore()
}

// A rotated rectangle can extend past the frame while every painted pixel still fits.
export function cutsInk(patch: HTMLCanvasElement, box: Box, width: number, height: number) {
  const c = center(box)
  const cos = Math.cos(box.angle), sin = Math.sin(box.angle)
  const horizontal = (Math.abs(cos) * box.w + Math.abs(sin) * box.h) / 2
  const vertical = (Math.abs(sin) * box.w + Math.abs(cos) * box.h) / 2
  if (c.x >= horizontal && c.x + horizontal <= width && c.y >= vertical && c.y + vertical <= height) return false
  const { data } = patch.getContext('2d')!.getImageData(0, 0, patch.width, patch.height)
  const dx = box.w / patch.width, dy = box.h / patch.height
  const rx = (Math.abs(cos) * dx + Math.abs(sin) * dy) / 2 - 1e-6
  const ry = (Math.abs(sin) * dx + Math.abs(cos) * dy) / 2 - 1e-6
  for (let p = 0; p < data.length / 4; p++) {
    if (!data[4*p + 3]) continue
    const u = (p % patch.width + 0.5) * dx - box.w / 2
    const v = (Math.floor(p / patch.width) + 0.5) * dy - box.h / 2
    const x = c.x + u * cos - v * sin, y = c.y + u * sin + v * cos
    if (x < rx || x + rx > width || y < ry || y + ry > height) return true
  }
  return false
}

export function useSelection(
  s: Session,
  ref: RefObject<HTMLCanvasElement | null>,
  lasso: boolean,
  zoom: number,
  placement: CSSProperties,
  startPaste: () => void,
  blocked: boolean,
  batch: (action: Paste | Fill) => void,
  fill: Fill | undefined,
  replacement: Pick<Fill, 'color' | 'opacity' | 'tolerance'>,
  merged: RefObject<HTMLCanvasElement | null>,
  renderStack: () => void
) {
  const picture = s.ink
  const { width, height } = picture
  const [part, set] = useState<Patch & { base: HTMLCanvasElement; region?: FillArea }>()
  const [sampling, sample] = useState(false)
  const [box, place] = useState<Box>()
  const [outline, trace] = useState('')
  const drag = useRef<((p: Point, done: boolean) => void) | null>(null)
  const pasted = part?.base === picture
  const frame = s.motion?.frames[s.selected]
  const piece = usePiece(s, part, !!box && !!part && !sameBox(part.box, box))
  const changed = part && box && (pasted || piece.changed)
  const floating = useRef<HTMLCanvasElement>(null)
  const mark = useRef<HTMLCanvasElement>(null)
  const region = frame && !changed && part?.region ? {
    ...part.region,
    x: part.region.x - (frame.pad?.left ?? 0),
    y: part.region.y - (frame.pad?.top ?? 0)
  } : undefined
  useLayoutEffect(() => {
    if (!part || !box) return
    if (piece.side !== 'same') {
      const layer = floating.current ??= canvas(width, height)
      const ctx = layer.getContext('2d')!
      ctx.clearRect(0, 0, width, height)
      drawPatch(ctx, part.patch, box)
      piece.preview(merged.current ?? ref.current!, piece.base!, layer)
      return
    }
    const ctx = ref.current!.getContext('2d')!
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(piece.base!, 0, 0)
    drawPatch(ctx, part.patch, box)
    renderStack()
  }, [part, box, piece.base, piece.side])
  useLayoutEffect(() => {
    if (!piece.mark || !mark.current) return
    const ctx = mark.current.getContext('2d')!
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(piece.mark.mark, piece.mark.x, piece.mark.y)
  }, [piece.mark])
  useLayoutEffect(() => {
    s.unapplied = !!changed
    return () => {
      s.unapplied = false
    }
  }, [s, changed])
  function end(apply: boolean) {
    drag.current = null
    const c = ref.current!
    if (apply && changed && part && box && cutsInk(part.patch, box, width, height) &&
        !confirm('캔버스 밖으로 나간 부분이 잘립니다. 그대로 적용할까요?')) return
    if (apply && changed && piece.side !== 'same') {
      s.edit(piece.base!, s.layer, { side: piece.side, image: floating.current! })
    } else if (apply && changed) s.edit(canvas(width, height, c))
    else if (part) {
      const ctx = c.getContext('2d')!
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(picture, 0, 0)
      renderStack()
    }
    floating.current = null
    piece.reset()
    sample(false)
    set(undefined)
    place(undefined)
    trace('')
  }
  function copy() {
    if (!part || !box) return
    const { patch, box: original, path } = part
    const wholeLayer = s.layer && s.layer !== s.stack?.[0] && !inkBounds(part.base)
    clipboard.set(s, {
      source: { patch, box: original, path }, box, pad: frame?.pad,
      original: changed ? undefined : { cut: s.cut, picture, layer: wholeLayer ? s.layer?.id : undefined }
    })
    if (!changed) end(false)
    else set({ ...part })
  }
  function paste() {
    const saved = clipboard.get(s)
    if (!saved || blocked || part) return
    startPaste()
    set({ ...saved.source, base: picture })
    shift(rebase(saved.box, saved.pad, frame?.pad), 0, 0)
  }
  function remove() {
    if (!part) return
    if (!pasted) s.edit(part.base)
    end(false)
  }
  function shift(b: Box, x: number, y: number) {
    place({ ...b, x: clamp(b.x + x, 0, width - b.w), y: clamp(b.y + y, 0, height - b.h) })
  }
  useLayoutEffect(() => {
    if (blocked || (!part && !outline && !clipboard.has(s))) return
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.altKey || (e.shiftKey && (e.metaKey || e.ctrlKey))) return
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('dialog,textarea,input:not([type=range]),select,[contenteditable]')
      )
        return
      if (e.key === 'Escape') return end(false)
      if (sampling) return
      if (!drag.current && (e.metaKey || e.ctrlKey)) {
        if (e.code === 'KeyC' && box) {
          e.preventDefault()
          copy()
        }
        if (e.code === 'KeyV' && !part && clipboard.has(s)) {
          e.preventDefault()
          paste()
        }
        return
      }
      if (drag.current || !box) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        return remove()
      }
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))) {
        e.preventDefault()
        return end(true)
      }
      const step = e.shiftKey ? 10 : 1
      if (!e.key.startsWith('Arrow') || e.target instanceof HTMLSelectElement) return
      e.preventDefault()
      shift(
        box,
        e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0,
        e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0
      )
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function point(e: PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    if (box)
      return {
        x: Math.round(((e.clientX - r.left) * width) / r.width),
        y: Math.round(((e.clientY - r.top) * height) / r.height)
      }
    return {
      x: clamp(Math.round(((e.clientX - r.left) * width) / r.width), 0, width),
      y: clamp(Math.round(((e.clientY - r.top) * height) / r.height), 0, height)
    }
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || drag.current) return
    if (sampling && region && part?.region) {
      const r = e.currentTarget.getBoundingClientRect()
      const px = Math.floor(((e.clientX - r.left) * width) / r.width)
      const py = Math.floor(((e.clientY - r.top) * height) / r.height)
      const x = px - part.region.x
      const y = py - part.region.y
      if (x < 0 || y < 0 || x >= region.w || y >= region.h || region.mask[(y * region.w + x) * 4 + 3] < 128) return
      const source = picture.getContext('2d')!.getImageData(px, py, 1, 1).data
      if (source[3] <= replacement.tolerance) return
      batch({ before: picture, after: picture, source, region, ...replacement })
      return
    }
    const start = point(e)
    const handle = (e.target as SVGElement).dataset.handle
    if (box && !handle) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (box) {
      const c = center(box)
      const angle = (p: Point) => Math.atan2(p.y - c.y, p.x - c.x)
      drag.current = (p) => {
        const dx = p.x - start.x,
          dy = p.y - start.y
        if (handle === 'move') return shift(box, dx, dy)
        if (handle === 'rotate') {
          const a = box.angle + angle(p) - angle(start)
          place({ ...box, angle: Math.atan2(Math.sin(a), Math.cos(a)) })
          return
        }
        // Resize in local coordinates, keeping the opposite corner fixed.
        const delta = rotate(dx, dy, -box.angle)
        const sx = handle!.includes('w') ? -1 : 1,
          sy = handle!.includes('n') ? -1 : 1
        const w = clamp(box.w + sx * Math.round(delta.x), 1, width)
        const h = clamp(box.h + sy * Math.round(delta.y), 1, height)
        const offset = rotate((sx * (w - box.w)) / 2, (sy * (h - box.h)) / 2, box.angle)
        shift({ x: c.x - w / 2, y: c.y - h / 2, w, h, angle: box.angle }, offset.x, offset.y)
      }
      return
    }
    let line = 'M' + start.x + ' ' + start.y
    trace(line)
    let lo = start,
      hi = start
    drag.current = (p, done) => {
      line += 'L' + p.x + ' ' + p.y
      lo = { x: Math.min(lo.x, p.x), y: Math.min(lo.y, p.y) }
      hi = { x: Math.max(hi.x, p.x), y: Math.max(hi.y, p.y) }
      const b = lasso ? bounds(lo, hi) : bounds(start, p)
      const path = lasso ? line + 'Z' : 'M' + start.x + ' ' + start.y + 'H' + p.x + 'V' + p.y + 'H' + start.x + 'Z'
      trace(done ? '' : path)
      if (!done || !b.w || !b.h) return
      set(lift(picture, b, path, lasso))
      place(b)
    }
  }
  const side = 10 / zoom
  const panel = box && part?.region && !sampling && <aside className="piecePanel">
    {piece.panel}
    <div className="row pieceActions">
      <button onClick={() => end(false)} title="Esc">취소</button>
      <button onClick={() => end(true)} title="Enter" className="primary">적용</button>
    </div>
  </aside>
  const overlay = (<>
    {piece.mark && <canvas className="mask" style={placement} width={width} height={height} ref={mark} />}
    <svg
      className="selection"
      viewBox={'0 0 ' + width + ' ' + height}
      style={placement}
      onPointerDown={down}
      onPointerMove={(e) => drag.current?.(point(e), false)}
      onPointerUp={(e) => {
        drag.current?.(point(e), true)
        drag.current = null
      }}
      onLostPointerCapture={() => {
        drag.current = null
        trace('')
      }}
    >
      {outline && <path d={outline} />}
      {box && part && (
        <g pointerEvents={sampling ? 'none' : undefined} transform={`rotate(${(box.angle * 180) / Math.PI} ${center(box).x} ${center(box).y})`}>
          {part.path && (
            <path
              d={part.path}
              transform={`translate(${box.x} ${box.y}) scale(${box.w / part.box.w} ${box.h / part.box.h}) translate(${-part.box.x} ${-part.box.y})`}
            />
          )}
          <rect data-handle="move" x={box.x} y={box.y} width={box.w} height={box.h} />
          {['nw', 'ne', 'se', 'sw'].map((h) => (
            <circle
              key={h}
              data-handle="rotate"
              cx={box.x + (h[1] === 'w' ? -side : box.w + side)}
              cy={box.y + (h[0] === 'n' ? -side : box.h + side)}
              r={side * 1.35}
            >
              <title>끌어서 회전</title>
            </circle>
          ))}
          {['nw', 'ne', 'se', 'sw'].map((h) => (
            <rect
              key={h}
              data-handle={h}
              style={{ cursor: h + '-resize' }}
              x={box.x + (h[1] === 'w' ? 0 : box.w) - side / 2}
              y={box.y + (h[0] === 'n' ? 0 : box.h) - side / 2}
              width={side}
              height={side}
            />
          ))}
        </g>
      )}
    </svg>
  </>)
  const saved = clipboard.get(s)
  const multi = saved && s.motion?.frames[s.selected] && (
    <button
      className="batchOffer"
      disabled={blocked}
      onClick={() =>
        batch({
          draw: (ctx, pad) => {
            const dest = box ? rebase(box, frame?.pad, pad) : rebase(saved.box, saved.pad, pad)
            drawPatch(ctx, saved.source.patch, dest)
            return cutsInk(saved.source.patch, dest, ctx.canvas.width, ctx.canvas.height)
          },
          original: !box || sameBox(box, rebase(saved.box, saved.pad, frame?.pad)) ? saved.original : undefined
        })
      }
    >
      모든 컷에 붙이기
    </button>
  )
  const limited = region && (
    <button className="batchOffer" onClick={() => fill ? batch({ ...fill, region }) : sample(true)}>
      선택 안 색 바꾸기
    </button>
  )
  const options = sampling ? (
    <>
      <span>바꿀 색 찍기</span>
      <button onClick={() => sample(false)}>돌아가기</button>
    </>
  ) : box ? (
    <>
      <small>
        {box.w} × {box.h} px　{Math.round((box.angle * 180) / Math.PI)}°
      </small>
      {limited || (pasted && multi ? multi : <span className="rotateHint">모서리 밖을 끌어 회전</span>)}
      <button title="복사 (⌘C)" onClick={copy}>
        <ToolIcon name="frame_copy" />
        {box === saved?.box ? '복사됨' : '복사'}
      </button>
      <button title="지우기 (Delete)" onClick={remove}>
        <ToolIcon name="trash" />
        지우기
      </button>
      {!panel && <>
      <button onClick={() => end(false)} title="Esc">
        취소
      </button>
      <button onClick={() => end(true)} title="Enter" className="applyPart">
        적용
      </button>
      </>}
    </>
  ) : (
    <>
      {saved && (
        <button disabled={blocked} title="같은 자리에 붙이기 (⌘V)" onClick={paste}>
          <ToolIcon name="paste" />
          붙이기
        </button>
      )}
      {multi}
      <span>{lasso ? '옮길 부분을 따라 그리세요.' : '옮길 부분을 사각형으로 드래그하세요.'}</span>
    </>
  )
  return { active: !!box || !!outline, dragging: drag, sampling, overlay, options, panel, cancel: () => end(false) }
}
