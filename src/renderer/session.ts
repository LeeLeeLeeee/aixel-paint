import type { Painting, Profile, Edition, Jump } from '../shared/model'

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
export async function decode(bytes: Uint8Array) {
  const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  if (img.width > 4096 || img.height > 4096) throw Error('가로와 세로가 4096px 이하인 PNG를 골라 주세요.')
  const c = canvas(img.width, img.height, img)
  img.close()
  return c
}
export const message = (e: unknown) => String(e).split('Error: ').pop()!
type Snapshot = {
  base: HTMLCanvasElement
  image: string
  jump?: Jump
  frames: HTMLCanvasElement[]
  cut: string
}
export class Session {
  sent: Edition | null = null
  past: Snapshot[] = []
  future: Snapshot[] = []
  status = '저장됨'
  error = ''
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
    readonly original: HTMLCanvasElement,
    public base: HTMLCanvasElement,
    private bytes?: Uint8Array
  ) {}
  frames: HTMLCanvasElement[] = []
  selected = -1
  get cut() {
    return this.doc.jump?.frames[this.selected]?.id ?? this.doc.id
  }
  get picture() {
    return this.frames[this.selected] ?? this.base
  }
  select(index: number) {
    if (this.selected === index) return
    this.selected = index

    this.notify()
  }
  setJump(jump: Jump, frames: HTMLCanvasElement[]) {
    this.remember()
    this.doc.jump = jump
    this.frames = frames
    this.select(2)
    this.changed()
  }
  private saved = new Set<string>()
  static async open(id: string) {
    const { doc, pictures, sent } = await window.studio.open(id)
    try {
      const session = new Session(
        doc,
        await decode(pictures[doc.original]),
        await decode(pictures[doc.layers[0].image])
      )
      session.frames = await Promise.all((doc.jump?.frames ?? []).map((f) => decode(pictures[f.image])))
      session.saved = new Set(Object.keys(pictures))
      session.sent = sent
      return session
    } catch (e) {
      await window.studio.leave()
      throw e
    }
  }
  static create(name: string, c: HTMLCanvasElement, game?: Profile, bytes?: Uint8Array) {
    const { width, height } = c,
      original = crypto.randomUUID()
    const outputHeight = Math.min(Math.max(1, Math.round(height / 3)), game?.screenHeight ?? 1080)
    return new Session(
      {
        id: crypto.randomUUID(),
        name: name.slice(0, 80),
        width,
        height,
        game,
        original,
        outputWidth: Math.max(1, Math.round((width * outputHeight) / height)),
        outputHeight,
        // Export the colors shown on screen: a PNG may carry a color profile that the exporter ignores.
        layers: [
          { name: '그림', visible: true, locked: false, image: bytes ? crypto.randomUUID() : original }
        ],
        revision: 0
      },
      c,
      c,
      bytes
    )
  }
  private snapshot(): Snapshot {
    return {
      base: this.base,
      image: this.doc.layers[0].image,
      jump: structuredClone(this.doc.jump),
      frames: this.frames.slice(),
      cut: this.cut
    }
  }
  remember() {
    this.past.push(this.snapshot())
    this.future = []
    const max = Math.min(30, Math.max(2, Math.floor(24000000 / this.doc.width / this.doc.height)))
    if (this.past.length > max) this.past.shift()
  }
  edit(c: HTMLCanvasElement) {
    this.remember()
    const frame = this.doc.jump?.frames[this.selected]
    if (frame) {
      this.frames = this.frames.with(this.selected, c)
      frame.image = crypto.randomUUID()
    } else {
      this.base = c
      this.doc.layers[0].image = crypto.randomUUID()
    }
    this.changed()
  }
  undo(redo = false) {
    const snapshot = (redo ? this.future : this.past).pop()
    if (!snapshot) return
    // Keep the changed cut, not the one on screen, so going back again shows the change.
    ;(redo ? this.past : this.future).push({ ...this.snapshot(), cut: snapshot.cut })
    this.doc.jump = snapshot.jump
    this.doc.layers[0].image = snapshot.image
    this.frames = snapshot.frames
    this.base = snapshot.base
    this.selected = snapshot.jump?.frames.findIndex((f) => f.id === snapshot.cut) ?? -1
    this.changed()
  }
  changed() {
    // Quick strokes keep pushing the timer back, so save at least every two seconds.
    if (!this.pending) this.since = Date.now()
    this.pending = true
    this.status = '저장 중'
    clearTimeout(this.timer)
    const wait = Math.max(0, Math.min(360, this.since + 2000 - Date.now()))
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
          c = this.base,
          frames = this.frames.slice()
        if (!doc.name.trim()) throw Error('그림 이름을 적어 주세요.')
        const scale = Math.min(96 / c.width, 96 / c.height)
        const pictures: Record<string, Uint8Array> = {}
        if (!doc.revision) pictures[doc.original] = this.bytes ?? (await png(this.original))
        const key = doc.layers[0].image
        if (key !== doc.original && !this.saved.has(key)) pictures[key] = await png(c)
        for (const [i, f] of (doc.jump?.frames ?? []).entries()) {
          if (!this.saved.has(f.image)) pictures[f.image] = await png(frames[i])
        }
        const thumb = await png(canvas(Math.max(1, c.width * scale), Math.max(1, c.height * scale), c))
        this.doc.revision = await window.studio.save(doc, pictures, thumb)
        this.saved = new Set([key, ...(doc.jump?.frames ?? []).map((f) => f.image)])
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
