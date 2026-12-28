import { footLimit, motionKey, type Attack, type MotionData, type Padding, type View } from '../shared/model'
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
export function reflectAttack(s: Session, target: View, source: Attack, together?: View, others: Attack[] = []) {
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
  type Art = Pick<View, 'id' | 'image' | 'foot' | 'spots'> & { pad?: Padding }
  function reflectArt(original: Art, frame: Art) {
    const stacks = s.doc.stacks
    const layers = stacks?.[original.id]
    if (stacks) delete stacks[frame.id]
    delete s.picked[frame.id]
    if (stacks && layers) {
      stacks[frame.id] = layers.map(l => ({ ...l, id: crypto.randomUUID(), image: reflect(l.image) }))
    }
    const width = s.image(original.image)!.width
    frame.image = reflect(original.image)
    const pad = frame.pad
    if (pad) [pad.left, pad.right] = [pad.right, pad.left]
    // Foot anchors use output coordinates. Spots mark pixels on the original canvas.
    const x = s.doc.outputWidth - original.foot[0]
    frame.foot = [Math.max(0, Math.min(footLimit(s.doc, pad)[0], x)), original.foot[1]]
    frame.spots = original.spots?.map(([x, y]) => [width - 1 - x, y])
  }
  function copy(motion: MotionData) {
    const previous = target.motions.find(m => motionKey(m) === motionKey(motion))
    const action = structuredClone(motion)
    action.id = previous?.id ?? crypto.randomUUID()
    action.frames.forEach((frame, i) => {
      frame.id = previous?.frames[i]?.id ?? crypto.randomUUID()
      reflectArt(motion.frames[i], frame)
    })
    if (previous) target.motions[target.motions.indexOf(previous)] = action
    else target.motions.push(action)
  }
  s.remember()
  if (together) {
    reflectArt(together, target)
    if (target === s.doc.turn![0]) {
      s.doc.layers[0].image = target.image
      s.doc.ground = target.foot
    }
    const walk = together.motions.find(m => m.kind === 'walk')
    if (walk) copy(walk)
  }
  copy(source)
  others.forEach(copy)
  // A note about the replaced drawing, such as a cropped weapon, no longer applies.
  s.notes = { ...s.notes, [target.dir]: undefined }
  s.dir = target.dir
  s.selected = source.strike
  s.changed()
}
