import { clearDraftHaze, clearSheetHaze } from '../core/pixels'
import { turnMark, turnSeam, preparationHeight, cycleHeight, turnHeight } from '../core/turn'
import { facing, type Profile, type MotionData, type View } from '../shared/model'
import { Session, canvas, png } from './session'

const order = ['s', 'n', 'w', 'e'] as const
const id = () => crypto.randomUUID()
type Point = [number, number]

function pieces(sheet: HTMLCanvasElement, cols: 1 | 2 | 3 | 4, frontAttack = false) {
  const { width, height } = sheet
  const spots: number[] = []
  const ctx = sheet.getContext('2d')!
  const pixels = ctx.getImageData(0, 0, width, height)
  clearSheetHaze(pixels.data, width, spots)
  const clean = canvas(width, height)
  clean.getContext('2d')!.putImageData(pixels, 0, 0)
  const rows = cols === 1 ? 1 : 2
  return Array.from({ length: cols * rows }, (_, i) => {
    const y = Math.round((Math.floor(i / cols) * height) / rows)
    const h = Math.round(((Math.floor(i / cols) + 1) * height) / rows) - y
    const edge = (n: number) =>
      cols === 3 && n > 0 && n < cols ? turnSeam(pixels.data, width, y, h, n) : Math.round((n * width) / cols)
    const x = edge(i % cols)
    const w = edge((i % cols) + 1) - x
    const c = canvas(w, h)
    const context = c.getContext('2d')!
    context.drawImage(clean, -x, -y)
    const mark = turnMark(context.getImageData(0, 0, w, h).data, w, frontAttack)
    const points = spots
      .map((p) => [(p % width) - x, Math.floor(p / width) - y])
      .filter(([a, b]) => a >= 0 && b >= 0 && a < w && b < h)
    return { c, mark, points }
  })
}

// Keep the same sampling scale for a whole stride. Direction sheets can have different resolutions.
function fit({ c, mark, points }: ReturnType<typeof pieces>[number], size: number, height = mark.height) {
  const scale = turnHeight(size) / height
  const x = size / 2 - mark.x * scale
  const y = (size * 5) / 6 - mark.y * scale
  const picture = canvas(size, size)
  const ctx = picture.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(c, x, y, c.width * scale, c.height * scale)
  const pixels = ctx.getImageData(0, 0, size, size)
  clearDraftHaze(pixels.data, size, true)
  ctx.putImageData(pixels, 0, 0)
  const spots = points
    .map(([a, b]): Point => [Math.round(x + a * scale), Math.round(y + b * scale)])
    .filter(([a, b]) => a >= 0 && b >= 0 && a < size && b < size)
  return { picture, spots }
}

export function newTurn(name: string, sheet: HTMLCanvasElement, game: Profile) {
  const images = pieces(sheet, 2).map((p) => fit(p, 900))
  const s = Session.create(name, images[0].picture, game)
  const size = Math.min(576, game.screenHeight ?? 1080)
  s.doc.outputHeight = s.doc.outputWidth = size
  s.doc.kind = 'character'
  s.active = 'walk'
  s.doc.turn = facing.options.map((dir) => {
    const { picture, spots } = images[order.indexOf(dir)]
    return {
      dir,
      motions: [],
      id: id(),
      spots,
      image: dir === 's' ? s.doc.layers[0].image : s.add(picture),
      foot: [Math.floor(size / 2), Math.floor((size * 5) / 6)]
    }
  })
  s.doc.ground = s.doc.turn[0].foot
  return s
}

const times = {
  attack: [70, 110, 50, 140, 70, 80],
  hit: [80, 60, 60, 70, 60, 70],
  defeat: [100, 100, 100, 80, 110, 240]
}

export function applyTurn(s: Session, view: View, sheet: HTMLCanvasElement, moving: boolean) {
  const kind = s.active
  if (kind === 'jump') throw Error('이 방향에 쓸 수 없는 동작입니다.')
  const cuts = pieces(
    sheet,
    !moving ? 1 : kind === 'walk' ? 4 : 3,
    moving && kind === 'attack' && view.dir === 's'
  )
  const height =
    !moving || kind === 'walk'
      ? cycleHeight(cuts.map((c) => c.mark))
      : preparationHeight(cuts[0].mark.height, kind === 'defeat' ? undefined : cuts[5].mark.height)
  const images = cuts.map((p) => fit(p, s.doc.width, height))
  s.remember()
  s.dir = view.dir
  if (moving) {
    const previous = view.motions.find((m) => m.kind === kind)
    const shared = s.doc.turn?.flatMap((v) => v.motions).find((m) => m.kind === kind)
    const frames = images.map(({ picture, spots }, i) => {
      const old = previous?.frames[i]
      return {
        id: old?.id ?? id(),
        image: s.add(picture),
        spots,
        ms: kind === 'walk' ? (old?.ms ?? 120) : (shared?.frames[i].ms ?? times[kind][i]),
        foot: old?.foot ?? ([...view.foot] as Point)
      }
    })
    const core = { id: previous?.id ?? id(), scale: previous?.scale ?? 100 }
    const motion: MotionData =
      kind === 'walk'
        ? {
            ...core,
            kind,
            frames: frames.map((frame, i) => ({
              ...frame,
              stride:
                previous?.kind === 'walk'
                  ? previous.frames[i].stride
                  : Math.max(1, Math.round(s.doc.outputHeight / 16))
            }))
          }
        : kind === 'attack'
          ? { ...core, kind, frames, strike: shared?.kind === 'attack' ? shared.strike : 3 }
          : { ...core, kind, frames }
    if (previous) view.motions[view.motions.indexOf(previous)] = motion
    else view.motions.push(motion)
    s.selected = motion.kind === 'attack' ? motion.strike : 0
  } else {
    view.image = s.add(images[0].picture)
    view.spots = images[0].spots
    if (view.dir === 's') s.doc.layers[0].image = view.image
    s.selected = -1
  }
  s.changed()
}

export async function requestView(s: Session, view: View, moving: boolean, text: string) {
  const views = s.doc.turn!
  function reference(entries: { image: string }[], cols: number) {
    const c = canvas(448 * cols, 896)
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    entries.forEach((t, i) =>
      ctx.drawImage(s.image(t.image)!, (i % cols) * 448, Math.floor(i / cols) * 448, 448, 448)
    )
    return png(c)
  }
  const ref = await reference(
    order.map((dir) => views.find((v) => v.dir === dir)!),
    2
  )
  const walk = moving && s.active === 'walk'
  const action = moving && s.active !== 'walk' && s.active !== 'jump' ? s.active : undefined
  const front = views[0].motions.find((m) => m.kind === s.active)
  const beat = moving && view.dir !== 's' && front ? await reference(front.frames, walk ? 4 : 3) : undefined
  return window.studio.generate({
    text: text.trim() || s.doc.name,
    turn: { dir: view.dir, walk, action, ref, beat }
  })
}
