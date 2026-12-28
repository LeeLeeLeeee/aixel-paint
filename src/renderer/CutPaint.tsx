import { useCallback, useEffect, useRef, useState } from 'react'
import { Draw, type Settings } from './Draw'
import { ToolIcon } from './common/ToolIcon'
import type { Session } from './session'

export function useCutPaint(s: Session, hold: (busy: boolean) => void, enabled: boolean) {
  const [start, choose] = useState<'brush' | 'erase'>()
  const kept = useRef<Settings>(undefined)
  const [busy, block] = useState(false)
  const [onion, show] = useState(true)
  const lock = useCallback(
    (value: boolean) => {
      block(value)
      hold(value)
    },
    [hold]
  )
  function begin(tool: 'brush' | 'erase') {
    s.select(Math.max(0, s.selected))
    if (kept.current) kept.current.tool = tool
    choose(tool)
  }
  useEffect(() => {
    if (!enabled || start) return
    function key(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,dialog')) return
      if (e.code === 'KeyB') begin('brush')
      if (e.code === 'KeyE') begin('erase')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const overlay = (
    <button aria-pressed={onion} disabled={!enabled} title="앞뒤 컷 겹쳐 보기" onClick={() => show(!onion)}>
      <ToolIcon name="overlay" />
      겹쳐 보기
    </button>
  )
  const buttons = (
    <>
      <button disabled={!enabled} title="붓 (B)" onClick={() => begin('brush')}>
        <ToolIcon name="brush" />붓
      </button>
      <button disabled={!enabled} title="지우개 (E)" onClick={() => begin('erase')}>
        <ToolIcon name="eraser" />
        지우개
      </button>
      {overlay}
      {!s.doc.turn && s.motion?.kind === 'walk' && (
        <button disabled={!enabled} title="자세 모형 겹쳐 보기" onClick={() => {
          s.showGuide = true
          begin('brush')
        }}>
          <ToolIcon name="joint" />자세 모형
        </button>
      )}
    </>
  )
  const editor =
    enabled && start && s.frames[s.selected] ? (
      <Draw
        s={s}
        onBusy={lock}
        start={start}
        onion={onion}
        kept={kept}
        controls={
          <>
            <button disabled={busy} onClick={() => choose(undefined)}>
              <ToolIcon name="gear" />컷 속성
            </button>
            {overlay}
          </>
        }
      />
    ) : null
  return { buttons, editor, busy, onion }
}
