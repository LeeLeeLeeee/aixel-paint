import { useLayoutEffect, useRef, useState } from 'react'
import { motionFrames } from '../shared/model'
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

export function LayerPanel({ s, busy, preview }: { s: Session; busy: boolean; preview: (opacity: number) => void }) {
  const list = useRef<HTMLDivElement>(null)
  const [sliding, slide] = useState<number>()
  const [scope, applyTo] = useState<string>()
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
  const group = current.group
  const linked = group ? motionFrames(s.doc).filter(t => s.doc.stacks?.[t.id]?.some(l => l.group === group)) : []
  const all = !!group && group === scope && linked.length > 1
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
  function change(op: 'duplicate' | 'add' | 'remove' | 'lock' | 'show' | 'move' | 'opacity' | 'clip', at = index, value = 0) {
    const targets = all && at === index && ['show','move','remove','opacity','clip'].includes(op) ? linked : [s.target]
    if (op === 'remove' && targets.some(t => {
      const stack = s.doc.stacks?.[t.id]
      return stack?.length === 1 || (all && stack?.some(l => l.group === group && l.locked))
    })) {
      tell('잠긴 레이어나 마지막 한 겹은 삭제할 수 없습니다.')
      return
    }
    const clip = !items[at].clip
    if (op === 'clip' && clip && all && targets.some(t => s.doc.stacks?.[t.id]?.[0].group === group)) {
      tell('맨 아래에 있는 레이어는 아래로 묶을 수 없습니다.')
      return
    }
    const visible = !items[at].visible
    s.remember()
    // Older works hide the whole drawing with this flag, and sending checks it.
    if (op === 'show' && visible) s.doc.layers[0].visible = true
    for (const t of targets) {
      const stack = s.ensureStack(t)
      const i = t.id === s.cut ? at : stack.findIndex(l => l.group === group)
      const item = stack[i]
      if (op === 'duplicate' || op === 'add') {
        const { width, height } = s.picture
        const next = op === 'add'
          ? layer(s.add(canvas(width, height)), '레이어 ' + (stack.length + 1))
          : { ...item, id: crypto.randomUUID(), group: undefined, name: item.name.slice(0, 24) + ' 사본', locked: false }
        // Between a base and its clipped layers, the new one must not become their base.
        if (stack[i + 1]?.clip) next.clip = true
        stack.splice(i + 1, 0, next)
        s.picked[t.id] = next.id
      }
      if (op === 'remove') {
        stack.splice(i, 1)
        s.picked[t.id] = stack[Math.max(0, i - 1)].id
      }
      if (op === 'lock') item.locked = !item.locked
      if (op === 'show') item.visible = visible
      if (op === 'move') {
        if (!stack[i + value]) continue
        stack.splice(i, 1)
        stack.splice(i + value, 0, item)
        s.picked[t.id] = item.id
      }
      if (op === 'clip') item.clip = clip
      if (op === 'opacity') item.opacity = value
      if (op !== 'lock') s.refresh(t)
    }
    s.changed()
  }
  function commitOpacity() {
    if (sliding === undefined) return
    change('opacity', index, sliding)
    slide(undefined)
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
        {menu && <button className="layerCopy" disabled={!s.doc.stacks && !s.doc.guide} title="옛 앱에서 열 수 있는 한 장짜리 사본" onClick={copy}>합친 사본 저장</button>}
      </div>
    </div>
    {linked.length > 1 && <div className="row layerScope">
      <button aria-pressed={!all} onClick={() => applyTo(undefined)}>이 컷만</button>
      <button aria-pressed={all} onClick={() => applyTo(group)}>모든 컷 ({linked.length})</button>
    </div>}
    <div className="layerList" ref={list}>
      {items.map((item, i) =>
        <div className={'row' + (index === i ? ' active' : '')} key={item.id}>
          <button title={item.visible ? '숨기기' : '그림 표시'} onClick={() => change('show', i)}>
            <ToolIcon name={item.visible ? 'eye' : 'eye_off'} />
          </button>
          <button className="layerPick" onClick={() => { s.picked[s.cut] = item.id; s.notify() }}>
            {item.clip && <span title="아래 레이어에 묶임">↳</span>}<Mini image={s.image(item.image)!} />{item.group && <span title="여러 컷에 붙인 그림">∞</span>}{item.name}
          </button>
          <small>{index === i ? sliding ?? item.opacity : item.opacity}%</small>
          <button title={item.locked ? '잠금 해제' : '잠금'} onClick={() => change('lock', i)}>
            <ToolIcon name={item.locked ? 'lock' : 'unlock'} />
          </button>
        </div>
      ).reverse()}
    </div>
    <div className="row">
      <label>불투명도<input type="range" min="0" max="100" value={sliding ?? current.opacity}
        onChange={e => {
          const value = e.currentTarget.valueAsNumber
          if (!e.currentTarget.matches(':active')) return change('opacity', index, value)
          slide(value)
          preview(value)
        }} onPointerUp={commitOpacity} onPointerCancel={commitOpacity} onBlur={commitOpacity} /></label>
      <label className="clipLayer" title="아래 그림의 바깥으로 나온 부분을 가립니다">
        <input type="checkbox" disabled={!index} checked={current.clip} onChange={() => change('clip')} />아래로 묶기
      </label>
    </div>
    {notice && <small role="status" onClick={() => tell('')}>{notice}</small>}
  </div>
}
