import { afterEach, expect, it, vi } from 'vitest'
import { facing, painting, type Attack, type Profile, type View } from '../src/shared/model'
import { layer } from '../src/renderer/layers'
import { oppositeAttack, reflectAttack } from '../src/renderer/reflectAttack'
import { Session, canvas } from '../src/renderer/session'

afterEach(() => vi.unstubAllGlobals())

const id = () => crypto.randomUUID()
function setup(camera: Profile['camera'] = 'quarter') {
  vi.stubGlobal('window', { setTimeout: () => 0 })
  const ctx = { translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn() }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) })
  const group = id()
  const images: Record<string, HTMLCanvasElement> = {}
  function image() {
    const key = id()
    images[key] = canvas(100, 100)
    return key
  }
  const attacks: Attack[] = facing.options.map(() => ({
    kind: 'attack', id: id(), name: '쿵', group, scale: 100, strike: 1,
    frames: [70, 210].map(ms => ({ id: id(), image: image(), foot: [21, 40], ms }))
  }))
  const turn: View[] = facing.options.map((dir, i) => ({
    dir, id: id(), image: image(), foot: [24, 40], motions: [attacks[i]]
  }))
  const s = new Session({
    id: id(), kind: 'character', revision: 0, name: '코코', width: 100, height: 100,
    outputWidth: 48, outputHeight: 48, turn, original: image(), motions: [],
    layers: [{ name: '그림', image: turn[0].image, visible: true, locked: false }],
    game: { schemaVersion: 1, gameId: 'g', version: 1, view: 'top', camera, tileSize: null }
  }, images)
  s.active = 'attack'
  s.dir = 'n'
  return { s, turn, ctx, attacks }
}

it('pairs left and right at the same depth and skips standing flips and missing sources', () => {
  const q = setup()
  expect(q.turn.map(v => oppositeAttack(q.s, v)?.opposite.dir)).toEqual(['w','n','e','s'])
  const { s, turn } = setup('top-down')
  expect(turn.map(v => oppositeAttack(s, v)?.opposite.dir)).toEqual([undefined,'w',undefined,'e'])
  turn[1].flip = true
  expect(turn.every(v => !oppositeAttack(s,v))).toBe(true)
  turn[1].flip = false
  turn[1].motions = []
  expect(oppositeAttack(s, turn[3])).toBeUndefined()
})

it('reflects only one attack with independent layers, padding, timing and stable cut IDs in one undo', () => {
  const { s, turn, ctx, attacks } = setup()
  const source = attacks[1], target = attacks[2]
  const first = source.frames[0]
  first.pad = { left: 6, top: 4, right: 2, bottom: 0 }
  first.spots = [[11, 22]]
  first.image = s.add(canvas(108,104))
  const star = { ...layer(s.add(canvas(108,104)), '별'), group: id(), visible: false }
  const key = target.frames[0].id
  s.doc.stacks = { [first.id]: [layer(first.image, '그림'), star], [key]: [layer(target.frames[0].image, '전')] }
  const before = structuredClone(s.doc)
  s.notes = { n: '왼뒤: 3컷 그림의 일부가 잘렸습니다.', e: '오른뒤' }
  reflectAttack(s, turn[2], source)
  expect(s.notes).toEqual({ n: undefined, e: '오른뒤' })
  expect(ctx.scale).toHaveBeenCalledWith(-1, 1)
  expect(ctx.translate).toHaveBeenCalledWith(108, 0)
  expect(s.motion?.id).toBe(target.id)
  expect(s.motion?.frames[0]).toMatchObject({ id: key, pad: { left: 2, right: 6 }, spots: [[96,22]], foot: [27,40] })
  expect(s.motion?.frames.map(f => f.ms)).toEqual([70,210])
  expect(s.doc.stacks[key][1]).toMatchObject({ group: star.group, visible: false })
  expect(s.doc.stacks[key][1].image).not.toBe(star.image)
  expect(s.doc.stacks[key][0].image).toBe(s.motion?.frames[0].image)
  expect(turn[1]).toEqual(before.turn![1])
  const after = painting.parse(s.doc)
  expect(s.past).toHaveLength(1)
  s.undo()
  expect(s.doc).toEqual(before)
  s.undo(true)
  expect(s.doc).toEqual(after)
})

it.each([false, true])('reflects standing and walking with the chosen attack in one edit (other attacks: %s)', include => {
  const { s, turn, attacks } = setup()
  const [target,,, opposite] = turn
  s.dir = target.dir
  opposite.foot = [23, 41]
  opposite.motions.push({
    kind: 'walk', id: id(), scale: 100,
    frames: Array.from({ length: 8 }, (_, i) => ({
      id: id(), image: opposite.image, foot: [22, 39] as [number, number], stride: 2 + i, ms: 100 + i
    }))
  })
  const group = id()
  function extra(a: Attack) {
    return { ...a, id: id(), group, name: '둘', frames: a.frames.map(f => ({ ...f, id: id() })) }
  }
  const other = extra(attacks[3])
  opposite.motions.push(other)
  target.motions.push(extra(attacks[0]))
  const before = structuredClone(s.doc)
  reflectAttack(s, target, attacks[3], opposite, include ? [other] : [])
  expect(s.doc.layers[0].image).toBe(target.image)
  expect(s.doc.ground).toEqual([25, 41])
  expect(target.motions.find(m => m.kind === 'walk')?.frames[7]).toMatchObject({
    image: target.image, stride: 9, ms: 107, foot: [26, 39]
  })
  const second = target.motions[1]
  if (include) expect(second.frames[0].image).toBe(target.motions[0].frames[0].image)
  else expect(second).toEqual(before.turn![0].motions[1])
  expect(opposite).toEqual(before.turn![3])
  painting.parse(s.doc)
  expect(s.past).toHaveLength(1)
  s.undo()
  expect(s.doc).toEqual(before)
})
