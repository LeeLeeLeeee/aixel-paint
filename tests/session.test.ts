import { expect, it } from 'vitest'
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
