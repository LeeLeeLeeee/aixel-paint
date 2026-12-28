import { z } from 'zod'

export const piece = z.enum([
  'window',
  'dialog',
  'bubble',
  'button-normal',
  'button-hover',
  'button-pressed',
  'bar-frame',
  'bar-fill',
  'bubble-tail',
  'heart-full',
  'heart-empty',
  'pointer'
])
export type Piece = z.infer<typeof piece>
export const batch = z.enum(['all', ...piece.options])
export type Batch = z.infer<typeof batch>
export function pieces(key: Batch) {
  if (key === 'all') return piece.options
  return [key]
}

export const dimensions: Record<Piece, [number, number]> = {
  window: [288, 272],
  dialog: [320, 160],
  bubble: [288, 144],
  'button-normal': [264, 100],
  'button-hover': [264, 100],
  'button-pressed': [264, 100],
  'bar-frame': [240, 48],
  'bar-fill': [208, 24],
  'bubble-tail': [84, 72],
  'heart-full': [56, 56],
  'heart-empty': [56, 56],
  pointer: [48, 48]
}
export const labels: Record<Piece, string> = {
  window: '창',
  dialog: '대화 상자',
  bubble: '말풍선',
  'bubble-tail': '꼬리',
  'button-normal': '보통',
  'button-hover': '올림',
  'button-pressed': '누름',
  'bar-frame': '빈 틀',
  'bar-fill': '채움',
  'heart-full': '찬 하트',
  'heart-empty': '빈 하트',
  pointer: '표시'
}
const edge = z.number().int().nonnegative()
const slice = z.tuple([edge, edge, edge, edge])
export type Slice = z.infer<typeof slice>
export const sliced = (key: Piece) => key !== 'pointer' && !key.startsWith('heart') && key !== 'bubble-tail'
export const guideKey = (key: Piece) => (key.startsWith('button-') ? 'button-normal' : key)
export const ui = z
  .object({
    text: z.string().max(1200),
    reference: z.uuid().optional(),
    parts: z.partialRecord(
      piece,
      z.object({
        id: z.uuid(),
        image: z.uuid(),
        slice,
        stretch: z.boolean().optional(),
        picked: z.boolean().optional() // The user chose the fill, so a new picture keeps it.
      })
    ),
    inset: slice
  })
  .refine(({ parts, inset }) => {
    const fits = (k: Piece, [l, t, r, b]: Slice) =>
      l + r < dimensions[k][0] && t + b < dimensions[k][1] && (k !== 'bubble' || Math.max(l, t, r, b) <= 64)
    return fits('bar-frame', inset) && piece.options.every((k) => !parts[k] || fits(k, parts[k].slice))
  })
export type Kit = z.infer<typeof ui>
