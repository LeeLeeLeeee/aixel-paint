import { createPortal } from 'react-dom'
import { ToolIcon } from './common/ToolIcon'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { area } from '../core/resize'
import type { Placement } from '../shared/model'
import { Picture } from './Draw'
import { canvas, message, type Session } from './session'

function output(s: Session) {
  const { width, height, outputWidth: w, outputHeight: h } = s.doc
  const data = area(s.picture.getContext('2d')!.getImageData(0, 0, width, height).data, width, height, w, h)
  const c = canvas(w, h)
  c.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0)
  let bottom = 0,
    edge = false,
    transparent = false
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!data[(y * w + x) * 4 + 3]) {
        transparent = true
        continue
      }
      bottom = y + 1
      if (!x || !y || x === w - 1 || y === h - 1) edge = true
    }
  return { c, bottom, edge, transparent }
}
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)))
export function Check({ slot, s, onBusy }: { slot: HTMLDivElement | null; s: Session; onBusy: (value: boolean) => void }) {
  const d = s.doc,
    { outputWidth: w, outputHeight: h, game } = d,
    tile = game?.tileSize?.width ?? 64,
    H = game?.screenHeight ?? 1080
  const { c, bottom, edge, transparent } = useMemo(() => output(s), [s, s.picture, w, h])
  const [bg, set] = useState(0),
    [error, fail] = useState(''),
    [sending, wait] = useState(false)
  const [zoom, scale] = useState(1)
  const move = useRef<((e: PointerEvent) => void) | null>(null)
  const p: Placement = d.placement ?? {
    anchor: [Math.round(w / 2), bottom],
    collision: {
      x: Math.floor(w * 0.17),
      y: Math.max(0, bottom - 56),
      width: Math.max(1, Math.round(w * 0.65)),
      height: Math.max(1, Math.min(bottom, 56))
    },
    anchorSet: false,
    boxSet: false
  }
  const {
    anchor: [ax, ay],
    collision: { x, y, width, height }
  } = p
  const factor = zoom / window.devicePixelRatio
  function down(e: PointerEvent, part: string) {
    e.currentTarget.setPointerCapture(e.pointerId)
    const { clientX, clientY } = e
    move.current = (m) => {
      const dx = (m.clientX - clientX) / factor,
        dy = (m.clientY - clientY) / factor
      const next = structuredClone(p)
      if (part === 'point') {
        next.anchor = [clamp(ax + dx, 0, w), clamp(ay + dy, 0, h)]
        next.anchorSet = true
      } else {
        next.boxSet = true
        const left = part.includes('l') ? clamp(x + dx, 0, x + width - 1) : x
        const top = part.includes('t') ? clamp(y + dy, 0, y + height - 1) : y
        const right = part.includes('r') ? clamp(x + width + dx, x + 1, w) : x + width
        const low = part.includes('b') ? clamp(y + height + dy, y + 1, h) : y + height
        next.collision =
          part === 'move'
            ? { x: clamp(x + dx, 0, w - width), y: clamp(y + dy, 0, h - height), width, height }
            : { x: left, y: top, width: right - left, height: low - top }
      }
      d.placement = next
      s.changed()
    }
    move.current(e)
  }
  const hidden = !d.layers[0].visible
  const reason = hidden
    ? '숨긴 그림입니다. 그리기에서 눈을 켜 주세요.'
    : !bottom
      ? '그림 전체가 투명합니다.'
      : w > 8 * tile
        ? '바닥이 8칸을 넘습니다. 높이를 줄여 주세요.'
        : ''
  const sent = s.sent && s.sent.revision === d.revision && s.status === '저장됨'
  async function send() {
    wait(true)
    onBusy(true)
    fail('')
    try {
      if (!d.placement) {
        d.placement = p
        s.changed()
      }
      await s.flush()
      s.sent = await window.studio.send(d.revision)
      s.notify()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
      onBusy(false)
    }
  }
  function resize(v: number) {
    if (!v) return
    d.outputHeight = clamp(v, 1, Math.min(d.height, Math.floor((4096 * d.height) / d.width)))
    d.outputWidth = Math.max(1, Math.round((d.width * d.outputHeight) / d.height))
    if (d.placement) {
      const fx = d.outputWidth / w,
        fy = d.outputHeight / h
      const left = clamp(x * fx, 0, d.outputWidth - 1),
        top = clamp(y * fy, 0, d.outputHeight - 1)
      d.placement = {
        ...d.placement,
        anchor: [clamp(ax * fx, 0, d.outputWidth), clamp(ay * fy, 0, d.outputHeight)],
        collision: {
          x: left,
          y: top,
          width: clamp(width * fx, 1, d.outputWidth - left),
          height: clamp(height * fy, 1, d.outputHeight - top)
        }
      }
    }
    s.changed()
  }
  return (
    <div className="check">
      <section className="scene">
        <h3>
          <ToolIcon name="image" />
          예시 배경
          <i />
          <small>
            {Math.round((H * 16) / 9)} × {H} · 너비 16:9 추정
          </small>
        </h3>
        <div className={'forest bg' + bg}>
          {!hidden && (
            <div
              style={{
                height: (100 * h) / H + '%',
                transform: 'translate(' + (-ax / w) * 100 + '%,' + (100 - (ay / h) * 100) + '%)'
              }}
            >
              <Picture source={c} />
            </div>
          )}
        </div>
        <p>
          {['숲길', '밝은 바탕', '어두운 바탕'].map((v, i) => (
            <button key={v} className={bg === i ? 'chosen' : ''} onClick={() => set(i)}>
              {v}
            </button>
          ))}
        </p>
        <hr />
        <h3>
          화면 높이의 {Math.round((h / H) * 100)}%<i />
          <small>바닥 {Math.ceil(w / tile)} × 1칸</small>
        </h3>
        <p>실제 통행은 방의 바닥 칸과 통행 설정에 따릅니다.</p>
      </section>
      <section className="pin">
        <h3>
          출력 크기
          <i />
          {[1, 2].map((v) => (
            <button key={v} className={v === zoom ? 'green' : ''} onClick={() => scale(v)}>
              {v} : 1
            </button>
          ))}
        </h3>
        <div className="well">
          <div
            style={{ width: w * factor, height: h * factor }}
            className="ground"
            onPointerMove={(e) => move.current?.(e)}
            onLostPointerCapture={() => (move.current = null)}
          >
            {!hidden && <Picture source={c} />}
            <div className="line" style={{ top: ay * factor }} />
            <div
              className="box"
              onPointerDown={(e) => down(e, 'move')}
              style={{ left: x * factor, top: y * factor, width: width * factor, height: height * factor }}
            />
            {['lt', 'rt', 'lb', 'rb'].map((t) => (
              <div
                className={'corner ' + t}
                key={t}
                onPointerDown={(e) => down(e, t)}
                style={{
                  left: (x + (t[0] === 'l' ? 0 : width)) * factor,
                  top: (y + (t[1] === 't' ? 0 : height)) * factor
                }}
              />
            ))}
            <div
              className="anchor"
              onPointerDown={(e) => down(e, 'point')}
              style={{ left: ax * factor, top: ay * factor }}
            >
              <ToolIcon name="anchor" />
            </div>
          </div>
        </div>
        <p>
          점을 끌어 바닥에 놓을 자리를 정하세요.
          <br />
          네모를 끌어 받침의 범위를 맞추세요.
        </p>
      </section>
      <aside>
        <h3>
          {d.name}
          <i />
          <small>소품</small>
        </h3>
        <p>
          게임에 보낼 높이 <i />
          <input
            type="number"
            min={1}
            max={d.height}
            key={h}
            defaultValue={h}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              if (+e.target.value !== h) resize(+e.target.value)
              e.target.value = String(d.outputHeight)
            }}
          />{' '}
          px
        </p>
        <h2>
          {w} × {h} px
        </h2>
        <hr />
        <p>
          <ToolIcon name="anchor" />
          기준점
          <i />
          {ax}, {ay}
        </p>
        <p>
          <b>▢</b> 충돌 영역
          <i />
          {width} × {height} px
        </p>
        <hr />
        <h3>보내기 전 확인</h3>
        {reason ? (
          <p role="alert">{reason}</p>
        ) : (
          <>
            <p>{edge ? '그림이 가장자리에 닿음' : '✓  가장자리에 닿지 않음'}</p>
            <p>{transparent ? '✓  투명한 부분 있음' : '투명한 부분 없음'}</p>
            <label>
              <input
                type="checkbox"
                checked={!!d.flat}
                onChange={(e) => {
                  d.flat = e.target.checked
                  s.changed()
                }}
              />{' '}
              바닥에 납작하게 놓기
            </label>
            {d.flat && <p>게임에서 그림자를 덧그리지 않습니다.</p>}
            <label>
              <input
                type="checkbox"
                checked={p.anchorSet && p.boxSet}
                onChange={(e) => {
                  d.placement = { ...p, anchorSet: e.target.checked, boxSet: e.target.checked }
                  s.changed()
                }}
              />{' '}
              기준점과 충돌 영역 확인
            </label>
          </>
        )}
        <hr />
        <p>
          보낼 게임
          <i />
          <b>{game?.name || game?.folderName || game?.gameId || '아직 정하지 않음'}</b>
        </p>
        {error && <p role="alert">{error}</p>}
        {slot && createPortal(
          <button className="primary" disabled={!!reason || !!sent || sending} onClick={() => void send()}>
            {sending
              ? '보내는 중'
              : sent
                ? '✓ ' + s.sent?.version + '판 보냄'
                : s.sent
                  ? '고쳐 보내기'
                  : '확정하고 보내기'}
          </button>,
          slot
        )}
        <p>
          {sent
            ? '게임 앱에서 「aixel에서 가져오기」를 누르세요.'
            : s.sent
              ? '고친 뒤 아직 안 보냄'
              : '보관함에 묶음을 만든 뒤 게임 앱에서 가져옵니다.'}
        </p>
      </aside>
    </div>
  )
}
