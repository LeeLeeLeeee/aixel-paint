import { z } from 'zod'

// Square reference space. Keep handles independent of source and export resolution.
const coord = z.number().min(-3000).max(3000)
const point = z.object({ x: coord, y: coord })
const size = z.number().min(30).max(1000)
const box = point.extend({ w: size, h: size })
export const joints = ['front', 'back', 'farFront', 'farBack', 'tail', 'head', 'body'] as const
const delta = z.object({
  front: point.optional(),
  back: point.optional(),
  farFront: point.optional(),
  farBack: point.optional(),
  head: point.optional(),
  body: point.optional(),
  tail: point.optional(),
  tilt: z
    .number()
    .min(-Math.PI / 2)
    .max(Math.PI / 2)
    .optional()
})
export const walkGuide = z.object({
  reverse: z.boolean().optional(),
  stride: z.number().min(5).max(95).optional(),
  biped: z.boolean().optional(),
  rig: z.object({ head: box, body: box, floor: coord, tail: point.optional() }),
  cuts: z.array(delta).length(8)
})
export type Joint = (typeof joints)[number]
export type Guide = z.infer<typeof walkGuide>
export type Rig = Guide['rig']
export type Point = z.infer<typeof point>
