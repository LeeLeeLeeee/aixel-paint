import { expect, it } from 'vitest'
import { turnPrompt } from '../src/main/runs'

it.each([false, true])('offers the five body types for each facing (quarter=%s)', quarter => {
  for (const dir of ['s', 'n', 'w', 'e'] as const) {
    const text = turnPrompt({ quarter, dir, walk: true, beat: new Uint8Array(1) })
    expect(text.match(/CASE /g)).toHaveLength(5)
    for (const kind of ['two walking legs', 'four or more legs', 'airborne on wings', 'long limbless body', 'other legless body']) {
      expect(text).toContain('CASE ' + kind)
    }
    expect(text.split('CASE ')[0]).not.toMatch(/boot|foot timing|both feet/i)
    expect(text).toContain('85–90% of resting height')
    expect(text).toContain('fins and tail')
    expect(text).not.toMatch(/TWO THIRDS|distinctly TALL/)
    expect(text).toContain('Reference 2')
    expect(text).toContain(quarter ? 'isometric' : 'top-down')
  }
})

it('uses the same anatomical diagonal after turning', () => {
  const text = (dir: 's' | 'n') => turnPrompt({ dir, quarter: true, walk: true })
  expect(text('s')).toContain('Anatomical right is on screen LEFT')
  expect(text('n')).toContain('Anatomical right is on screen RIGHT')
  for (const dir of ['s', 'n'] as const) expect(text(dir)).toContain('1 right front and left hind')
})

it('does not require two feet for a neutral pose or a single facing', () => {
  for (const quarter of [true, false]) {
    expect(turnPrompt({ quarter })).not.toMatch(/boot|both feet|hip width/i)
    expect(turnPrompt({ quarter, dir: 'w' })).not.toMatch(/boot|both feet|hip width/i)
  }
})

it('uses the chosen impact and matching diagonal start without changing the pace in the prompt', () => {
  const request = turnPrompt({ dir:'e', quarter:true, action:'attack', count:7, strike:4, joined:true, beat:new Uint8Array(1) })
  expect(request).toContain('UPPER RIGHT away')
  expect(request).toContain('4 equal columns')
  expect(request).toContain('cells 1 through 7')
  expect(request).toContain('impact in cell 5')
  expect(request).toContain('reference 2 into cell 1')
  expect(request).not.toMatch(/ONLY the action timing|ms\b|pace/)
})

it.each([
  ['s', 'LOWER RIGHT', 'BELOW'], ['n', 'UPPER LEFT', 'ABOVE'],
  ['e', 'UPPER RIGHT', 'RIGHT'], ['w', 'LOWER LEFT', 'LEFT']
] as const)('places the striking end on the correct screen side for %s', (dir, diagonal, straight) => {
  for (const quarter of [true, false]) {
    for (const strike of [3, 2]) {
      const prompt = turnPrompt({ dir, quarter, action: 'attack', strike })
      expect(prompt).toContain('impact in cell ' + (strike + 1))
      expect(prompt).toContain('screen ' + (quarter ? diagonal : straight) + ' relative to')
      if (quarter && (dir === 'e' || dir === 'n')) {
        expect(prompt).toContain('right hand is on screen RIGHT in this rear view')
        expect(prompt).toContain('across the body')
      }
    }
  }
})
