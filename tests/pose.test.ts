import { expect, it } from 'vitest'
import { aim, defaultRig, feet, fitRig, newGuide, poseAt, reverseSteps } from '../src/core/walkPose'
import { walkGuide } from '../src/shared/pose'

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
  guide.cuts[2].front = { x: 24, y: -58 }
  const saved = walkGuide.parse(guide)
  before.forEach((p, i) => {
    expect(p.head.w).toBe(guide.rig.head.w)
    if (i !== 2) expect(poseAt(saved, i)).toEqual(p)
  })
  expect(poseAt(saved, 2).points.front!.y).toBe(before[2].points.front!.y - 58)
  saved.cuts[2] = {}
  expect(poseAt(saved, 2)).toEqual(before[2])
})

it('caps all four limbs at their original lengths and saves only reachable targets', () => {
  for (const biped of [false, true]) {
    const g = newGuide(defaultRig, biped)
    for (let i = 0; i < 8; i++) {
      const rest = poseAt(g, i)
      expect(rest.legs.some((l) => Math.abs(l.paw.y - g.rig.floor) < 0.001)).toBe(true)
      for (const key of feet) {
        expect(aim(g, i, key, { x: 1, y: 1 }, false)).toBe(true)
        const l = poseAt(g, i).legs[feet.indexOf(key)]
        expect(Math.hypot(l.paw.x - l.root.x, l.paw.y - l.root.y)).toBeCloseTo(l.reach)
        expect(l.paw.x - l.rest.x).toBeCloseTo(g.cuts[i][key]!.x)
        expect(l.paw.y - l.rest.y).toBeCloseTo(g.cuts[i][key]!.y)
      }
    }
    expect(walkGuide.parse(g)).toEqual(g)
  }
})
it('pivots on the hip only as far as needed, preserving the spine and the planted leg', () => {
  const g = newGuide(defaultRig)
  const before = poseAt(g, 2)
  const target = { x: 640, y: 130 }
  expect(aim(g, 2, 'front', target, false)).toBe(true)
  expect(aim(g, 2, 'front', target, true)).toBe(false)
  const p = poseAt(g, 2)
  expect(p.points.front!.y).toBeCloseTo(target.y)
  expect(p.hip.x).toBeCloseTo(before.hip.x)
  expect(p.hip.y).toBeCloseTo(before.hip.y)
  expect(Math.hypot(p.shoulder.x - p.hip.x, p.shoulder.y - p.hip.y)).toBeCloseTo(defaultRig.body.w * 0.62)
  expect(p.head.y).toBeLessThan(before.head.y)
  expect(aim(g, 2, 'front', { x: 980, y: 10 }, true)).toBe(true)
  g.cuts[2] = {}
  expect(poseAt(g, 2)).toEqual(before)
})

it('uses the measured shoulder, hip and sole for all strides without stretching', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4)
  for (let y = 10; y < 90; y++) {
    const width = y < 40 ? 20 : 10
    for (let x = 50 - width; x < 50 + width; x++) {
      data.set(y < 60 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * 100 + x) * 4)
    }
  }
  const rig = fitRig(data, 100, true)
  expect(rig.body.y - rig.body.h / 2).toBe(390)
  expect(rig.body.y + rig.body.h / 2).toBe(590)
  expect(rig.floor).toBe(900)
  const g = newGuide(rig, true)
  for (const stride of [5, 64, 95]) {
    g.stride = stride
    for (let i = 0; i < 8; i++) {
      const p = poseAt(g, i)
      expect(p.hip.y - p.shoulder.y).toBeCloseTo(200)
      expect(p.legs[1].reach).toBeCloseTo(310)
      for (const leg of p.legs) {
        const distance = (a: typeof leg.paw, b: typeof leg.paw) => Math.hypot(a.x - b.x, a.y - b.y)
        expect(distance(leg.root, leg.knee) + distance(leg.knee, leg.paw)).toBeLessThanOrEqual(leg.reach + 0.001)
      }
    }
  }
})

it('starts with the visible leg forward on two feet and the visible foreleg forward on four; swaps all eight poses', () => {
  for (const biped of [false, true]) {
    const g = newGuide(defaultRig, biped)
    const p = poseAt(g, 0).points
    expect(p.front!.x > p.farFront!.x).toBe(!biped)
    expect(p.back!.x > p.farBack!.x).toBe(biped)
    g.cuts[2].head = { x: 27, y: -19 }
    const swapped = reverseSteps(g)
    for (let i = 0; i < 8; i++) expect(poseAt(swapped, i)).toEqual(poseAt(g, (i + 4) % 8))
  }
})

it('does not flip the body when a paw crosses behind the hip', () => {
  for (const biped of [false, true]) {
    const { hip } = poseAt(newGuide(defaultRig, biped), 2)
    const tilts = [-1, 1].map((d) => {
      const g = newGuide(defaultRig, biped)
      aim(g, 2, 'front', biped ? { x: hip.x + d, y: hip.y + 150 } : { x: hip.x - 200, y: hip.y + d }, true)
      return poseAt(g, 2).body.tilt
    })
    expect(Math.abs(tilts[0] - tilts[1])).toBeLessThan(0.1)
  }
})
