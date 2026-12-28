import { attackTimes } from '../core/pace'
import { cadence, defaultStride, gait, outline, screenFront, track } from '../core/walk'
import { clearDraftHaze, clearSheetHaze } from '../core/pixels'
import { attackAnchor, fitWalk, centreQuarterWalk, quarterStep, quarterStand, turnMark, turnSeam, actionHeight, preparationHeight, cycleHeight, turnHeight } from '../core/turn'
import { facing, motionKey, type Profile, type MotionData, type View } from '../shared/model'
import { Session, canvas, png } from './session'

const order = ['s', 'n', 'w', 'e'] as const
const id = () => crypto.randomUUID()
type Point = [number, number]

function pieces(sheet: HTMLCanvasElement, cols: 1 | 2 | 3 | 4, frontAttack = false, quarterStandPose = false, count?: number) {
  const { width, height } = sheet
  const spots: number[] = []
  const ctx = sheet.getContext('2d')!
  const pixels = ctx.getImageData(0, 0, width, height)
  const mist = clearSheetHaze(pixels.data, width, spots)
  const clean = canvas(width, height)
  clean.getContext('2d')!.putImageData(pixels, 0, 0)
  const rows = cols === 1 ? 1 : 2
  const cells = Array.from({ length: count ?? cols * rows }, (_, i) => {
    const y = Math.round((Math.floor(i / cols) * height) / rows)
    const h = Math.round(((Math.floor(i / cols) + 1) * height) / rows) - y
    const edge = (n: number) =>
      cols === 3 && n > 0 && n < cols ? turnSeam(pixels.data, width, y, h, n) : Math.round((n * width) / cols)
    const x = edge(i % cols)
    const w = edge((i % cols) + 1) - x
    const c = canvas(w, h)
    const context = c.getContext('2d')!
    context.drawImage(clean, -x, -y)
    const data = context.getImageData(0, 0, w, h).data
    const body = turnMark(data, w, frontAttack)
    const mark = quarterStandPose ? quarterStand(data, w, body) : body
    const reach = [w, -1, -1]
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 128) continue
      const a = ((i - 3) / 4) % w
      reach[0] = Math.min(reach[0], a)
      reach[1] = Math.max(reach[1], a)
      reach[2] = (i - 3 - 4 * a) / 4 / w
    }
    const points = spots
      .map((p) => [(p % width) - x, Math.floor(p / width) - y])
      .filter(([a, b]) => a >= 0 && b >= 0 && a < w && b < h)
    return { c, mark, points, reach }
  })
  return { cells, mist }
}
type Cell = ReturnType<typeof pieces>['cells'][number]
const mistNote = {
  cleared: '바탕이 뿌옇게 와서 걷었습니다. 반투명한 옷, 흰 수염, 빛이 함께 지워졌으면 다시 그려 주세요.',
  left: '뿌연 바탕이 일부 남았습니다. 어둡게 해서 보고 다시 그려 주세요.'
}

// Keep the same sampling scale for a whole stride. Direction sheets can have different resolutions.
function fit({ c, mark, points, reach }: Cell, size: number, height = mark.height) {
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
  const [left, right, bottom] = reach
  // A long weapon can leave the sheet cell or the cut on any side.
  const clipped =
    left === 0 ||
    right === c.width - 1 ||
    x + left * scale < 0 ||
    x + (right + 1) * scale > size ||
    y + (bottom + 1) * scale > size ||
    (mark.y - mark.tip + 1) * scale > (size * 5) / 6
  return { picture, spots, clipped }
}

export function facingLabels(quarter: boolean) {
  return quarter
    ? { s: '↘ 오른앞', e: '↗ 오른뒤', n: '↖ 왼뒤', w: '↙ 왼앞' }
    : { s: '↓ 앞', e: '→ 오른쪽', n: '↑ 뒤', w: '← 왼쪽' }
}
function noteOf(images: { clipped: boolean }[], mist?: keyof typeof mistNote, names?: string[]) {
  const cut = images.flatMap(({ clipped }, i) => (clipped ? [names?.[i] ?? i + 1 + '컷'] : []))
  return [mist && mistNote[mist], cut.length && cut.join(', ') + ' 그림의 일부가 잘렸습니다. 다시 그려 주세요.']
    .filter(Boolean)
    .join(' ')
}

