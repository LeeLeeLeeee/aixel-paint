import { expect, it } from 'vitest'
import { defaultRig, fitRig, newGuide, poseAt } from '../src/core/quadruped'
import { walkGuide } from '../src/shared/pose'
import { walkPrompt } from '../src/main/runs'

it('alternates the leading paw, with opposite tail extremes on cuts 3 and 7', () => {
  const guide = newGuide(defaultRig)
  const poses = guide.cuts.map((_, i) => poseAt(guide, i))
  const lead = poses.map((p) => p.points.front!.x - p.points.farFront!.x)
  expect(lead[0]).toBeGreaterThan(0)
  expect(lead[4]).toBeLessThan(0)
  const ys = poses.map((p) => p.tail!.y)
  expect(ys[2]).toBe(Math.min(...ys))
  expect(ys[6]).toBe(Math.max(...ys))
})

it('fits all poses from the opaque silhouette, but only moves the chosen paw on one cut', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4)
  expect(fitRig(data, 100)).toEqual(defaultRig)
  for (let y = 15; y < 85; y++)
    for (let x = y < 44 ? 52 : 30; x < (y < 44 ? 90 : 74); x++) data[4 * (100 * y + x) + 3] = 255
  data[data.length - 1] = 80
  const guide = newGuide(fitRig(data, 100))
  expect(guide.rig.floor).toBe(850)
  expect(guide.rig.head.w).toBeGreaterThan(defaultRig.head.w)
  const before = guide.cuts.map((_, i) => poseAt(guide, i))
  guide.cuts[2].front = { x: 174, y: -658 }
  const saved = walkGuide.parse(guide)
  before.forEach((p, i) => {
    expect(p.head.w).toBe(guide.rig.head.w)
    if (i !== 2) expect(poseAt(saved, i)).toEqual(p)
  })
  expect(poseAt(saved, 2).points.front!.y).toBe(before[2].points.front!.y - 658)
  saved.cuts[2] = {}
  expect(poseAt(saved, 2)).toEqual(before[2])
})

it('keeps the original motion instructions until explicitly enabled', () => {
  const guide = newGuide(defaultRig)
  expect(walkPrompt(guide.enabled)).not.toContain('Image 2')
  expect(walkPrompt(true)).toContain('Image 2')
  expect(walkPrompt(true)).not.toContain('The foremost paw MUST')
})
