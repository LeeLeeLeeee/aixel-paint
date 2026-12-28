import { useEffect, useMemo, useState } from 'react'
import { newGuide } from '../core/quadruped'
import { detect, poseSheet } from './poseSheet'
import { Picture } from './Draw'
import type { Guide } from '../shared/pose'
import type { Session } from './session'
import { ToolIcon } from './common/ToolIcon'
import './guide.css'

export function changeGuide(s: Session, next: Guide | undefined) {
  s.remember()
  s.doc.guide = next
  s.changed()
}
export function GuideChoice({ s, open }: { s: Session; open: () => void }) {
  const current = s.doc.guide
  const base = s.bottomBase
  const guide = useMemo(() => current ?? newGuide(detect(base)), [current, base])
  const sheet = useMemo(() => poseSheet(guide), [guide])
  const [frame, set] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => set((f) => (f + 1) % 8), 125)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="guideChoice">
      <button
        aria-pressed={!!current?.enabled}
        onClick={() => {
          if (!current) changeGuide(s, guide)
          open()
        }}
      >
        <span>
          <div style={{ transform: 'translate(' + -25 * (frame % 4) + '%,' + -50 * Math.floor(frame / 4) + '%)' }}>
            <Picture source={sheet} />
          </div>
        </span>
        <div>
          네 발 걷기<small>{current ? '자세 모형 편집' : '자세 모형 고르기'}</small>
        </div>
        <i />
        <ToolIcon name="joint" />
      </button>
      {current && (
        <label>
          <input
            type="checkbox"
            checked={current.enabled}
            onChange={() => changeGuide(s, { ...current, enabled: !current.enabled })}
          />{' '}
          부탁할 때 모형 포함
        </label>
      )}
    </div>
  )
}
