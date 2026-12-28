import { motionNames } from '../shared/model'
import type { Session } from './session'
import { facingLabels } from './turnSheet'

// Images in the session are immutable. Check only new edits, even during playback.
export const backgroundFills = new WeakSet<HTMLCanvasElement>()
const backgrounds = new WeakMap<HTMLCanvasElement, boolean>()
function painted(image: HTMLCanvasElement) {
  const cached = backgrounds.get(image)
  if (cached !== undefined) return cached
  const ctx = image.getContext('2d')!
  const w = image.width - 1,
    h = image.height - 1
  const corners = [
    [0, 0],
    [0, h],
    [w, 0],
    [w, h]
  ]
  const filled = corners.filter(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3] >= 2).length >= 3
  backgrounds.set(image, filled)
  return filled
}

export function BackgroundNotice({ s, open, pending }: { s: Session; open: () => void; pending: boolean }) {
  const { doc } = s
  const views = doc.turn?.filter((v) => !v.flip) ?? [
    { dir: s.dir, image: doc.layers[0].image, id: doc.id, motions: doc.motions }
  ]
  const cuts = views
    .flatMap((v) => [
      { dir: v.dir, id: v.id, image: v.image, motion: undefined, kind: undefined, index: -1 },
      ...v.motions.flatMap((m) =>
        m.frames.map((f, index) => ({ dir: v.dir, id: f.id, image: f.image, motion: m, kind: m.kind, index }))
      )
    ])
    .filter((c) => painted(s.image(c.image)!))
  if (!cuts.length) return null
  const last = s.past.at(-1)
  const cut = cuts.find((c) => c.id === last?.cut) ?? cuts[0]
  const undo = last?.cut === cut.id && !last.images[cut.image] && backgroundFills.has(s.image(cut.image)!)
  function locate() {
    s.dir = cut.dir
    if (cut.motion?.kind === 'attack') s.attackId = s.attackKey(cut.motion)
    if (cut.kind) s.active = cut.kind
    s.selected = cut.index
    s.notify()
    open()
  }
  return (
    <div role="status" className="backgroundNotice">
      <strong>배경이 칠해진 컷 {cuts.length}장</strong>
      {doc.turn && facingLabels(doc.game?.camera === 'quarter')[cut.dir]}{' '}
      {cut.kind ? motionNames[cut.kind] + ' ' + (cut.index + 1) + '컷' : '기준 그림'} · 게임에도 배경이 함께 나갑니다.
      {!undo && ' 지우려면 배경 지우기로 바탕을 누르세요.'}
      <button disabled={pending} onClick={undo ? () => s.undo() : locate}>
        {undo ? '채우기 되돌리기' : '컷 열기'}
      </button>
    </div>
  )
}
