import { turnHeight } from '../core/turn'
import { motionNames } from '../shared/model'
import { useRedraw } from './Redraw'
import { clearBackground } from '../core/pixels'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { canvas, type Session } from './session'
import { area } from '../core/resize'
import { paths } from './icons'

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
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
  drop: '색 집기',
  hand: '옮기기',
  clear: '배경 지우기',
  spark: '부분 수정'
}
type Tool = keyof typeof tools
const colors = ['#482936', '#b95b39', '#ffedcd', '#e8574e', '#ffca60', '#51c5b4']
const papers = ['#f1eadd', '#ffffff', '#302939', 'transparent']
export function Draw({ s, onBusy, eraseAt }: { eraseAt?: [number, number]; s: Session; onBusy: (v: boolean) => void }) {
  const { doc, picture } = s,
    layer = doc.layers[0],
    h = doc.game?.screenHeight ?? 1080
  const shownHeight = doc.turn ? Math.round(turnHeight(doc.outputHeight)) : doc.outputHeight
  const [tool, pick] = useState<Tool>(eraseAt ? 'erase' : doc.ui || doc.stage || doc.turn ? 'spark' : 'brush'),
    [size, resize] = useState(eraseAt ? 4 : 14),
    [opacity, fade] = useState(100)
  const [color, tint] = useState(colors[0]),
    [paper, bg] = useState(eraseAt ? papers[2] : papers[0])
  const [zoom, scale] = useState(eraseAt ? 6 : Math.min(doc.ui ? 4 : 1, 576 / picture.height, 740 / picture.width))
  const [tolerance, threshold] = useState(26)
  const [pan, move] = useState(eraseAt
    ? [(picture.width / 2 - eraseAt[0]) * zoom, (picture.height / 2 - eraseAt[1]) * zoom]
    : [0, 0])
  const ref = useRef<HTMLCanvasElement>(null)
  const redraw = useRedraw(s, () => pick('brush'))
  const selecting = tool === 'spark'
  const preview = redraw.result
  useLayoutEffect(() => onBusy(redraw.busy || !!preview), [redraw.busy, preview, onBusy])
  const placement = {
    width: picture.width * zoom,
    height: picture.height * zoom,
    transform: 'translate(' + pan[0] + 'px,' + pan[1] + 'px)'
  }
  const drag = useRef<((e: PointerEvent) => void) | null>(null)
  useLayoutEffect(() => {
    const c = ref.current!
    c.width = picture.width
    c.height = picture.height
    c.getContext('2d', { willReadFrequently: true })!.drawImage(picture, 0, 0)
  }, [doc, picture])
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || drag.current || preview) return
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
      const [a, b, d, alpha] = ctx.getImageData(x, y, 1, 1).data
      if (alpha) tint('#' + [a, b, d].map((v) => v.toString(16).padStart(2, '0')).join(''))
      pick('brush')
      return
    }
    if (layer.locked) return
    if (tool === 'clear') {
      const data = ctx.getImageData(0, 0, c.width, c.height)
      if (!clearBackground(data.data, c.width, Math.floor(y) * c.width + Math.floor(x), tolerance)) return
      const next = canvas(c.width, c.height)
      next.getContext('2d')!.putImageData(data, 0, 0)
      s.edit(next)
      return
    }
    const diameter = selecting ? redraw.size : size,
      ink = selecting ? '#803eda' : color
    ctx.save()
    ctx.lineWidth = diameter
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = ink
    ctx.globalAlpha = selecting ? 1 : opacity / 100
    ctx.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over'
    let last = [x, y]
    drag.current = (m) => {
      const nx = ((m.clientX - r.left) * c.width) / r.width,
        ny = ((m.clientY - r.top) * c.height) / r.height
      ctx.beginPath()
      ctx.moveTo(last[0], last[1])
      ctx.lineTo(nx, ny)
      ctx.stroke()
      last = [nx, ny]
    }
    ctx.fillStyle = ink
    ctx.beginPath()
    ctx.arc(x, y, diameter / 2, 0, Math.PI * 2)
    ctx.fill()
  }
  function finish() {
    if (!drag.current) return
    drag.current = null
    if (tool === 'hand') return
    if (selecting) {
      redraw.layer.current!.getContext('2d')!.restore()
      redraw.mark(true)
      return
    }
    const c = ref.current!
    c.getContext('2d')!.restore()
    s.edit(canvas(c.width, c.height, c))
  }
  function zoomTo(v: number) {
    scale(Math.max(0.025, Math.min(8, v)))
    move([0, 0])
  }
  return (
    <div className="layout">
      <aside>
        <h3>
          <Icon name="pin" />
          {s.selected<0?"기준 그림":motionNames[s.active]+" "+(s.selected+1)+"컷 수정"}
          <i />
          <small>원본</small>
        </h3>
        <div className="reference">
          <Picture source={s.original} height={Math.min(188, (184 * doc.height) / doc.width)} />
        </div>
        <div className="row palette">
          {colors.map((c) => (
            <button
              key={c}
              style={{ background: c }}
              title={c}
              onClick={() => {
                tint(c)
                pick('brush')
              }}
            />
          ))}
        </div>
        <hr />
        {doc.ui || doc.stage ? <p>원본에서 고칠 곳을 칠하세요. 크기와 움직임은 ‘게임에서 보기’에서 확인할 수 있습니다.</p> : <>
        <h3>
          예시 배경
          <i />
          <small>{+(10800 / h).toFixed(1)}%로 보기</small>
        </h3>
        <div className={doc.turn ? 'forest topFloor ' + (doc.game?.camera === 'quarter' ? 'diamond' : '') : 'forest'}>
          <div style={{ height: (doc.outputHeight / h) * (picture.height / doc.height) * 100 + '%' }}>
            {layer.visible && (
              <Picture source={preview?.next ?? picture} height={(108 * doc.outputHeight) / h} />
            )}
          </div>
        </div>
        <p>
          {doc.turn ? '키 약' : '높이'} {shownHeight} px
          <i />
          <b>화면의 {Math.round((shownHeight / h) * (doc.turn ? 1 : picture.height / doc.height) * 100)}%</b>
        </p>
        <button className="green" onClick={() => zoomTo(doc.outputHeight / doc.height / devicePixelRatio)}>
          출력 크기로 보기 1 : 1
        </button></>}
        <p>
          배경
          <i />
          {papers.map((v, j) => (
            <button
              key={v}
              className={'swatch ' + (paper === v ? 'current' : '')}
              title={['크림', '흰색', '어두운색', '투명'][j]}
              style={{ backgroundColor: v }}
              onClick={() => bg(v)}
            />
          ))}
        </p>
        <hr />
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
      </aside>
      <section
        className="stage"
        style={{ backgroundColor: paper }}
        onWheel={(e) => zoomTo(zoom * Math.exp(-e.deltaY * 0.001))}
      >
        <canvas
          ref={ref}
          style={{
            ...placement,
            clipPath: preview ? 'inset(0 ' + (100 - redraw.split) + '% 0 0)' : undefined,
            opacity: +layer.visible,
            cursor: tool === 'hand' ? 'grab' : 'crosshair'
          }}
          onPointerDown={down}
          onPointerMove={(e) => drag.current?.(e)}
          onLostPointerCapture={finish}
        />
        <canvas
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
        ) : (
          <nav>
            {(Object.keys(tools) as Tool[]).map((t) => (
              <button
                key={t}
                disabled={t === 'spark' && (redraw.busy || !layer.visible || layer.locked)}
                title={tools[t]}
                className={tool === t ? 'hot' : ''}
                onClick={() => pick(t)}
              >
                {t === 'clear' ? tools.clear : <Icon name={t} />}
              </button>
            ))}
          </nav>
        )}
        <nav className="zoom">
          <button onClick={() => zoomTo(zoom / 1.2)}>−</button>
          <button
            title="화면에 맞추기"
            onClick={() => zoomTo(Math.min(doc.ui ? 4 : 1, 576 / picture.height, 740 / picture.width))}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => zoomTo(zoom * 1.2)}>＋</button>
        </nav>
      </section>
      <aside>
        {redraw.error && (
          <p role="alert">
            {redraw.error}
            {!selecting && <button onClick={() => pick('spark')}>범위로 돌아가기</button>}
          </p>
        )}
        {selecting || preview ? (
          <>
            {redraw.panel}
            {(!layer.visible || layer.locked) && <p>그림을 표시하고 잠금을 풀어 주세요.</p>}
          </>
        ) : (
          <>
            {redraw.busy && redraw.panel}
            <h3>레이어</h3>
            <div className="row hot">
              <button
                disabled={redraw.busy}
                title="그림 표시"
                onClick={() => {
                  layer.visible = !layer.visible
                  s.changed()
                }}
              >
                <Icon name="eye" />
              </button>
              <Picture source={picture} />
              {layer.visible ? '그림' : '숨긴 그림'}
              <i />
              <button
                disabled={redraw.busy}
                title="잠금"
                style={{ opacity: layer.locked ? 1 : 0.4 }}
                onClick={() => {
                  layer.locked = !layer.locked
                  s.changed()
                }}
              >
                <Icon name="lock" />
              </button>
            </div>
            {layer.locked && <p>잠금을 풀면 그릴 수 있습니다.</p>}
            <hr />
            {tool === 'clear' ? (
              <>
                <h3>배경 지우기</h3>
                <p>이어진 비슷한 색만 지웁니다. 구멍 안쪽은 한 번 더 눌러 주세요.</p>
                <p>
                  색 차이 허용
                  <i />
                  {tolerance}
                </p>
                <input
                  type="range"
                  min="0"
                  max="120"
                  value={tolerance}
                  onChange={(e) => threshold(+e.target.value)}
                />
              </>
            ) : (
              <>
                <h3>
                  {tools[tool]}
                  <i />
                  <small>{size} px</small>
                </h3>
                <svg viewBox="0 0 220 96" className="sample">
                  <path
                    d="M32 57 Q66 20 110 48 T188 36"
                    strokeLinecap="round"
                    fill="none"
                    strokeWidth={size}
                    stroke={color}
                    opacity={opacity / 100}
                  />
                </svg>
                <p>
                  색<i />
                  <small>{color}</small>
                  <input type="color" value={color} onChange={(e) => tint(e.target.value)} />
                </p>
                <p>
                  크기
                  <i />
                  <small>{size} px</small>
                </p>
                <input
                  type="range"
                  min="1"
                  max="100"
                  value={size}
                  onChange={(e) => resize(+e.target.value)}
                />
                <p>
                  불투명도
                  <i />
                  <small>{opacity}%</small>
                </p>
                <input
                  type="range"
                  min="1"
                  max="100"
                  value={opacity}
                  onChange={(e) => fade(+e.target.value)}
                />
              </>
            )}
          </>
        )}
      </aside>
    </div>
  )
}
