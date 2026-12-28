import { extension, edges } from '../core/repair'
import { clearEditHaze } from '../core/pixels'
import { canvas, decode, png, type Session } from './session'
import type { Sheet } from './jump'
import type { ArtResult } from '../shared/model'

export async function repair(
  s: Session,
  i: number,
  stopped: () => boolean,
  archive?: ArtResult
): Promise<Sheet> {
  await s.flush()
  const frames = s.bottomFrames,
    motion = structuredClone(s.motion!),
    cut = motion.frames[i]
  const frame = frames[i],
    { width: w, height: h } = frame
  const original = frame.getContext('2d')!.getImageData(0, 0, w, h)
  const { dx, dy, width, height, boxes, pad } = extension(original.data, w, h, cut.pad)
  if (!boxes.length) throw Error('칸 끝에서 잘린 곳이 없습니다.')
  const size = Math.max(width, height)
  const source = canvas(size, size),
    mask = canvas(size, size)
  const pen = source.getContext('2d')!,
    select = mask.getContext('2d')!
  const x = Math.floor((size - width) / 2),
    y = Math.floor((size - height) / 2)
  pen.drawImage(frame, x + dx, y + dy)
  select.fillRect(0, 0, size, size)
  select.fillStyle = '#fff'
  for (const b of boxes) select.fillRect(x + b.x, y + b.y, b.w, b.h)
  const bytes = await png(source),
    stencil = await png(mask)
  const same = (a: Uint8Array, b?: Uint8Array) => a.length === b?.length && a.every((v, k) => v === b[k])
  if (archive && (!same(bytes, archive.edit?.source) || !same(stencil, archive.edit?.mask)))
    throw Error('요청한 뒤 그림이 바뀌었습니다. 이전 그림으로 되돌린 뒤 열어 주세요.')
  if (stopped()) throw Error('그리기를 멈췄습니다.')
  const result =
    archive?.pictures ??
    (await window.studio.generate({
      text:
        '잘린 그림 이어 그리기 · ' +
        (i + 1) +
        '번째 컷. Restore the missing tip of the silhouette at the ' +
        boxes.map((b) => b.side).join(' and ') +
        ' cut edge inside the white mask. Continue the existing contour and colors smoothly into the newly added transparent space. Round off the missing part naturally and leave clear transparent margin. Do not recenter or scale. Keep the exact pose and transparent square canvas.',
      edit: { cut: motion.id, repair: cut.id, source: bytes, mask: stencil }
    }))
  const answer = await decode(result[0])
  if (Math.abs(answer.width / answer.height - 1) > 0.01) throw Error('받은 그림의 비율이 다릅니다.')
  const before = pen.getImageData(x, y, width, height)
  const after = canvas(size, size, answer).getContext('2d')!.getImageData(x, y, width, height)
  const selected = select.getImageData(x, y, width, height).data
  clearEditHaze(before.data, after.data)
  const base = new Uint32Array(before.data.buffer),
    next = new Uint32Array(after.data.buffer)
  let added = 0
  for (let k = 0; k < base.length; k++) {
    if (!selected[k * 4]) continue
    base[k] = next[k]
    const col = k % width,
      row = Math.floor(k / width)
    if ((col < dx || col >= dx + w || row < dy || row >= dy + h) && after.data[k * 4 + 3] > 64) added++
  }
  if (added < 3 || Object.values(edges(before.data, width, height)).some(Boolean))
    throw Error('새 여백 안에서 그림이 끝나지 않았습니다. 다시 요청해 주세요.')
  const picture = canvas(width, height)
  picture.getContext('2d')!.putImageData(before, 0, 0)
  frames[i] = picture
  cut.image = crypto.randomUUID()
  cut.pad = pad
  return { frames, motion, ground: s.doc.ground! }
}