export function newTurn(name: string, sheet: HTMLCanvasElement, game: Profile, size: number) {
  const { cells, mist } = pieces(sheet, 2, false, game.camera === 'quarter')
  const images = cells.map((p) => fit(p, 900))
  const s = Session.create(name, images[0].picture, game)
  const labels = facingLabels(game.camera === 'quarter')
  s.notes.sheet = noteOf(images, mist, order.map((dir) => labels[dir].slice(2)))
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
  hit: [80, 60, 60, 70, 60, 70],
  defeat: [100, 100, 100, 80, 110, 240]
}

export function applyTurn(s: Session, view: View, sheet: HTMLCanvasElement, moving: boolean, keepSelection = false) {
  const kind = s.active
  if (kind === 'jump') throw Error('이 방향에 쓸 수 없는 동작입니다.')
  const attack = moving ? s.attack : undefined
  const count = attack ? attack.planned ?? attack.frames.length : undefined
  const quarter = s.doc.game?.camera === 'quarter'
  const {cells: cuts, mist} = pieces(
    sheet,
    !moving ? 1 : kind === 'walk' || (count && count > 6) ? 4 : 3,
    !!attack && !quarter && view.dir === 's',
    !moving && quarter, count
  )
  const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
  let height =
    !moving || kind === 'walk'
      ? cycleHeight(cuts.map((c) => c.mark))
      : actionHeight(
          pixels(s.bottom(view)),
          cuts.map((p) => pixels(p.c)),
          preparationHeight(cuts[0].mark.height, kind === 'defeat' ? undefined : cuts.at(-1)!.mark.height)
        )
  if (moving && kind === 'walk' && s.doc.game?.camera === 'quarter') {
    const old = view.motions.find(m => m.kind === 'walk')
    const contacts = [1, 5].map(i => {
      const pair = cuts.slice(i, i + 2).map(({ c, mark }) => ({
        mark, width: c.width, data: c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      }))
      const step = old?.frames[i].stride ?? defaultStride(s.doc.outputHeight)
      return quarterStep(pair, view.dir, step * height / turnHeight(s.doc.outputHeight))
    })
    centreQuarterWalk(cuts.map(c => c.mark), contacts)
  }
  let fixed: number | undefined
  if (moving && kind === 'walk') {
    const { width, height: rows } = cuts[0].c
    const shapes = cuts.map(({ c }) => outline(pixels(c).data, c.width, c.height))
    const body = track(shapes, cuts.map(({ mark }) => [mark.x, mark.y]), width, rows, gait(s.doc.name), screenFront(view.dir, s.doc.game?.camera === 'quarter'))
    if (!body) throw Error('걷기 그림에 빈 칸이 있습니다.')
    // A rear paw can be far from the centre of a long body. Match the
    // standing silhouette when following that paw would crop the head.
    const stand = pixels(s.bottom(view))
    const ref = outline(stand.data, stand.width, stand.height)
    const offset = (ref.x * ref.dx - 0.5) * height * 1.5
    const centre = shapes.reduce((sum, shape, i) => sum + shape.x * shape.dx * width - body.x[i], 0) / shapes.length
    const cropped = cuts.some(({ reach }, i) =>
      Math.max(body.x[i] - reach[0], reach[1] + 1 - body.x[i]) > height * 0.75)
    const dx = cropped && ref.bottom >= 0 ? centre - offset : 0
    cuts.forEach(({ mark }, i) => {
      mark.x = body.x[i] + dx
      mark.y = body.y[i]
    })
    if (body.even) fixed = defaultStride(s.doc.outputHeight)
    height = fitWalk(cuts, height)
  }
  if (attack && !quarter) {
    for (const cut of cuts) {
      const next = attackAnchor(pixels(cut.c).data, cut.c.width, cut.mark, view.dir)
      const [left, right, bottom] = cut.reach
      // Keep the old placement if moving the anchor would crop a weapon.
      if (Math.max(next.x - left, right + 1 - next.x) > height * 0.75 || bottom + 1 - next.y > height * 0.25) continue
      cut.mark = next
    }
  }
  const images = cuts.map((p) => fit(p, s.doc.width, height))
  s.remember()
  if (!keepSelection) s.dir = view.dir
  const note = noteOf(images, mist)
  s.notes = { ...s.notes, [view.dir]: note && facingLabels(s.doc.game?.camera === 'quarter')[view.dir].slice(2) + ': ' + note }
  if (moving) {
    const previous = view.motions.find(m => motionKey(m) === (attack ? motionKey(attack) : kind))
    // Undo must show the direction it empties, not the one being watched.
    if (keepSelection && !previous) s.past.at(-1)!.dir = view.dir
    const shared = attack ?? s.doc.turn?.flatMap((v) => v.motions).find((m) => m.kind === kind)
    const defaults = kind === 'attack' ? attackTimes(cuts.length, attack?.strike ?? 3, attack?.pace)
      : kind === 'walk' ? [] : times[kind]
    const first = attack && s.startFor(view)
    const frames = images.map(({ picture, spots }, i) => {
      const old = previous?.frames[i]
      const ms = kind === 'walk' ? 125 : shared?.frames[i]?.ms ?? defaults[i]
      if (!i && first) return { ...structuredClone(first), id: old?.id ?? id(), ms }
      return {
        id: old?.id ?? id(),
        image: s.add(picture),
        spots,
        ms,
        foot: (kind === 'walk' ? undefined : old?.foot) ?? ([...view.foot] as Point)
      }
    })
    const linked = first && view.motions.find(m => m.frames.some(f => f.id === first.id))
    const core = { id: previous?.id ?? id(), scale: linked?.scale ?? previous?.scale ?? 100 }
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
                  : defaultStride(s.doc.outputHeight)
            }))
          }
        : kind === 'attack'
          ? { ...attack, ...core, kind, frames, planned: undefined, strike: attack?.strike ?? 3 }
          : { ...core, kind, frames }
    if (motion.kind === 'walk') {
      const steps = cadence(motion.frames, motion.scale, fixed)
      motion.frames.forEach((f, i) => Object.assign(f, steps[i]))
    }
    motion.frames.forEach((f, i) => s.replaceBottom(f, previous?.frames[i]))
    if (previous) view.motions[view.motions.indexOf(previous)] = motion
    else view.motions.push(motion)
    if (!keepSelection) s.selected = motion.kind === 'attack' ? motion.strike : 0
  } else {
    view.image = s.add(images[0].picture)
    s.replaceBottom(view)
    view.spots = images[0].spots
    if (view.dir === 's') s.doc.layers[0].image = view.image
    s.selected = -1
  }
  s.changed()
}

