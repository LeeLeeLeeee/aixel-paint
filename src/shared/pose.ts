import { z } from 'zod'

// Square reference space. Keep handles independent of source and export resolution.
const coord = z.number().min(-1000).max(1500)
const point = z.object({ x: coord, y: coord })
const size = z.number().min(30).max(1000)
const box = point.extend({ w: size, h: size })
export const joints = ['front', 'back', 'farFront', 'farBack', 'tail', 'head', 'body'] as const
const delta = z.partialRecord(z.enum(joints), point)
export const walkGuide = z.object({
  enabled: z.boolean(),
  rig: z.object({ head: box, body: box, floor: coord, tail: point.optional() }),
  cuts: z.array(delta).length(8)
})
export type Joint = (typeof joints)[number]
export type Guide = z.infer<typeof walkGuide>
export type Rig = Guide['rig']
export type Point = z.infer<typeof point>
