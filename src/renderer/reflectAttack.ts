import { footLimit, motionKey, type Attack, type View } from '../shared/model'
import { canvas, type Session } from './session'

export function oppositeAttack(s: Session, target: View) {
  if (!s.attack || target.flip) return
  const dir = s.doc.game?.camera === 'quarter'
    ? ({ n: 'e', e: 'n', s: 'w', w: 's' } as const)[target.dir]
    : target.dir === 'e' ? 'w' : target.dir === 'w' ? 'e' : undefined
  const opposite = s.doc.turn?.find(v => v.dir === dir)
  if (!opposite || opposite.flip) return
  const action = s.motionFor(opposite)
  if (action?.kind === 'attack') return { opposite, action }
}

// Keep the target cut IDs for chained attacks. Unlike view.flip this is an editable copy.
export function reflectAttack(s: Session, target: View, source: Attack) {
  const previous = target.motions.find(m => motionKey(m) === motionKey(source))
  const action = structuredClone(source)
  action.id = previous?.id ?? crypto.randomUUID()
  const copies = new Map<string, string>()
  function reflect(id: string) {
    const found = copies.get(id)
    if (found) return found
    const original = s.image(id)!
    const c = canvas(original.width, original.height)
    const ctx = c.getContext('2d')!
    ctx.translate(c.width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(original, 0, 0)
    const image = s.add(c)
    copies.set(id, image)
    return image
  }
  s.remember()
  for (const [i, frame] of action.frames.entries()) {
    const stacks = s.doc.stacks
    const layers = stacks?.[frame.id]
    frame.id = previous?.frames[i]?.id ?? crypto.randomUUID()
    if (stacks) delete stacks[frame.id]
    delete s.picked[frame.id]
    if (stacks && layers) {
      stacks[frame.id] = layers.map(l => ({ ...l, id: crypto.randomUUID(), image: reflect(l.image) }))
    }
    const width = s.image(frame.image)!.width
    frame.image = reflect(frame.image)
    const pad = frame.pad
    if (pad) [pad.left, pad.right] = [pad.right, pad.left]
    // Foot anchors use output coordinates. Spots mark pixels on the original canvas.
    frame.foot[0] = Math.max(0, Math.min(footLimit(s.doc, pad)[0], s.doc.outputWidth - frame.foot[0]))
    if (frame.spots) frame.spots = frame.spots.map(([x, y]) => [width - 1 - x, y])
  }
  if (previous) target.motions[target.motions.indexOf(previous)] = action
  else target.motions.push(action)
  s.dir = target.dir
  s.selected = action.strike
  s.changed()
}