export async function requestView(s: Session, view: View, moving: boolean, text: string, signal: AbortSignal) {
  const views = s.doc.turn!
  function reference(entries: { id:string; image: string }[], cols: number) {
    const c = canvas(448 * cols, 896)
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    entries.forEach((t, i) =>
      ctx.drawImage(s.bottom(t), (i % cols) * 448, Math.floor(i / cols) * 448, 448, 448)
    )
    return png(c)
  }
  const ref = await reference(
    order.map((dir) => views.find((v) => v.dir === dir)!),
    2
  )
  const walk = moving && s.active === 'walk'
  const action = moving && s.active !== 'walk' && s.active !== 'jump' ? s.active : undefined
  const front = s.motionFor(views[0])
  const attack = moving ? s.attack : undefined
  const count = attack ? attack.planned ?? attack.frames.length : undefined
  const first = attack && s.startFor(view)
  const beat = first ? await png(s.image(first.image)!)
    : moving && view.dir !== 's' && front ? await reference(front.frames, front.frames.length > 6 ? 4 : 3) : undefined
  if (signal.aborted) throw Error('그리기를 멈췄습니다.')
  return window.studio.generate({
    text: text.trim() || s.doc.name,
    turn: { quarter: s.doc.game?.camera === 'quarter', dir: view.dir, walk, action, ref, beat, count, strike: attack?.strike, joined: !!first }
  })
}
