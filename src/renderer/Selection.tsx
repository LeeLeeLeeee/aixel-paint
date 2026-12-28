import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react'
import { canvas, type Session } from './session'

type Point = { x: number; y: number }
type Box = Point & { w: number; h: number }
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
function bounds(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

function lift(image: HTMLCanvasElement, box: Box, path: string) {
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
  return { base, patch, box, path }
}

export function useSelection(
  s: Session,
  ref: RefObject<HTMLCanvasElement | null>,
  lasso: boolean,
  zoom: number,
  placement: CSSProperties
) {
  const picture = s.picture
  const { width, height } = picture
  const [part, set] = useState<ReturnType<typeof lift>>()
  const [box, place] = useState<Box>()
  const [outline, trace] = useState('')
  const drag = useRef<((p: Point, done: boolean) => void) | null>(null)
  const changed =
    part && box && (part.box.x !== box.x || part.box.y !== box.y || part.box.w !== box.w || part.box.h !== box.h)
  useLayoutEffect(() => {
    if (!part || !box) return
    const ctx = ref.current!.getContext('2d')!
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(part.base, 0, 0)
    ctx.drawImage(part.patch, box.x, box.y, box.w, box.h)
  }, [part, box])
  function end(apply: boolean) {
    drag.current = null
    const c = ref.current!
    if (apply && changed) s.edit(canvas(width, height, c))
    else if (part) {
      const ctx = c.getContext('2d')!
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(picture, 0, 0)
    }
    set(undefined)
    place(undefined)
    trace('')
  }
  function shift(b: Box, x: number, y: number) {
    place({ ...b, x: clamp(b.x + x, 0, width - b.w), y: clamp(b.y + y, 0, height - b.h) })
  }
  useLayoutEffect(() => {
    if (!box && !outline) return
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') return end(false)
      if (drag.current || !box || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) return end(true)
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
    return {
      x: clamp(Math.round(((e.clientX - r.left) * width) / r.width), 0, width),
      y: clamp(Math.round(((e.clientY - r.top) * height) / r.height), 0, height)
    }
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || drag.current) return
    const start = point(e)
    const handle = (e.target as SVGElement).dataset.handle
    if (box && !handle) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (box) {
      const right = box.x + box.w,
        bottom = box.y + box.h
      drag.current = (p) => {
        const dx = p.x - start.x,
          dy = p.y - start.y
        if (handle === 'move') return shift(box, dx, dy)
        const left = handle!.includes('w'),
          top = handle!.includes('n')
        place(
          bounds(
            { x: left ? right : box.x, y: top ? bottom : box.y },
            {
              x: left ? clamp(box.x + dx, 0, right - 1) : clamp(right + dx, box.x + 1, width),
              y: top ? clamp(box.y + dy, 0, bottom - 1) : clamp(bottom + dy, box.y + 1, height)
            }
          )
        )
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
      set(lift(picture, b, path))
      place(b)
    }
  }
  const side = 10 / zoom
  const overlay = (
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
        <>
          {lasso && (
            <path
              d={part.path}
              transform={`translate(${box.x} ${box.y}) scale(${box.w / part.box.w} ${box.h / part.box.h}) translate(${-part.box.x} ${-part.box.y})`}
            />
          )}
          <rect data-handle="move" x={box.x} y={box.y} width={box.w} height={box.h} />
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
        </>
      )}
    </svg>
  )
  const options = box ? (
    <>
      <small>
        {box.w} × {box.h} px
      </small>
      <span>안쪽을 끌어 이동 · 모서리로 크기 조절</span>
      <button onClick={() => end(false)} title="Esc">
        취소
      </button>
      <button onClick={() => end(true)} title="Enter" className="applyPart">
        적용
      </button>
    </>
  ) : (
    <span>{lasso ? '옮길 부분을 따라 그리세요.' : '옮길 부분을 사각형으로 드래그하세요.'}</span>
  )
  return { active: !!box || !!outline, overlay, options }
}
