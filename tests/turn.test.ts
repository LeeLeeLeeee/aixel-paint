import { readyMotions, type View } from '../src/shared/model'
import { expect, it } from 'vitest'
import { attackAnchor, centreQuarterWalk, quarterStep, quarterStand, actionHeight, preparationHeight, turnMark, turnSeam, headSpan } from '../src/core/turn'

it('keeps a raised prop out of the preparation scale and ignores outlying rows when estimating head width', () => {
  expect(preparationHeight(400, 390)).toBe(400)
  expect(preparationHeight(500, 390)).toBe(390)
  expect(preparationHeight(400)).toBe(400)
  const data = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 0; y < 85; y++) data.fill(255, 4 * (100 * y + 30), 4 * (100 * y + 70))
  data.fill(255, 4 * 2000, 4 * 2100)
  for (let y = 85; y < 100; y++) data.fill(255, 4 * (100 * y + 88), 4 * (100 * y + 96))
  expect(headSpan(data, 100)).toBe(40)
  expect(turnMark(data, 100, true).y).toBe(84)
  expect(turnMark(data, 100).y).toBe(99)
})

it('moves the cut only on the row where the swing protrudes', () => {
  const data = new Uint8ClampedArray(300 * 20 * 4)
  data.fill(255, 4 * 92, 4 * 108)
  expect(turnSeam(data, 300, 0, 10, 1)).toBeGreaterThan(107)
  expect(turnSeam(data, 300, 10, 10, 1)).toBe(100)
})

it('centres a quarter stand between the two soles, even when one hides the other at the ankle', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 0; y < 90; y++) data.fill(255, 4 * (100 * y + 30), 4 * (100 * y + 70))
  for (let y = 90; y < 100; y++) data.fill(255, 4 * (100 * y + 45), 4 * (100 * y + 60))
  data.fill(255, 4 * 9140, 4 * 9143)
  data.fill(255, 4 * 9039, 4 * 9044)
  const mark = turnMark(data, 100)
  expect(mark.y).toBe(99)
  expect(quarterStand(data, 100, mark)).toMatchObject({ x: 47, y: 95 })
})

it('moves the support sole back along a 2:1 diamond in all four directions', () => {
  for (const dir of ['s', 'e', 'n', 'w'] as const) {
    const right = dir === 's' || dir === 'e'
    const pair = [50, right ? 42 : 58].map(x => {
      const data = new Uint8ClampedArray(100 * 100 * 4)
      for (let y = 0; y < 100; y++) data.fill(255, 4 * (100 * y + x - 5), 4 * (100 * y + x + 6))
      return { data, width: 100, mark: { ...turnMark(data, 100), x: 50 } }
    })
    const centre = quarterStep(pair, dir, Math.sqrt(125))
    centreQuarterWalk(pair.map(p => p.mark), [undefined, centre])
    const [a, b] = pair.map(p => p.mark)
    expect(50 - a.x + (right ? 42 : 58) - b.x).toBeCloseTo(0)
    expect((right ? -8 : 8) + a.x - b.x).toBeCloseTo(right ? -10 : 10)
    expect(a.y - b.y).toBeCloseTo(dir === 's' || dir === 'w' ? -5 : 5)
  }
})

it('sizes an action by its head when the first pose crouches or lifts a prop', () => {
  const width = 200
  // A striped head on a plain body. Only the body gets shorter in a crouch.
  function figure(body: number, prop = 0) {
    const data = new Uint8ClampedArray(width * width * 4)
    const top = 190 - body - 60
    const box = (x: number, y: number, w: number, h: number, colour: number[]) => {
      for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) data.set([...colour, 255], 4 * (r * width + c))
    }
    box(70, top, 60, 20, [200, 60, 30])
    box(75, top + 20, 50, 40, [240, 210, 180])
    box(80, top + 30, 40, 8, [40, 20, 10])
    box(80, top + 60, 40, body, [30, 90, 70])
    if (prop) box(80, top - prop, 40, prop, [250, 200, 40])
    return { data, width }
  }
  const stand = figure(60)
  const height = (cut: typeof stand) => turnMark(cut.data, width).height
  expect(actionHeight(stand, [stand], 120)).toBe(120)
  // A five-step correction shrinks the final picture by only 13.7%.
  expect(actionHeight(stand, [stand], 104)).toBe(104)
  for (const cut of [figure(30), figure(60, 30)]) {
    expect(Math.abs(height(cut) / 120 - 1)).toBeGreaterThan(0.2)
    expect(Math.abs(actionHeight(stand, [cut], height(cut)) / 120 - 1)).toBeLessThan(0.06)
  }
})

it('counts a mirrored direction only when its partner is drawn', () => {
  const view = (dir: View['dir'], drawn: boolean, flip?: boolean) =>
    ({ dir, flip, motions: drawn ? [{ kind: 'hit' }] : [] }) as unknown as View
  const count = (turn: View[]) => readyMotions(turn).omitted.get('hit')
  expect(count([view('s', true), view('e', true), view('n', false), view('w', false, true)])).toBe(3)
  expect(count([view('s', true), view('e', false), view('n', false), view('w', false, true)])).toBe(1)
  // Old drawings of the mirrored direction itself are not used.
  expect(count([view('s', true), view('e', true), view('n', true), view('w', false, true)])).toBeUndefined()
  expect(count([view('s', false), view('e', false), view('n', false), view('w', true, true)])).toBeUndefined()
})

it('anchors a top-down swing on two planted feet, keeping forward steps and uncertain poses', () => {
  const data = new Uint8ClampedArray(120 * 100 * 4)
  const mark = { x: 65, y: 99, tip: 0, height: 100 }
  const fill = (x: number, top: number, bottom: number) => {
    for (let y = top; y <= bottom; y++) data.fill(255, 4 * (120 * y + x), 4 * (120 * y + x + 10))
  }
  fill(25, 20, 94)
  fill(88, 78, 99) // hammer
  expect(attackAnchor(data, 120, mark, 'e')).toEqual(mark)
  fill(55, 20, 93)
  for (const x of [35, 45]) fill(x, 20, 75) // body between the legs
  expect(attackAnchor(data, 120, mark, 'e')).toEqual({ ...mark, x: 45, y: 94 })
  expect(attackAnchor(data, 120, mark, 'n')).toEqual({ ...mark, x: 45, y: 94 })
  expect(attackAnchor(data, 120, mark, 'w')).toEqual(mark)
})

it('does not take a planted staff or a hanging tail for a foot', () => {
  const draw = (rects: number[][]) => {
    const data = new Uint8ClampedArray(400 * 400 * 4)
    for (const [x, y, w, h] of rects)
      for (let row = y; row < y + h; row++) data.fill(255, 4 * (400 * row + x), 4 * (400 * row + x + w))
    return data
  }
  const body = [[160, 60, 80, 90], [170, 150, 60, 90], [185, 240, 30, 60]]
  const staff = [[262, 80, 8, 220], [230, 170, 32, 14]]
  const tail = [[230, 200, 40, 20], [250, 200, 24, 98]]
  for (const extra of [staff, tail]) {
    const data = draw([...body, ...extra])
    const mark = turnMark(data, 400)
    for (const dir of ['s', 'e', 'n', 'w'] as const) expect(attackAnchor(data, 400, mark, dir)).toEqual(mark)
  }
})
