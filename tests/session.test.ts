import { expect, it, vi } from 'vitest'
import { layer, pieceName } from '../src/renderer/layers'
import { Session } from '../src/renderer/session'
import type { Painting } from '../src/shared/model'

const picture = () => ({ width: 1000, height: 1000 }) as HTMLCanvasElement
function session(count: number) {
  const images = Object.fromEntries(Array.from({ length: count }, (_, i) => ['p' + i, picture()]))
  const doc = { width: 1000, height: 1000, motions: [], layers: [{ image: 'p0' }], id: 'd' } as unknown as Painting
  return { s: new Session(doc, images), images }
}
function replace(s: Session, count: number) {
  s.remember()
  const table = (s as unknown as { images: Record<string, HTMLCanvasElement> }).images
  for (let i = 0; i < count; i++) table['p' + i] = picture()
}
it('limits undo history by the pictures each step replaced', () => {
  const { s } = session(32)
  for (let i = 0; i < 10; i++) replace(s, 32)
  // The newest snapshot is not replaced yet when it is remembered, so one more step fits.
  expect(s.past.length).toBe(5)
})
it('keeps the usual number of steps for single cuts and at least two large ones', () => {
  const { s } = session(32)
  for (let i = 0; i < 40; i++) replace(s, 1)
  expect(s.past.length).toBe(24)
  const big = session(100).s
  for (let i = 0; i < 6; i++) replace(big, 100)
  expect(big.past.length).toBe(2)
})

it('replaces the underlying picture and moves hidden annotations by the change in padding', () => {
  const { s, images } = session(3)
  const old = { id: 'cut', image: 'p0', pad: { left: 2, top: 3, right: 0, bottom: 0 } }
  const next = { id: 'cut', image: 'p2', pad: { left: 12, top: 1, right: 0, bottom: 0 } }
  const star = { ...layer('p1', '별'), visible: false }
  s.doc.stacks = { cut: [layer('p0', '여우'), star] }
  const drawImage = vi.fn()
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage }) }) })
  try {
    s.replaceBottom(next, old)
    expect(s.bottom(next)).toBe(images.p2)
    expect(next.image).toBe('p2')
    expect(drawImage).toHaveBeenCalledWith(images.p1, 10, -2)
    expect(star.image).not.toBe('p1')
    expect(star.visible).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps redrawing and measuring the body when a moved piece sits behind it', () => {
  const { s, images } = session(3)
  const cut = { id: 'd', image: 'p0' }
  const back = layer('p1', pieceName), body = layer('p0', '그림')
  s.doc.stacks = { d: [back, body] }
  expect(s.bottom(cut)).toBe(images.p0)
  expect(s.layer).toBe(body)
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) })
  try {
    s.replaceBottom({ ...cut, image: 'p2' }, cut)
  } finally {
    vi.unstubAllGlobals()
  }
  expect(body.image).toBe('p2')
  expect(back.image).toBe('p1')
})

it('keeps an attack request typed after the step being undone', () => {
  vi.stubGlobal('window', { setTimeout: () => 0 })
  vi.stubGlobal('clearTimeout', () => {})
  const { s } = session(1)
  const attack = { id: 'a', kind: 'attack', name: '센 주먹', scale: 100, strike: 3, planned: 6, frames: [] }
  s.doc.motions = [attack] as unknown as Painting['motions']
  s.active = 'attack'
  s.remember()
  s.attack!.strike = 4
  s.attack!.text = '위로 올려 친다'
  s.undo()
  expect(s.attack).toMatchObject({ strike: 3, text: '위로 올려 친다' })
  s.undo(true)
  expect(s.attack).toMatchObject({ strike: 4, text: '위로 올려 친다' })
  vi.unstubAllGlobals()
})

it('says so when the chosen game is gone instead of quietly switching to the original', () => {
  const { s } = session(1)
  const game = (gameId: string) => ({ schemaVersion: 1 as const, version: 1, gameId, view: 'side' as const, tileSize: null })
  s.doc.kind = 'prop'
  s.doc.game = game('a')
  s.setGames([game('a'), game('b')])
  expect(s.lostGame).toBe(false)
  s.chooseGame(game('b'))
  s.setGames([game('a')])
  expect([s.destination, s.lostGame]).toEqual([undefined, true])
  s.setGames([game('a')])
  expect(s.lostGame).toBe(true)
  s.chooseGame(game('a'))
  expect(s.lostGame).toBe(false)
})
