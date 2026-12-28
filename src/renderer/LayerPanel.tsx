import { useLayoutEffect, useRef, useState } from 'react'
import { ToolIcon } from './common/ToolIcon'
import { inkBounds, layer } from './layers'
import { canvas, message, type Session } from './session'

function Mini({ image }: { image: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!
    c.width = 40
    c.height = 28
    const b = inkBounds(image)
    if (!b) return
    const k = Math.min(38 / b.w, 26 / b.h)
    c.getContext('2d')!.drawImage(image, b.x, b.y, b.w, b.h, (40 - b.w*k)/2, (28 - b.h*k)/2, b.w*k, b.h*k)
  }, [image])
  return <canvas ref={ref} />
}

export function LayerPanel({ s, busy }: { s: Session; busy: boolean }) {
  const list = useRef<HTMLDivElement>(null)
  const sliding = useRef(false)
  const [notice, tell] = useState('')
  const [menu, open] = useState(false)
  useLayoutEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => tell(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])
  const [copying, wait] = useState(false)
  const items = s.stack ?? [{ ...s.doc.layers[0], image: s.target.image, id: s.cut, opacity: 100, clip: false }]
  const current = s.layer ?? items[0]
  const index = items.indexOf(current)
  useLayoutEffect(() => {
    const el = list.current!
    const row = el.children[items.length - 1 - index] as HTMLElement
    if (row.offsetTop < el.scrollTop) el.scrollTop = row.offsetTop
    if (row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = row.offsetTop + row.offsetHeight - el.clientHeight
  }, [current.id, index, items.length])
  useLayoutEffect(() => {
    if (!s.doc.stacks || localStorage.getItem('layerNotice')) return
    tell('옛 앱에서는 … 메뉴에서 저장한 합친 사본을 열어 주세요.')
    localStorage.setItem('layerNotice', '1')
  }, [!!s.doc.stacks])
  function change(op: 'duplicate' | 'add' | 'remove' | 'lock' | 'show' | 'move' | 'opacity', at = index, value = 0) {
    if (!sliding.current) s.remember()
    const stack = s.ensureStack(s.target)
    const item = stack[at]
    if (op === 'duplicate') {
      const next = { ...item, id: crypto.randomUUID(), group: undefined, name: item.name.slice(0, 24) + ' 사본', locked: false }
      stack.splice(at + 1, 0, next)
      s.picked[s.cut] = next.id
    }
    if (op === 'add') {
      const { width, height } = s.picture
      const next = layer(s.add(canvas(width, height)), '레이어 ' + (stack.length + 1))
      stack.splice(at + 1, 0, next)
      s.picked[s.cut] = next.id
    }
    if (op === 'remove') {
      stack.splice(at, 1)
      s.picked[s.cut] = stack[Math.max(0, at - 1)].id
    }
    if (op === 'lock') item.locked = !item.locked
    if (op === 'show') item.visible = !item.visible
    if (op === 'move') {
      stack.splice(at, 1)
      stack.splice(at + value, 0, item)
      s.picked[s.cut] = item.id
    }
    if (op === 'opacity') item.opacity = value
    if (op !== 'lock') s.refresh(s.target)
    s.changed()
  }
  async function copy() {
    open(false)
    wait(true)
    try {
      await s.flush()
      await window.studio.flatten(s.doc.revision)
      tell('내 그림에 합친 사본을 저장했습니다.')
    } catch (e) {
      tell(message(e))
    } finally {
      wait(false)
    }
  }
  return <div className="layerPanel" inert={busy || copying}>
    <div className="row">
      <b>레이어</b>
      <i />
      <button title="레이어 추가" onClick={() => change('add')}><ToolIcon name="layer_add" /></button>
      <button title="레이어 복제" onClick={() => change('duplicate')}><ToolIcon name="layer_copy" /></button>
      <button title="위로" disabled={index === items.length - 1} onClick={() => change('move', index, 1)}><ToolIcon name="up" /></button>
      <button title="아래로" disabled={!index} onClick={() => change('move', index, -1)}><ToolIcon name="down" /></button>
      <button title="레이어 삭제" disabled={current.locked || items.length === 1} onClick={() => change('remove')}><ToolIcon name="trash" /></button>
      <div onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) open(false) }}>
        <button title="레이어 메뉴" aria-expanded={menu} onClick={() => open(!menu)}><ToolIcon name="more" /></button>
        {menu && <button className="layerCopy" disabled={!s.doc.stacks} title="옛 앱에서 열 수 있는 한 장짜리 사본" onClick={copy}>합친 사본 저장</button>}
      </div>
    </div>
    <div className="layerList" ref={list}>
      {items.map((item, i) =>
        <div className={'row' + (index === i ? ' active' : '')} key={item.id}>
          <button title={item.visible ? '숨기기' : '그림 표시'} onClick={() => change('show', i)}>
            <ToolIcon name={item.visible ? 'eye' : 'eye_off'} />
          </button>
          <button className="layerPick" onClick={() => { s.picked[s.cut] = item.id; s.notify() }}>
            <Mini image={s.image(item.image)!} />{item.name}
          </button>
          <small>{item.opacity}%</small>
          <button title={item.locked ? '잠금 해제' : '잠금'} onClick={() => change('lock', i)}>
            <ToolIcon name={item.locked ? 'lock' : 'unlock'} />
          </button>
        </div>
      ).reverse()}
    </div>
    <div className="row">
      <label>불투명도<input type="range" min="0" max="100" value={current.opacity}
        onChange={e => {
          change('opacity', index, e.currentTarget.valueAsNumber)
          sliding.current = e.currentTarget.matches(':active')
        }} onPointerUp={() => sliding.current = false} onPointerCancel={() => sliding.current = false} onBlur={() => sliding.current = false} /></label>
    </div>
    {notice && <small role="status" onClick={() => tell('')}>{notice}</small>}
  </div>
}
