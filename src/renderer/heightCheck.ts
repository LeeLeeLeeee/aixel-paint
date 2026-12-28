import { heightWarnings, silhouette } from '../core/standing'
import { motionNames } from '../shared/model'
import type { Session } from './session'
import { facingLabels } from './turnSheet'

export function confirmHeights(s: Session, motions = s.doc.motions, turn = s.doc.turn) {
  const doc = { ...s.doc, motions, turn }
  const labels = facingLabels(doc.game?.camera === 'quarter')
  const differences = heightWarnings(doc, image => {
    const c = s.image(image)!
    const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    return silhouette(pixels, c.width, doc.outputHeight * c.height / doc.height).height
  })
  if (!differences.length) return true
  const rows = differences.map(({ dir, kind, name, base, current }) =>
    (dir ? labels[dir] + ' ' : '') + (name ?? motionNames[kind]) + '  ' + current + 'px · 기준 ' + base + 'px'
  )
  return confirm('기준 그림과 키가 10% 넘게 다른 동작이 있습니다.\n\n' + rows.join('\n') +
    '\n\n취소하면 동작에서 크기를 조절할 수 있습니다. 그대로 보낼까요?')
}
