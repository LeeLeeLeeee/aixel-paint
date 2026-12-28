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
  reflectAttack(s, turn[2], source)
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
