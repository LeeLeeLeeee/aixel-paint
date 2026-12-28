import { useGuide } from './GuideEditor'
import { LayerPanel } from './LayerPanel'
import { compose, inkBounds } from './layers'
import { useSelection } from './Selection'
import { BatchCuts, type Fill, type Paste } from './BatchFill'
import { backgroundFills } from './BackgroundNotice'
import { Palette, recentColors, rememberColor } from './Palette'
import { brushStroke, penRadius, steady, type Tip } from '../core/brush'
import { hex, rgb } from '../core/color'
import { turnHeight } from '../core/turn'
import { motionNames } from '../shared/model'
import { useRedraw } from './Redraw'
import { clearBackground, fillRegion } from '../core/pixels'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { canvas, type Session } from './session'
import { area } from '../core/resize'
import { ToolIcon } from './common/ToolIcon'

export function Picture({ source, height }: { source: HTMLCanvasElement; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!,
      w = source.width,
      h = source.height
    c.height = height ? Math.max(1, Math.round(height)) : h
    c.width = Math.max(1, Math.round((w * c.height) / h))
    const ctx = c.getContext('2d')!
    if (c.height === h) {
      ctx.drawImage(source, 0, 0)
      return
    }
    const pixels = source.getContext('2d')!.getImageData(0, 0, w, h).data
    ctx.putImageData(new ImageData(area(pixels, w, h, c.width, c.height), c.width, c.height), 0, 0)
  }, [source, height])
  return <canvas ref={ref} />
}
const tools = {
  brush: '붓',
  erase: '지우개',
  fill: '채우기',
  drop: '색 집기',
  select: '사각 선택',
  lasso: '올가미',
  hand: '손',
  clear: '배경 지우기',
  spark: '부분 수정'
}
type Tool = keyof typeof tools
const icons = {
  brush: 'brush',
  erase: 'eraser',
  fill: 'fill',
  drop: 'picker',
  select: 'select',
  lasso: 'lasso',
  hand: 'hand',
  clear: 'bg_erase',
  spark: 'wand'
} as const
export type Settings = {
  tool: Tool
  size: number
  opacity: number
  softness: number
  smoothing: number
  pressure: boolean
  tolerance: number
  paper: string
  manual?: number
  pan: number[]
}
const papers = ['#f1eadd', '#ffffff', '#302939', 'transparent']
export function Draw({
  s,
  onBusy,
  eraseAt,
  start,
  onion,
  controls,
  kept
}: {
  eraseAt?: [number, number]
  s: Session
  onBusy: (v: boolean) => void
  start?: Tool
  onion?: boolean
  controls?: React.ReactNode
  // Playback closes the editor. Reopen it with the same tool and view.
  kept?: { current?: Settings }
}) {
  const last = kept?.current
  const { doc, ink: picture } = s,
    layer = s.layer ?? doc.layers[0],
    h = doc.game?.screenHeight ?? 1080
  const shownHeight = doc.turn ? Math.round(turnHeight(doc.outputHeight)) : doc.outputHeight
  const [tool, pick] = useState<Tool>(
      last?.tool ?? start ?? (eraseAt ? 'erase' : doc.ui || doc.stage || doc.turn ? 'spark' : 'brush')
    ),
    [size, resize] = useState(last?.size ?? (eraseAt ? 4 : 14)),
    [softness, soften] = useState(last?.softness ?? 0),
    [smoothing, smooth] = useState(last?.smoothing ?? 0),
    [pressure, press] = useState(last?.pressure ?? false),
    [opacity, fade] = useState(last?.opacity ?? 100)
  const [color, tint] = useState(() => recentColors()[0]),
    [paper, bg] = useState(last?.paper ?? (eraseAt ? papers[2] : papers[3]))
  const stage = useRef<HTMLElement>(null)
  const [fit, setFit] = useState(1)
  const [manual, scale] = useState<number | undefined>(eraseAt ? 6 : last?.manual)
  const zoom = manual ?? fit
  useLayoutEffect(() => {
    const el = stage.current!
    const update = () =>
      setFit(Math.min(8, (el.clientHeight - 16) / picture.height, (el.clientWidth - 16) / picture.width))
    const observer = new ResizeObserver(update)
    observer.observe(el)
    update()
    return () => observer.disconnect()
  }, [picture.width, picture.height])
  const [fill, offer] = useState<Fill>()
  const [sample, setSample] = useState<Record<string, boolean>>({})
  const allLines = tool === 'fill' && !!s.layer && (sample[s.layer.id] ?? !inkBounds(picture))
  const [batch, showBatch] = useState<Fill | Paste>()
  const [tolerance, threshold] = useState(last?.tolerance ?? 26)
  const [pan, move] = useState(
    eraseAt ? [(picture.width / 2 - eraseAt[0]) * zoom, (picture.height / 2 - eraseAt[1]) * zoom] : (last?.pan ?? [0, 0])
  )
  useLayoutEffect(() => {
    if (kept) kept.current = { tool, size, opacity, softness, smoothing, pressure, tolerance, paper, manual, pan }
  })
  const ref = useRef<HTMLCanvasElement>(null)
  const redraw = useRedraw(s, () => pick('brush'))
  useLayoutEffect(() => {
    redraw.mark(false)
  }, [s.cut, s.stack?.[0].id])
  const bottom = s.layer === s.stack?.[0]
  useLayoutEffect(() => {
    if (tool === 'spark' && (!bottom || layer.locked || !layer.visible)) pick('brush')
  }, [bottom, layer.locked, layer.visible, tool])
  const merged = useRef<HTMLCanvasElement>(null)
  function renderStack() {
    if (merged.current && s.stack) compose(s, merged.current, s.stack, l => l === s.layer ? ref.current! : s.image(l.image)!)
  }
  const selecting = tool === 'spark'
  const preview = redraw.result
  const placement = {
    width: picture.width * zoom,
    height: picture.height * zoom,
    transform: 'translate(' + pan[0] + 'px,' + pan[1] + 'px)'
  }
  const selectingPixels = tool === 'select' || tool === 'lasso'
  const [drawing, draw] = useState(false)
  const painting = redraw.busy || !!preview || !!batch || drawing
  const latest = fill?.after === picture ? fill : undefined
  const selection = useSelection(
    s, ref, tool === 'lasso', zoom, placement, () => pick('select'), painting || !layer.visible || layer.locked,
    showBatch, latest, { color, opacity: opacity / 100, tolerance }, merged, renderStack
  )
  const guide = useGuide(s, !!controls && !doc.turn && s.motion?.kind === 'walk' && !preview && !selecting,
    painting || selection.active, placement)
  const busy = painting || selection.active || !!guide.dragging
  useLayoutEffect(() => onBusy(busy), [busy, onBusy])
  const coords = useRef<HTMLOutputElement>(null)
  useLayoutEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || drag.current || preview || selection.active || guide.dragging) return
      if (e.target instanceof HTMLElement && e.target.closest('dialog,textarea,input:not([type=range],[type=color]),select,[contenteditable]')) return
      if (e.code === 'KeyB') pick('brush')
      if (e.code === 'KeyE') pick('erase')
      if (e.code === 'KeyG') pick('fill')
      if (e.code === 'KeyI') pick('drop')
      if (['KeyB', 'KeyE', 'KeyG', 'KeyI'].includes(e.code)) guide.release()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [preview, selection.active, guide.dragging])
  useLayoutEffect(() => {
    // Moving to another cut, playing or undoing mid-stroke would drop the stroke or save it to that cut.
    function guard(e: KeyboardEvent) {
      if (!drag.current && !selection.dragging.current) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', guard, true)
    return () => window.removeEventListener('keydown', guard, true)
  }, [selection.dragging])
  const tail = useRef<(() => void) | null>(null)
  const drag = useRef<((e: PointerEvent) => void) | null>(null)
  useLayoutEffect(() => {
    const c = ref.current!
    c.width = picture.width
    c.height = picture.height
    c.getContext('2d', { willReadFrequently: true })!.drawImage(picture, 0, 0)
  }, [doc, picture])
  useLayoutEffect(() => {
    if (!selection.active && !drawing) renderStack()
  }, [s.picture, picture, s.layer, selecting, preview])
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || drag.current || preview || selectingPixels) return
    const c = e.currentTarget,
      ctx = (selecting ? redraw.layer.current! : c).getContext('2d')!,
      r = c.getBoundingClientRect()
    c.setPointerCapture(e.pointerId)
    const x = ((e.clientX - r.left) * c.width) / r.width,
      y = ((e.clientY - r.top) * c.height) / r.height
    if (tool === 'hand') {
      drag.current = (m) => move([pan[0] + m.clientX - e.clientX, pan[1] + m.clientY - e.clientY])
      return
    }
    if (!layer.visible) return
    if (tool === 'drop') {
      const [a, b, d, alpha] = (s.stack ? s.picture.getContext('2d')! : ctx).getImageData(x, y, 1, 1).data
      if (alpha) tint(hex([a, b, d]))
      pick('brush')
      return
    }
    if (layer.locked) return
    if (tool === 'clear' || tool === 'fill') {
      const data = ctx.getImageData(0, 0, c.width, c.height)
      const seed = Math.floor(y) * c.width + Math.floor(x)
      const lines = allLines ? s.picture.getContext('2d')!.getImageData(0, 0, c.width, c.height).data : data.data
      const source = lines.slice(seed * 4, seed * 4 + 4)
      const changed =
        tool === 'fill'
          ? fillRegion(lines, c.width, seed, tolerance, rgb(color), opacity / 100, data.data)
          : clearBackground(data.data, c.width, seed, tolerance)
      if (!changed) return
      if (allLines && s.layer) setSample({ ...sample, [s.layer.id]: true })
      if (tool === 'fill') rememberColor(color)
      const next = canvas(c.width, c.height)
      next.getContext('2d')!.putImageData(data, 0, 0)
      if (tool === 'fill' && !allLines && source[3] <= tolerance) backgroundFills.add(next)
      if (tool === 'fill' && !allLines && source[3] > tolerance && s.motion?.frames[s.selected]) {
        offer({ before: picture, after: next, source, color, opacity: opacity / 100, tolerance })
      }
      s.edit(next)
      if (backgroundFills.has(next)) backgroundFills.add(s.picture)
      return
    }
    const diameter = selecting ? redraw.size : size,
      ink = selecting ? '#803eda' : color
    draw(true)
    ctx.save()
    ctx.lineWidth = diameter
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = ink
    ctx.globalAlpha = selecting ? 1 : opacity / 100
    ctx.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over'
    const pen = !selecting && pressure && e.pointerType === 'pen'
    let last = { x, y, radius: penRadius(diameter, e.pressure, pen) }
    // Separate canvas lines would darken where they overlap.
    const shade = !selecting && (softness || pen || opacity < 100)
      ? brushStroke(ctx, last, softness, rgb(ink), tool === 'erase', opacity / 100)
      : undefined
    function line(p: Tip) {
      if (shade) shade(p)
      else {
        ctx.beginPath()
        ctx.moveTo(last.x, last.y)
        ctx.lineTo(p.x, p.y)
        ctx.stroke()
      }
      last = p
    }
    if (shade) shade(last)
    else {
      ctx.fillStyle = ink
      ctx.beginPath()
      ctx.arc(x, y, diameter / 2, 0, Math.PI * 2)
      ctx.fill()
    }
    renderStack()
    drag.current = (m) => {
      const next = {
        x: ((m.clientX - r.left) * c.width) / r.width,
        y: ((m.clientY - r.top) * c.height) / r.height,
        radius: penRadius(diameter, m.pressure, pen)
      }
      if (!smoothing || selecting) return line(next)
      line(steady(last, next, smoothing))
      tail.current = () => line(next)
    }
  }
  function finish() {
    if (!drag.current) return
    drag.current = null
    tail.current?.()
    tail.current = null
    draw(false)
    if (tool === 'hand') return
    if (selecting) {
      redraw.layer.current!.getContext('2d')!.restore()
      redraw.mark(true)
      return
    }
    const c = ref.current!
    c.getContext('2d')!.restore()
    s.edit(canvas(c.width, c.height, c))
    if (tool === 'brush') rememberColor(color)
  }
  function zoomTo(v?: number) {
    scale(v === undefined ? undefined : Math.max(0.025, Math.min(8, v)))
    move([0, 0])
  }
  function neighbor(delta: number) {
    const frames = s.motion!.frames
    const current = frames[s.selected]
    let i = s.selected + delta
    if (s.active === 'walk') i = (i + frames.length) % frames.length
    const frame = frames[i]
    if (!frame) return null
    const source = s.frames[i]
    const dx =
      ((current.foot[0] - frame.foot[0]) * doc.width) / doc.outputWidth +
      (current.pad?.left ?? 0) -
      (frame.pad?.left ?? 0)
    const dy =
      ((current.foot[1] - frame.foot[1]) * doc.height) / doc.outputHeight +
      (current.pad?.top ?? 0) -
      (frame.pad?.top ?? 0)
    return (
      <div className={'neighbor ' + (delta < 0 ? 'prev' : 'next')} style={{ ...placement }}>
        <div
          style={{
            width: source.width * zoom,
            height: source.height * zoom,
            transform: 'translate(' + dx * zoom + 'px,' + dy * zoom + 'px)'
          }}
        >
          <Picture source={source} />
        </div>
      </div>
    )
  }
  const cut = s.selected < 0 ? '기준 그림' : motionNames[s.active] + ' ' + (s.selected + 1) + '컷'
  const frame = controls && !preview ? s.motion?.frames[s.selected] : undefined
  const brushing = tool === 'brush' || tool === 'erase'
  const editor = (
    <div className="drawEditor">
      <div className="rail" inert={!!preview || selection.active || drawing || guide.dragging}>
        {controls}
        {(Object.keys(tools) as Tool[]).map((t) => (
          <button
            key={t}
            disabled={(t === 'spark' && !bottom) || ['spark', 'select', 'lasso'].includes(t) && (redraw.busy || !layer.visible || layer.locked)}
            title={tools[t]}
            aria-pressed={tool === t}
            onClick={() => {
              pick(t)
              guide.release()
            }}
          >
            <ToolIcon name={icons[t]} size={21} />
            {tools[t]}
          </button>
        ))}
      </div>
      <div className="drawCenter">
        <div inert={guide.dragging} className={'options row' + (brushing || selection.sampling || (tool === 'fill' && s.layer) ? ' brushOptions' : '')}>
          <ToolIcon name={icons[tool]} />
          <strong>{tools[tool]}</strong>
          {selectingPixels && selection.options}
          {(tool === 'clear' || tool === 'fill' || selection.sampling) && (
            <label
              title={
                selection.sampling ? '선택 범위에서 비슷한 색까지 바꿉니다.' : tool === 'fill'
                  ? '이어진 비슷한 색만 채웁니다.'
                  : '이어진 비슷한 색만 지웁니다. 구멍 안쪽은 한 번 더 눌러 주세요.'
              }
            >
              색 차이 허용
              <input type="range" min="0" max="120" value={tolerance} onChange={(e) => threshold(+e.target.value)} />
              {tolerance}
            </label>
          )}
          {tool === 'fill' && s.layer && <label>
            <input type="checkbox" checked={allLines} onChange={e => setSample({ ...sample, [s.layer!.id]: e.target.checked })} />
            모든 레이어의 선을 기준으로
          </label>}
          {brushing && (
            <label>
              크기
              <input type="range" min="1" max="100" value={size} onChange={(e) => resize(+e.target.value)} />
              {size} px
            </label>
          )}
          {(brushing || tool === 'fill' || selection.sampling) && (
            <label>
              불투명도
              <input type="range" min="1" max="100" value={opacity} onChange={(e) => fade(+e.target.value)} />
              {opacity}%
            </label>
          )}
          {brushing && (
            <>
              <label title="붓 가장자리를 부드럽게 합니다.">
                부드럽기
                <input type="range" min="0" max="100" value={softness} onChange={(e) => soften(+e.target.value)} />
                {softness}%
              </label>
              <label>
                손떨림 보정
                <input type="range" min="0" max="100" value={smoothing} onChange={(e) => smooth(+e.target.value)} />
                {smoothing}%
              </label>
              <label title="펜을 누르는 힘에 따라 굵기를 바꿉니다. 마우스는 굵기가 일정합니다.">
                <input type="checkbox" checked={pressure} onChange={(e) => press(e.target.checked)} />펜 압력
              </label>
            </>
          )}
          <i />
          {tool === 'fill' && latest && !busy && !layer.locked && layer.visible && (
            <button className="batchOffer" onClick={() => showBatch(latest)}>다른 컷의 같은 색도 바꾸기</button>
          )}
          <select aria-label="배경" value={paper} onChange={(e) => bg(e.target.value)}>
            {papers.map((v, i) => (
              <option key={v} value={v}>
                {['크림 배경', '흰 배경', '어두운 배경', '투명 배경'][i]}
              </option>
            ))}
          </select>
          <button onClick={() => zoomTo()}>
            <ToolIcon name="fit" />
            맞춤
          </button>
        </div>
        {guide.tools}
        <section
          ref={stage}
          className="stage"
          style={{ backgroundColor: paper }}
          onWheel={(e) => !drawing && !guide.dragging && zoomTo(zoom * Math.exp(-e.deltaY * 0.001))}
        >
          {onion && !preview && (
            <>
              {neighbor(-1)}
              {neighbor(1)}
            </>
          )}
          <canvas
            ref={ref}
            style={{
              ...placement,
              clipPath: preview ? 'inset(0 ' + (100 - redraw.split) + '% 0 0)' : undefined,
              opacity: s.stack && !preview && !selecting ? 0 : +layer.visible,
              cursor: tool === 'hand' ? 'grab' : 'crosshair'
            }}
            onPointerDown={down}
            onPointerMove={(e) => {
              drag.current?.(e)
              if (drag.current) renderStack()
              if (!coords.current) return
              const rect = e.currentTarget.getBoundingClientRect()
              const x = Math.floor(((e.clientX - rect.left) * picture.width) / rect.width)
              const y = Math.floor(((e.clientY - rect.top) * picture.height) / rect.height)
              coords.current.value = 'X ' + x + '　Y ' + y
            }}
            onPointerLeave={() => {
              if (coords.current) coords.current.value = 'X —　Y —'
            }}
            onLostPointerCapture={finish}
          />
          {s.stack && !preview && !selecting &&
            <canvas className="mask" width={picture.width} height={picture.height} ref={merged} style={placement} />}
          <canvas
            key={s.cut}
            className="mask"
            width={picture.width}
            height={picture.height}
            ref={redraw.layer}
            style={{ ...placement, opacity: selecting && layer.visible ? 0.48 : 0 }}
          />
          {preview ? (
            <div className="compare" style={{ ...placement }}>
              <div style={{ clipPath: 'inset(0 0 0 ' + redraw.split + '%)' }}>
                <Picture source={preview.next} />
              </div>
              <span style={{ left: redraw.split + '%' }} />
              {redraw.marks?.map(({ x, y }) => (
                <i
                  key={x + ',' + y}
                  className="cut-mark"
                  style={{
                    left: ((x + 0.5) * 100) / picture.width + '%',
                    top: ((y + 0.5) * 100) / picture.height + '%'
                  }}
                />
              ))}
            </div>
          ) : null}
          {frame && (
            <div className="paintFoot" style={placement}>
              <i style={{
                left: ((frame.foot[0] * doc.width) / doc.outputWidth + (frame.pad?.left ?? 0)) * zoom,
                top: ((frame.foot[1] * doc.height) / doc.outputHeight + (frame.pad?.top ?? 0)) * zoom
              }} />
            </div>
          )}
          {selectingPixels && layer.visible && !layer.locked && selection.overlay}
          {guide.fit ? (
            <div className="guideReference">
              <Picture source={s.bottomBase} />
              {guide.overlay}
            </div>
          ) : guide.overlay}
          {(!layer.visible || layer.locked || 'opacity' in layer && !layer.opacity) &&
            <span className="layerHint" role="status">{!layer.visible ? '숨긴 레이어입니다. 눈을 눌러 표시해 주세요.' : layer.locked ? '잠긴 레이어입니다. 자물쇠를 눌러 풀어 주세요.' : '불투명도가 0%여서 보이지 않습니다.'}</span>}
          <small className="canvasInfo">
            {cut}　{picture.width} × {picture.height} px
          </small>
        </section>
      </div>
      {selection.panel}
      <aside style={selection.panel ? { display: 'none' } : undefined} inert={(selection.active && !selection.sampling) || drawing || guide.dragging}>
        {!selecting && !preview && (
          <>
            <Palette
              picture={s.picture}
              color={color}
              change={(c) => {
                tint(c)
                if (latest) offer(undefined)
                if (tool !== 'fill' && !selection.active) pick('brush')
              }}
            />
          </>
        )}
        {redraw.error && (
          <p role="alert">
            {redraw.error}
            {!selecting && <button onClick={() => pick('spark')}>범위로 돌아가기</button>}
          </p>
        )}
        {selecting || preview ? (
          <>
            {s.stack && <small>AI에는 맨 아래 그림만 보냅니다.</small>}
            {redraw.panel}
            {(!layer.visible || layer.locked) && <p>그림을 표시하고 잠금을 풀어 주세요.</p>}
          </>
        ) : (
          <>
            {redraw.busy && redraw.panel}
            <LayerPanel key={s.layer?.id ?? s.cut} s={s} busy={selection.active || redraw.busy} preview={opacity => {
              if (merged.current && s.stack) compose(s, merged.current, s.stack.map(l => l === s.layer ? { ...l, opacity } : l))
              else if (ref.current) ref.current.style.opacity = layer.visible ? String(opacity / 100) : '0'
            }} />
          </>
        )}
        <div className="references">
        <details>
          <summary>
            <ToolIcon name="fold_shut" size={16} />
            원본
          </summary>
          <div className="reference">
            <Picture source={s.original} height={Math.min(188, (184 * doc.height) / doc.width)} />
          </div>
          <p>
            원본
            <i />
            {picture.width} × {picture.height} px
          </p>
          <p>
            게임 <small title="너비는 16:9로 추정합니다">너비 추정</small>
            <i />
            {Math.round((h * 16) / 9)} × {h} px
          </p>
        </details>
        <details>
          <summary>
            <ToolIcon name="fold_shut" size={16} />
            게임에서 보기
          </summary>
          {doc.ui || doc.stage ? (
            <p>원본에서 고칠 곳을 칠하세요. 크기와 움직임은 ‘게임 보기’에서 확인할 수 있습니다.</p>
          ) : (
            <>
              <h3>
                예시 배경
                <i />
                <small>{+(10800 / h).toFixed(1)}%로 보기</small>
              </h3>
              <div
                className={doc.turn ? 'forest topFloor ' + (doc.game?.camera === 'quarter' ? 'diamond' : '') : 'forest'}
              >
                <div style={{ height: (doc.outputHeight / h) * (picture.height / doc.height) * 100 + '%' }}>
                  <Picture source={preview?.next ?? s.picture} height={(108 * doc.outputHeight) / h} />
                </div>
              </div>
              <p>
                {doc.turn ? '키 약' : '높이'} {shownHeight} px
                <i />
                <b>화면의 {Math.round((shownHeight / h) * (doc.turn ? 1 : picture.height / doc.height) * 100)}%</b>
              </p>
              <button className="green" onClick={() => zoomTo(doc.outputHeight / doc.height / devicePixelRatio)}>
                출력 크기로 보기 1 : 1
              </button>
            </>
          )}
        </details>
        </div>
      </aside>
    </div>
  )
  return (
    <>
      {editor}
      {batch && <BatchCuts s={s} action={batch} close={(applied) => {
        if (applied && 'color' in batch) rememberColor(batch.color)
        if (applied && selection.active) selection.cancel()
        showBatch(undefined)
      }} />}
      <footer className="status">
        {selection.sampling && <span>오른쪽에서 새 색 선택　그림에서 바꿀 색 클릭　Esc 취소</span>}
        {selection.active && !selection.sampling && !selection.ai && !selection.donor && <span>안쪽 이동　모서리 크기 조절　모서리 밖 회전　⌘C 복사　Delete 지우기　Enter 적용　Esc 취소</span>}
        {selection.donor && <span>가져온 부분 이동 · 방향키 1px　Shift 10px　Esc 전체 취소</span>}
        {controls && !selection.active && <span>← →　컷 이동</span>}
        {latest && !selection.active && <span>사각 선택이나 올가미로 다른 컷에서 색을 바꿀 범위를 정할 수 있습니다.</span>}
        {tool === 'fill' && s.stack && !latest && <span>{allLines ? '보이는 선 안쪽을 누르세요. 고른 레이어에만 칠합니다.' : '고른 레이어만 채웁니다. 빈 레이어는 전체가 칠해집니다.'}</span>}
        {!(tool === 'fill' && s.stack) && !latest && !preview && !selection.active && <span>B　붓　　 E　지우개　　 G　채우기　　 I　색 집기</span>}
        <i />
        {frame && <span>발 X {frame.foot[0]}　Y {frame.foot[1]}</span>}
        <output ref={coords}>X —　Y —</output>
        <button title="축소" onClick={() => zoomTo(zoom / 1.2)}>
          <ToolIcon name="zoom_out" />
        </button>
        <button title="화면에 맞추기" onClick={() => zoomTo()}>
          {Math.round(zoom * 100)}%
        </button>
        <button title="확대" onClick={() => zoomTo(zoom * 1.2)}>
          <ToolIcon name="zoom_in" />
        </button>
      </footer>
    </>
  )
}
