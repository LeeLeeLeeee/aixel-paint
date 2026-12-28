import { suggested, camera, viewOf } from '../core/receiver'
import type { Destination, Receipt } from '../shared/model'
import { compose, layer, insertPiece, drawingLayer, pieceName, type PieceSide, type Target } from './layers'
import { motionKey, viewMotion, drawnView, type View, type Attack, type Padding } from '../shared/model'
import { piece, type Piece } from '../shared/ui'
import { type Facing, motionName, imagesOf, dropPlainStacks, type Painting, type Profile, type Edition, type MotionData } from '../shared/model'

export function canvas(width: number, height: number, source?: CanvasImageSource) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  // Use the same CPU rounding for decoded PNGs and edited ImageData.
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  if (source) ctx.drawImage(source, 0, 0, width, height)
  return c
}
export function png(c: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(Error('PNG를 만들 수 없습니다.'))))
  ).then(async (b) => new Uint8Array(await b.arrayBuffer()))
}
function savedPng(worker: Worker, c: HTMLCanvasElement) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const fail = () => reject(Error('PNG를 만들 수 없습니다.'))
    worker.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => data ? resolve(new Uint8Array(data)) : fail()
    worker.onerror = fail
    createImageBitmap(c).then(bitmap => {
      worker.postMessage(bitmap, [bitmap])
    }).catch(fail)
  })
}
export async function decode(bytes: Uint8Array) {
  const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  if (img.width > 4096 || img.height > 4096) throw Error('가로와 세로가 4096px 이하인 PNG를 골라 주세요.')
  const c = canvas(img.width, img.height, img)
  img.close()
  return c
}
export const message = (e: unknown) => String(e).split('Error: ').pop()!
type Action = MotionData['kind']
type Snapshot = {
  attackId?: string
  guideOpacity?: number
  guide: Painting['guide']
  removedAttacks: Painting['removedAttacks']
  stacks: Painting['stacks']
  picked: Record<string, string>
  dir: Facing
  turn: Painting['turn']
  ui: Painting['ui']
  stage: Painting['stage']
  scene: Painting['scene']
  images: Record<string, HTMLCanvasElement>
  image: string
  visible: boolean
  motions: MotionData[]
  ground: Painting['ground']
  active: Action
  cut: string
}
export class Session {
  sent: Edition | null = null
  games: Profile[] = []
  private receipts: Receipt[] = []
  private initial = true
  private originalSent: Edition | null = null
  destination?: Destination
  // The game chosen before is gone, so the original game took its place.
  lostGame = false
  sending = false
  get receiver() {
    return this.games.find(g => g.gameId === this.destination?.gameId) ?? this.doc.game
  }
  setGames(games: Profile[]) {
    this.games = games
    const last = this.destination ?? (this.initial ? this.receipts[0] : undefined)
    this.initial = false
    const target = games.find(g => g.gameId === last?.gameId)
    const usable = target && camera(target) === viewOf(this.doc) ? target : undefined
    const lost = this.lostGame || (!!last && !usable && last.gameId !== (this.doc.game?.gameId ?? ''))
    if (this.sending) return
    this.chooseGame(usable, last?.height)
    this.lostGame = lost
    this.notify()
  }
  chooseGame(game?: Profile, height?: number) {
    if (this.sending) return
    this.destination = undefined
    this.lostGame = false
    this.sent = this.originalSent
    if (game && game.gameId !== this.doc.game?.gameId) {
      const gameId = game.gameId
      const prior = this.receipts.find(r => r.gameId === gameId)
      const size = this.doc.kind === 'character' ? height ?? prior?.height ?? suggested(this.doc, game) : undefined
      this.destination = {gameId, height:size}
      this.sent = prior && prior.height === size ? prior : null
    }
    this.notify()
  }
  async send(only?: string) {
    this.sending = true
    this.notify()
    try {
      const to = this.destination ?? {gameId:this.doc.game?.gameId ?? ''}
      const result = await window.studio.send(this.doc.revision, only, this.destination)
      this.sent = result
      if (!this.destination) this.originalSent = result
      this.receipts = [{...to, ...result}, ...this.receipts.filter(r => r.gameId !== to.gameId)]
    } finally {
      this.sending = false
      this.notify()
    }
  }
  past: Snapshot[] = []
  future: Snapshot[] = []
  status = '저장됨'
  error = ''
  // A moved or pasted part that is only on screen so far.
  unapplied = false
  private pending = false
  private busy?: Promise<void>
  private timer?: number
  private since = 0
  private version = 0
  private listeners = new Set<() => void>()
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  get = () => this.version
  notify = () => {
    this.version++
    this.listeners.forEach((fn) => fn())
  }
  constructor(
    public doc: Painting,
    private images: Snapshot['images'],
    private bytes?: Uint8Array
  ) {}
  get original() {
    return this.images[this.doc.original]
  }
  get base() {
    return this.images[this.doc.layers[0].image]
  }
  image(key?: string) {
    return key ? this.images[key] : undefined
  }
  add(c: HTMLCanvasElement) {
    const id = crypto.randomUUID()
    this.images[id] = c
    return id
  }
  active: Action = 'jump'
  attackId?: string
  attackKey(a: Attack) { return this.doc.turn ? motionKey(a) : a.id }
  get allAttacks() {
    return (this.doc.turn?.flatMap(v => v.motions) ?? this.doc.motions).filter(m => m.kind === 'attack')
  }
  get attacks() {
    const groups = new Map<string, Attack>()
    for (const m of this.allAttacks) {
      const key = this.attackKey(m)
      if (!groups.has(key) || groups.get(key)?.planned) groups.set(key, m)
    }
    return [...groups.values()]
  }
  attackSet(a: Attack) {
    return this.allAttacks.filter(m => this.attackKey(m) === this.attackKey(a))
  }
  get attack() {
    if (this.active !== 'attack') return
    const list = this.attacks
    return list.find(m => this.attackKey(m) === this.attackId) ?? list[0]
  }
  get startSource() {
    const start = this.attack?.start
    return this.allAttacks.find(m => m.id === start?.motion)
  }
  startFor(view?: View) {
    const source = this.startSource
    if (!source) return
    const i = source.frames.findIndex(f => f.id === this.attack?.start?.cut)
    return (view ? viewMotion(view, motionKey(source)) : source)?.frames[i]
  }
  get startingCut() {
    return this.startFor(this.view && drawnView(this.doc.turn!, this.view))
  }
  motionFor(v: View) {
    return viewMotion(v, this.attack ? motionKey(this.attack) : this.active)
  }
  showGuide = false
  guideOpacity = 80
  // The guide for the other body, two feet or four. Not saved.
  otherGuide: Painting['guide']
  // Pictures the user left touching the edge. A redrawn cut has a new id and is checked again.
  ignored = new Set<string>()
  dir: Facing = 's'
  // What a direction sheet could not settle, until that direction is drawn again. Not saved.
  notes: Partial<Record<Facing | 'sheet', string>> = {}
  get view() { return this.doc.turn?.find(t => t.dir === this.dir) }
  get motion() {
    if (this.view) return this.motionFor(this.view)
    if (this.attack) return this.attack.frames.length ? this.attack : undefined
    return this.doc.motions.find((m) => m.kind === this.active)
  }
  get frames() {
    return this.motion?.frames.map((f) => this.images[f.image]) ?? []
  }
  choose(action: Action, attackId?: string) {
    if (attackId) this.attackId = attackId
    this.active = action
    this.selected = this.motion ? 0 : -1
    this.notify()
  }
  picked: Record<string, string> = {}
  selected = -1
  uiKey:Piece='bubble'
  get selectedPiece(){return this.doc.ui?.parts[this.uiKey]}
  get target(): Target {
    return this.selectedPiece ?? this.motion?.frames[this.selected] ?? this.view ?? { id: this.doc.id, image: this.doc.layers[0].image }
  }
  get stack() { return this.doc.stacks?.[this.cut] }
  get layer() {
    return this.stack?.find(l => l.id === this.picked[this.cut]) ?? this.drawing
  }
  get ink() { return this.image(this.layer?.image) ?? this.picture }
  get drawing() { return drawingLayer(this.stack) }
  bottom(t: Target) { return this.images[drawingLayer(this.doc.stacks?.[t.id])?.image ?? t.image] }
  get bottomBase() { return this.bottom(this.doc.turn?.[0] ?? {id:this.doc.id, image:this.doc.layers[0].image}) }
  get bottomFrames() { return this.motion?.frames.map(f => this.bottom(f)) ?? [] }
  ensureStack(t: Target) {
    this.doc.stacks ??= {}
    const { locked, visible } = this.doc.layers[0]
    return this.doc.stacks[t.id] ??= [{ ...layer(t.image, '그림'), locked, visible }]
  }
  refresh(t: Target) {
    const stack = this.doc.stacks?.[t.id]
    if (stack) {
      stack[0].clip = false
      const shown = stack.filter(l => l.visible && l.opacity)
      if (shown.length === 1 && shown[0].opacity === 100 && !shown[0].clip) t.image = shown[0].image
      else {
        const { width, height } = this.images[stack[0].image]
        const dst = canvas(width, height)
        compose(this, dst, stack)
        t.image = this.add(dst)
      }
    }
    if (t.id === this.doc.id || t.id === this.doc.turn?.[0].id) this.doc.layers[0].image = t.image
  }
  // A new sheet replaces the underlying drawing. Keep annotations in unpadded coordinates.
  replaceBottom(t: Target & {pad?: Padding}, old?: Target & {pad?: Padding}) {
    if (old?.image === t.image) return
    const stacks = this.doc.stacks
    const stack = stacks?.[old?.id ?? t.id]
    if (!stacks || !stack) return
    if (old && old.id !== t.id) {
      stacks[t.id] = stack
      delete stacks[old.id]
      this.picked[t.id] = this.picked[old.id]
    }
    const { width, height } = this.images[t.image]
    const x = (t.pad?.left ?? 0) - (old?.pad?.left ?? 0)
    const y = (t.pad?.top ?? 0) - (old?.pad?.top ?? 0)
    const drawing = drawingLayer(stack)!
    drawing.image = t.image
    for (const item of stack) {
      if (item === drawing) continue
      const c = this.images[item.image]
      if (!x && !y && c.width === width && c.height === height) continue
      const next = canvas(width, height)
      next.getContext('2d')!.drawImage(c, x, y)
      item.image = this.add(next)
    }
    this.refresh(t)
  }
  get cut() {
    return this.selectedPiece?.id ?? this.motion?.frames[this.selected]?.id ?? this.view?.id ?? this.doc.id
  }
  get picture() {
    return this.image(this.selectedPiece?.image) ?? this.frames[this.selected] ?? this.image(this.view?.image) ?? this.base
  }
  select(index: number) {
    if (this.selected === index) return
    this.selected = index

    this.notify()
  }
  setSheet(motion: MotionData, frames: HTMLCanvasElement[], ground: [number, number]) {
    this.remember()
    this.doc.ground = ground
    const index = this.doc.motions.findIndex((m) => m.id === motion.id)
    const old = this.doc.motions[index]
    if (motion.kind === 'attack') this.attackId = motion.id
    if (index < 0) this.doc.motions.push(motion)
    else this.doc.motions[index] = motion
    motion.frames.forEach((f, i) => {
      this.images[f.image] = frames[i]
      this.replaceBottom(f, old?.frames[i])
    })
    this.select(motion.kind === 'attack' ? motion.strike : motion.kind === 'jump' ? 2 : 0)
    this.changed()
  }
  private thumbnail?: HTMLCanvasElement
  private saved = new Set<string>()
  static async open(id: string) {
    const { doc, pictures, sent, receipts } = await window.studio.open(id)
    try {
      const images: Snapshot['images'] = {}
      await Promise.all(
        [...imagesOf(doc)].map(async (key) => {
          images[key] = await decode(pictures[key])
        })
      )
      const session = new Session(doc, images)
      session.active = doc.turn ? 'walk' : doc.motions[0]?.kind ?? 'jump'
      session.saved = new Set(Object.keys(pictures))
      session.sent = session.originalSent = sent
      session.receipts = receipts ?? []
      return session
    } catch (e) {
      await window.studio.leave()
      throw e
    }
  }
  static create(name: string, c: HTMLCanvasElement, game?: Profile, bytes?: Uint8Array) {
    const { width, height } = c,
      original = crypto.randomUUID(),
      image = bytes ? crypto.randomUUID() : original
    const outputHeight = Math.min(Math.max(1, Math.round(height / 3)), game?.screenHeight ?? 1080)
    return new Session(
      {
        kind: 'prop',
        motions: [],
        id: crypto.randomUUID(),
        name: name.slice(0, 80),
        width,
        height,
        game,
        original,
        outputWidth: Math.max(1, Math.round((width * outputHeight) / height)),
        outputHeight,
        // Export the colors shown on screen: a PNG may carry a color profile that the exporter ignores.
        layers: [{ name: '그림', visible: true, locked: false, image }],
        revision: 0
      },
      { [original]: c, [image]: c },
      bytes
    )
  }
  private snapshot(): Snapshot {
    return {
      guide: structuredClone(this.doc.guide),
      removedAttacks: this.doc.removedAttacks,
      stacks: structuredClone(this.doc.stacks), picked: { ...this.picked },
      dir: this.dir, turn: structuredClone(this.doc.turn),
      ui: structuredClone(this.doc.ui),
      stage: structuredClone(this.doc.stage),
      scene: structuredClone(this.doc.scene),
      images: this.images,
      image: this.doc.layers[0].image,
      visible: this.doc.layers[0].visible,
      motions: structuredClone(this.doc.motions),
      ground: this.doc.ground,
      active: this.active,
      attackId: this.attackId,
      cut: this.cut
    }
  }
  remember(only?: 'guideOpacity') {
    const step = this.snapshot()
    if (only === 'guideOpacity') step.guideOpacity = this.guideOpacity
    this.past.push(step)
    this.images = { ...this.images }
    this.future = []
    const max = Math.min(30, Math.max(2, Math.floor(24000000 / this.doc.width / this.doc.height)))
    if (this.past.length > max) this.past.shift()
    // One batch step can replace 32 pictures. Keep about 500 MB of old ones, but always two steps.
    const seen = new Set(Object.values(this.images))
    let pixels = 0
    for (let i = this.past.length - 1; i >= 0; i--) {
      for (const c of Object.values(this.past[i].images)) {
        if (seen.has(c)) continue
        seen.add(c)
        pixels += c.width * c.height
      }
      if (pixels <= 128000000 || this.past.length - i <= 2) continue
      this.past.splice(0, i + 1)
      break
    }
  }
  edit(c: HTMLCanvasElement, item = this.layer, piece?: { side: PieceSide; image: HTMLCanvasElement }) {
    this.remember()
    const target = this.selectedPiece ?? this.motion?.frames[this.selected] ?? this.view ?? this.doc.layers[0]
    if (piece) {
      const stack = this.ensureStack(this.target)
      item ??= drawingLayer(stack)!
      const next = layer(this.add(piece.image), pieceName)
      insertPiece(stack, item, next, piece.side)
      this.picked[this.cut] = next.id
    }
    if (item) {
      item.image = this.add(c)
      this.refresh(this.target)
    } else target.image = this.add(c)
    if (item === this.drawing && 'spots' in target && target.spots?.length) {
      const ctx = c.getContext('2d')!
      target.spots = target.spots.filter(([x,y]) => ctx.getImageData(x, y, 1, 1).data[3] > 0)
    }
    if (this.dir==='s' && target===this.view) this.doc.layers[0].image = target.image
    this.changed()
  }
  undo(redo = false) {
    const snapshot = (redo ? this.future : this.past).pop()
    if (!snapshot) return
    const destination = redo ? this.past : this.future
    // Opacity is a view setting. Undo it without switching cuts or saving the painting.
    if (snapshot.guideOpacity !== undefined) {
      destination.push({ ...snapshot, guideOpacity: this.guideOpacity })
      this.guideOpacity = snapshot.guideOpacity
      this.notify()
      return
    }
    // Keep the changed cut, not the one on screen, so going back again shows the change.
    destination.push({ ...this.snapshot(), cut: snapshot.cut })
    // Typing is not an undo step, so a request written since then stays.
    const now = this.doc.ui
    this.doc.ui = snapshot.ui && now ? { ...snapshot.ui, text: now.text, reference: now.reference } : snapshot.ui
    this.uiKey = piece.options.find(k => snapshot.ui?.parts[k]?.id === snapshot.cut) ?? this.uiKey
    this.doc.guide = snapshot.guide
    this.doc.removedAttacks = snapshot.removedAttacks
    this.doc.stacks = snapshot.stacks
    this.picked = snapshot.picked
    this.dir = snapshot.dir
    const requests = new Map(this.allAttacks.map(a => [a.id, a.text]))
    this.doc.turn = snapshot.turn
    this.doc.stage = snapshot.stage
    this.doc.scene = snapshot.scene
    this.images = snapshot.images
    this.doc.motions = snapshot.motions
    for (const a of this.allAttacks) {
      if (!requests.has(a.id) || requests.get(a.id) === a.text) continue
      a.text = requests.get(a.id)
      a.name ??= motionName(a)
    }
    this.doc.layers[0].image = snapshot.image
    this.doc.layers[0].visible = snapshot.visible
    this.active = snapshot.active
    this.attackId = snapshot.attackId
    this.doc.ground = snapshot.ground
    this.selected = this.motion?.frames.findIndex((f) => f.id === snapshot.cut) ?? -1
    this.changed()
  }
  pictureRevision = 0
  changed() {
    this.pictureRevision++
    const used = imagesOf(this.doc)
    // A save may still be encoding the old table, so leave that one whole.
    this.images = Object.fromEntries(Object.entries(this.images).filter(([key]) => used.has(key)))
    // Quick strokes keep pushing the timer back, so save at least every two seconds.
    if (!this.pending) this.since = Date.now()
    this.pending = true
    this.status = '저장 중'
    clearTimeout(this.timer)
    const wait = Math.max(0, Math.min(220, this.since + 2000 - Date.now()))
    this.timer = window.setTimeout(() => void this.flush().catch(() => {}), wait)
    this.notify()
  }
  discard() {
    clearTimeout(this.timer)
    this.pending = false
  }
  async flush() {
    clearTimeout(this.timer)
    if (this.busy) await this.busy
    if (!this.pending) return
    this.busy = this.save()
    try {
      await this.busy
    } finally {
      this.busy = undefined
    }
  }
  private async save() {
    try {
      while (this.pending) {
        this.pending = false
        const doc = structuredClone(this.doc),
          c = this.image(doc.ui?.parts.window?.image) ?? this.base,
          images = this.images
        dropPlainStacks(doc)
        if (!doc.name.trim()) throw Error('그림 이름을 적어 주세요.')
        const scale = Math.min(96 / c.width, 96 / c.height)
        const pictures: Record<string, Uint8Array> = {}
        const worker = new Worker(new URL('./savePng.ts', import.meta.url), { type: 'module' })
        try {
          for (const key of imagesOf(doc)) {
            if (this.saved.has(key)) continue
            pictures[key] = key === doc.original && this.bytes ? this.bytes : await savedPng(worker, images[key])
          }
          const thumb = this.thumbnail === c ? undefined :
            await savedPng(worker, canvas(Math.max(1, c.width * scale), Math.max(1, c.height * scale), c))
          // A failed save may already have replaced the thumbnail.
          if (thumb) this.thumbnail = undefined
          this.doc.revision = await window.studio.save(doc, pictures, thumb)
          this.thumbnail = c
        } finally {
          worker.terminate()
        }
        this.saved = imagesOf(doc)
        this.bytes = undefined
      }
      this.status = '저장됨'
      this.error = ''
    } catch (e) {
      this.pending = true
      this.status = '저장 못 함'
      this.error = message(e)
      throw e
    } finally {
      this.notify()
    }
  }
}
