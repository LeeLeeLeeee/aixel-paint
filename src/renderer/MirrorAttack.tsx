import { useEffect, useRef, useState } from 'react'
import { motionName, viewMotion, type Attack, type MotionData, type View } from '../shared/model'
import { type Session } from './session'
import { reflectAttack } from './reflectAttack'
import { facingLabels } from './turnSheet'
import { ToolIcon } from './common/ToolIcon'
import './mirrorAttack.css'

function Clip({ s, view, motion, flip, strike, label }: {
  s: Session, view: View, motion?: MotionData, flip?: boolean, strike: boolean, label: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const ctx = c.getContext('2d')!
    const { width, height, outputWidth, outputHeight } = s.doc
    const scale = (motion?.scale ?? 100) / 100
    const start = performance.now()
    let timer: number
    let time = 0
    function draw(i: number) {
      const f = motion?.frames[i]
      const { image, foot } = f ?? view
      const art = s.image(image)!
      const x = foot[0] / outputWidth + (f?.pad?.left ?? 0) / width
      const y = foot[1] / outputHeight + (f?.pad?.top ?? 0) / height
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.save()
      ctx.translate(c.width / 2, c.height * 5 / 6)
      ctx.scale((flip ? -1 : 1) * scale * c.width, scale * c.height)
      ctx.drawImage(art, -x, -y, art.width / width, art.height / height)
      ctx.restore()
      if (!motion || !f || strike) return
      time += f.ms
      timer = window.setTimeout(() => draw((i + 1) % motion.frames.length), start + time - performance.now())
    }
    draw(strike && motion?.kind === 'attack' ? motion.strike : 0)
    return () => clearTimeout(timer)
  }, [s, view, motion, flip, strike])
  return <figure>
    <figcaption>{label}</figcaption>
    <canvas width={512} height={512} ref={ref} />
  </figure>
}

export type MirrorPreview = { target: View, opposite: View, action: Attack }

export function MirrorAttack({ s, target, opposite, action, close }: MirrorPreview & { s: Session, close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [strike, pause] = useState(false)
  const labels = facingLabels(s.doc.game?.camera === 'quarter')
  const walk = viewMotion(target, 'walk')
  const current = s.motionFor(target)
  const layers = current?.frames.some(f => s.doc.stacks?.[f.id])
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="mirrorAttack" onClose={close} onKeyDown={e => e.stopPropagation()}>
      <div className="row">
        <h3>{labels[target.dir]} · {motionName(action)}</h3>
        <i />
        <button aria-pressed={!strike} onClick={() => pause(false)}><ToolIcon name="play" />재생</button>
        <button aria-pressed={strike} onClick={() => pause(true)}>타격 컷</button>
      </div>
      <div className="mirrorClips">
        <Clip s={s} strike={strike} view={target} motion={walk} label={walk ? '걷기' : '서기'} />
        <Clip s={s} strike={strike} view={target} motion={current} label={current ? '현재 공격' : '공격 없음 · 서기'} />
        <Clip s={s} strike={strike} view={opposite} motion={action} flip label={labels[opposite.dir] + ' 좌우 뒤집기'} />
      </div>
      <p><ToolIcon name="alert" />무기를 든 손과 가방 위치가 {walk ? '걷기' : '서기'}와 반대로 보일 수 있어요.</p>
      <div className="row">
        <small>{labels[target.dir]} 공격 {action.frames.length}컷{layers ? '과 레이어' : ''}만 바꿉니다. 한 번에 되돌릴 수 있어요.</small>
        <i />
        <button onClick={close}>취소</button>
        <button className="primary" onClick={() => {
          reflectAttack(s, target, action)
          close()
        }}><ToolIcon name="mirror" />뒤집은 공격 쓰기</button>
      </div>
    </dialog>
  )
}
