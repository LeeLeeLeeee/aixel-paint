import { useEffect, useRef, useState } from 'react'
import { motionKey, motionName, viewMotion, type Attack, type MotionData, type View } from '../shared/model'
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
  const [together, includeWalk] = useState(false)
  const [all, includeOthers] = useState(false)
  const from = together ? opposite : target
  const walk = viewMotion(from, 'walk')
  const missingWalk = viewMotion(target, 'walk') && !viewMotion(opposite, 'walk')
  const others: Attack[] = []
  const kept: string[] = []
  for (const m of target.motions) {
    if (m.kind !== 'attack' || m.planned || motionKey(m) === motionKey(action)) continue
    const pair = viewMotion(opposite, motionKey(m))
    if (pair?.kind === 'attack') others.push(pair)
    else kept.push(motionName(m))
  }
  const reactions = target.motions.filter(m => m.kind === 'hit' || m.kind === 'defeat').map(motionName)
  const current = s.motionFor(target)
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
        <Clip s={s} strike={strike} view={from} motion={walk} flip={together}
          label={(walk ? '걷기' : '서기') + (together ? ' · 좌우 뒤집기' : '')} />
        <Clip s={s} strike={strike} view={target} motion={current} label={current ? '현재 공격' : '공격 없음 · 서기'} />
        <Clip s={s} strike={strike} view={opposite} motion={action} flip label={labels[opposite.dir] + ' 좌우 뒤집기'} />
      </div>
      <div className="mirrorOptions">
        <label><input type="checkbox" checked={together} disabled={!!missingWalk}
          onChange={e => includeWalk(e.target.checked)} />걷기와 서기도 함께 뒤집기</label>
        {missingWalk && <small>{labels[opposite.dir]} 걷기가 아직 없어요.</small>}
        {!!others.length && <label><input type="checkbox" checked={all}
          onChange={e => includeOthers(e.target.checked)} />다른 공격도 함께 뒤집기 · {others.map(motionName).join(', ')}</label>}
        {together && !!reactions.length && <small>함께 바뀌지 않음 · {reactions.join(', ')}</small>}
        {!!kept.length && <small>맞은편 그림이 없어 유지 · {kept.join(', ')}</small>}
      </div>
      <p><ToolIcon name="alert" />{together
        ? labels[opposite.dir] + '의 서기' + (walk ? '와 걷기' : '') + '도 뒤집어 무기 든 손과 가방 위치를 공격에 맞춥니다.'
        : '무기를 든 손과 가방 위치가 ' + (walk ? '걷기' : '서기') + '와 반대로 보일 수 있어요.'}</p>
      <div className="row">
        <small>{labels[target.dir]}에서 선택한 동작은 직접 고친 그림과 레이어도 덮어씁니다. 한 번에 되돌릴 수 있어요.</small>
        <i />
        <button onClick={close}>취소</button>
        <button className="primary" onClick={() => {
          reflectAttack(s, target, action, together ? opposite : undefined, all ? others : [])
          close()
        }}><ToolIcon name="mirror" />뒤집은 공격 쓰기</button>
      </div>
    </dialog>
  )
}
