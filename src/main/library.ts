import { PNG } from 'pngjs'
import { piece, dimensions } from '../shared/ui'
import { camera, resizeForGame, viewOf } from '../core/receiver'
import { destination, type Destination } from '../shared/model'
import { edition, publish } from '../core/bundle'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  unlinkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  lstatSync,
  realpathSync
} from 'node:fs'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import {
  padded,
  migrate,
  entry,
  type RequestArt,
  type ArtKind,
  motionFrames,
  motionKey, readyMotions, type Attack,
  drawingTargets, imagesOf,
  id,
  painting, migrateViews,
  profile,
  type Book,
  type Edition,
  type Painting,
  type Pictures
} from '../shared/model'

const info = z.object({ schemaVersion: z.literal(1), libraryId: id, name: z.string(), createdAt: z.string() })
function read(path: string): unknown {
  if (!lstatSync(path).isFile()) throw Error('일반 파일만 열 수 있습니다.')
  return JSON.parse(readFileSync(path, 'utf8'))
}

function atomic(path: string, contents: string | Uint8Array) {
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, contents, { flag: 'wx', flush: true })
    renameSync(temp, path)
  } catch (e) {
    rmSync(temp, { force: true })
    throw e
  }
}

export function createLibrary(root: string) {
  mkdirSync(root, { recursive: true })
  if (readdirSync(root).some((f) => f !== '.DS_Store')) throw Error('비어 있는 새 폴더를 골라 주세요.')
  for (const dir of ['paintings', 'profiles', 'exports']) mkdirSync(join(root, dir))
  atomic(
    join(root, 'library.json'),
    JSON.stringify({
      schemaVersion: 1,
      app: 'aixel-paint',
      libraryId: randomUUID(),
      name: basename(root),
      createdAt: new Date().toISOString()
    })
  )
}

export function libraryInfo(root: string) {
  for (const folder of ['paintings', 'profiles', 'exports']) {
    const path = join(root, folder)
    if (!existsSync(path) || !lstatSync(path).isDirectory()) throw Error('2D 그림 보관함을 골라 주세요.')
  }
  return info.parse(read(join(root, 'library.json')))
}

// Keep the document nested so a versionless app cannot silently strip animation data.
export function readWork(raw: unknown) {
  if (raw && typeof raw === 'object' && 'schemaVersion' in raw) {
    if (
      (raw.schemaVersion !== 2 && raw.schemaVersion !== 3 && raw.schemaVersion !== 4 && raw.schemaVersion !== 5 && raw.schemaVersion !== 6 && raw.schemaVersion !== 7 && raw.schemaVersion !== 8 && raw.schemaVersion !== 9 && raw.schemaVersion !== 10 && raw.schemaVersion !== 11 && raw.schemaVersion !== 12 && raw.schemaVersion !== 13 && raw.schemaVersion !== 14 && raw.schemaVersion !== 15 && raw.schemaVersion !== 16) ||
      !('drawing' in raw)
    )
      throw Error('이 작업 파일의 형식은 지원하지 않습니다.')
    if (raw.schemaVersion === 9) return migrateViews(raw.drawing)
    return raw.schemaVersion === 2 ? migrate(raw.drawing) : painting.parse(raw.drawing)
  }
  return migrate(raw)
}

function folder(parent: string, name: string) {
  const path = join(parent, name)
  if (!existsSync(path)) mkdirSync(path, { recursive: true })
  if (!lstatSync(path).isDirectory()) throw Error('AI 그림 폴더를 확인해 주세요.')
  return path
}
export function archive(root: string, request: RequestArt, pictures: Uint8Array[]) {
  const { edit, text } = request
  const meta = entry.parse({
    id: randomUUID(),
    reference: request.stage?.reference,
    part: request.background?.part ?? edit?.part,
    joined: edit?.part ? true : undefined,
    ui: request.ui?.key,
    dir: request.turn?.dir,
    quarter: request.turn?.quarter,
    kind: request.turn ? 'turn' : request.ui ? 'ui' : request.stage?.kind ??
      (request.background || edit?.part
        ? 'background'
        : edit
          ? 'edit'
          : request.motion
            ? 'sheet'
            : request.character
              ? 'character'
              : 'prop'),
    cells: request.turn?.count ?? request.motion?.count,
    motion: request.turn?.action ?? (request.turn?.walk ? 'walk' : request.motion?.kind),
    repair: edit?.repair,
    crops: edit?.crops,
    cut: edit?.part ? undefined : edit?.cut,
    text,
    count: pictures.length,
    at: Date.now()
  })
  const dir = folder(folder(root, 'answers'), meta.id)
  pictures.forEach((bytes, i) => atomic(join(dir, i + '.png'), bytes))
  if (edit) {
    atomic(join(dir, 'source.png'), edit.source)
    atomic(join(dir, 'mask.png'), edit.mask)
  }
  atomic(join(dir, 'answer.json'), JSON.stringify(meta))
}
export function list(root: string, kind: ArtKind, cut?: string) {
  const dir = folder(root, 'answers')
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((d) => {
      if (!d.isDirectory() || !id.safeParse(d.name).success) return []
      const file = join(dir, d.name, 'answer.json')
      if (!existsSync(file)) return []
      try {
        const meta = entry.parse(read(file))
        return meta.kind === kind && meta.cut === cut ? [meta] : []
      } catch {
        // One damaged answer must not hide the others.
        return []
      }
    })
    .sort((a, b) => b.at - a.at)
}
export function recall(root: string, key: string) {
  const dir = join(folder(root, 'answers'), id.parse(key))
  if (!lstatSync(dir).isDirectory()) throw Error('AI 그림을 찾지 못했습니다.')
  const meta = entry.parse(read(join(dir, 'answer.json')))
  function image(name: string) {
    const path = join(dir, name + '.png')
    if (!lstatSync(path).isFile()) throw Error('AI 그림을 확인해 주세요.')
    return readFileSync(path)
  }
  return {
    pictures: Array.from({ length: meta.count }, (_, i) => image(String(i))),
    edit: meta.kind === 'edit' || meta.joined ? { source: image('source'), mask: image('mask'), crops: meta.crops } : undefined
  }
}

export function reference(root: string, key: string) {
  const dir = join(root, 'paintings', id.parse(key))
  if (!lstatSync(dir).isDirectory()) throw Error('그림 폴더를 확인해 주세요.')
  const doc = readWork(read(join(dir, 'work.json')))
  const file = join(dir, doc.layers[0].image + '.png')
  if (!lstatSync(file).isFile()) throw Error('기준 그림을 확인해 주세요.')
  return readFileSync(file)
}

export function gamesIn(root: string): Book['games'] {
  return readdirSync(join(root, 'profiles'))
    .filter((f) => f.endsWith('.json'))
    .map((file) => profile.parse(read(join(root, 'profiles', file))))
}

export function book(root: string): Book {
  const { name, libraryId } = libraryInfo(root)
  const games = gamesIn(root)
  const works: Book['works'] = []
  for (const entry of readdirSync(join(root, 'paintings'), { withFileTypes: true })) {
    if (!entry.isDirectory() || !id.safeParse(entry.name).success) continue
    const dir = join(root, 'paintings', entry.name)
    if (!existsSync(join(dir, 'work.json'))) continue
    let name = '열지 못한 그림',
      hero,
      kind,
      gameId
    try {
      const doc = readWork(read(join(dir, 'work.json')))
      name = doc.name
      kind = doc.kind
      gameId = doc.game?.gameId
      if (doc.kind === 'character')
        hero = { height: doc.outputHeight, x: doc.ground?.[0], foot: doc.ground?.[1] ?? doc.outputHeight }
    } catch {
      // One damaged picture must not hide the others. Opening it shows the reason.
    }
    const thumb = join(dir, 'thumb.png')
    works.push({
      id: entry.name,
      hero,
      kind,
      gameId,
      name,
      thumbnail: existsSync(thumb) && lstatSync(thumb).isFile() ? readFileSync(thumb) : undefined
    })
  }
  return { libraryId, name, games, works }
}

// An open write transaction on a separate file holds the OS lock even between saves.
export class Work {
  private lock: DatabaseSync
  readonly dir: string
  private known = new Set<string>()
  private last = ''
  constructor(
    private root: string,
    readonly key: string,
    create = false
  ) {
    libraryInfo(root)
    this.dir = join(realpathSync(root), 'paintings', id.parse(key))
    if (create) mkdirSync(this.dir, { recursive: true })
    if (!lstatSync(this.dir).isDirectory()) throw Error('그림 폴더가 없습니다.')
    const path = join(this.dir, '.lease')
    if (existsSync(path) && !lstatSync(path).isFile()) throw Error('잠금 파일을 확인해 주세요.')
    this.lock = new DatabaseSync(path)
    try {
      this.lock.exec('BEGIN IMMEDIATE')
    } catch {
      this.lock.close()
      throw Error('다른 창에서 이 그림을 열고 있습니다. 그 창에서 그림을 닫아 주세요.')
    }
  }

  close() {
    this.lock.close()
  }

  open() {
    const path = join(this.dir, 'work.json')
    if (!lstatSync(path).isFile()) throw Error('그림 정보를 확인해 주세요.')
    this.last = readFileSync(path, 'utf8')
    const doc = readWork(JSON.parse(this.last))
    if (doc.id !== this.key) throw Error('그림의 번호가 폴더와 다릅니다.')
    const pictures: Pictures = {}
    for (const key of imagesOf(doc)) {
      const file = join(this.dir, key + '.png')
      if (!lstatSync(file).isFile()) throw Error('그림 파일이 없습니다.')
      pictures[key] = readFileSync(file)
      this.known.add(key)
    }
    const receipts = this.receipts()
    return { doc, pictures, sent: this.lastSent(doc), ...(receipts.length && { receipts }) }
  }
  private receipts() {
    const path = join(this.dir, 'receivers.json')
    if (!existsSync(path)) return []
    try {
      return z.array(destination.extend({ version:z.number().int(), revision:z.number().int().optional() })).parse(read(path))
    } catch {
      // A damaged record must not prevent opening or sending. The exported bundles keep their own editions.
      return []
    }
  }
  private platforms() {
    const path = join(this.dir, 'platforms.json')
    const schema = z.array(
      z.object({
        size: z.number().int().min(3).max(8),
        id,
        version: z.number().int(),
        revision: z.number().int()
      })
    )
    return existsSync(path) ? schema.parse(read(path)) : []
  }
  private lastSent(doc: Painting): Edition | null {
    try {
      const spec = doc.stage
      if (spec?.kind === 'platform') {
        const variants = this.platforms()
        const libraryId = libraryInfo(this.root).libraryId
        const chosen = (spec.lengths ?? [spec.size]).map((size) => variants.find((v) => v.size === size))
        if (variants.length) {
          const version = chosen[0]?.version
          if (!version) return null
          const current = chosen.every(
            (v) =>
              v && v.revision === doc.revision && edition(this.root, libraryId, v.id)?.version === v.version
          )
          return { version, revision: current ? doc.revision : undefined }
        }
      }
      const sent = edition(this.root, libraryInfo(this.root).libraryId, this.key)
      const path = join(this.dir, 'sent.json')
      if (!sent || !existsSync(path)) return sent
      const record = z.object({ version: z.number(), revision: z.number() }).parse(read(path))
      return sent.version === record.version ? record : sent
    } catch {
      // A damaged export must not prevent opening the original. publish rechecks before writing.
      return null
    }
  }

  // Games refuse a lower edition, so keep counting even after the export folder is deleted.
  private sentVersion() {
    try {
      return z.object({ version: z.number().int() }).parse(read(join(this.dir, 'sent.json'))).version
    } catch {
      return 0
    }
  }

  private savedDrawing(revision: number) {
    const doc = readWork(JSON.parse(this.last))
    if (doc.revision !== revision || readFileSync(join(this.dir, 'work.json'), 'utf8') !== this.last)
      throw Error('저장된 그림이 바뀌었습니다. 다시 열어 주세요.')
    const read = (image: string) => {
      const file = join(this.dir, image + '.png')
      if (!lstatSync(file).isFile()) throw Error('그림 파일을 확인해 주세요.')
      return readFileSync(file)
    }
    return { doc, read }
  }

  flatten(revision: number) {
    const { doc, read } = this.savedDrawing(revision)
    delete doc.guide
    delete doc.stacks
    doc.id = randomUUID()
    doc.revision = 0
    doc.name = doc.name.slice(0, 74) + ' 합친 사본'
    const pictures = Object.fromEntries([...imagesOf(doc)].map(key => [key, read(key)]))
    const thumb = read('thumb')
    const copy = new Work(this.root, doc.id, true)
    try {
      copy.save(doc, pictures, thumb)
      return doc.id
    } finally {
      copy.close()
    }
  }

  send(revision: number, only?: string, choice?: Destination): Edition {
    const { doc, read } = this.savedDrawing(revision)
    const to = destination.parse(choice ?? {gameId: doc.game?.gameId ?? ''})
    const other = to.gameId !== (doc.game?.gameId ?? '')
    const target = other ? gamesIn(this.root).find(g => g.gameId === to.gameId) : undefined
    if (other && (!target || camera(target) !== viewOf(doc))) throw Error('같은 시점의 게임을 골라 주세요.')
    const receipts = this.receipts()
    const prior = receipts.find(r => r.gameId === to.gameId)
    if (target && doc.kind === 'character') {
      resizeForGame(doc, target, to.height)
      to.height = doc.outputHeight
      if (only && prior?.height !== to.height) throw Error('높이가 달라 먼저 캐릭터 전체를 보내 주세요.')
    }
    const remember = (result: Edition) => {
      if (target || receipts.length) atomic(join(this.dir, 'receivers.json'), JSON.stringify([
        {...to, version:result.version, revision:result.revision}, ...receipts.filter(r => r !== prior)
      ]))
      return result
    }
    const spec = doc.stage
    if (spec?.kind === 'platform') {
      const src = read(doc.layers[0].image)
      const variants = this.platforms()
      const libraryId = libraryInfo(this.root).libraryId
      const sizes = new Set(spec.lengths ?? [spec.size])
      if (!sizes.size) throw Error('보낼 길이를 고르세요.')
      for (const size of sizes) {
        if (!variants.some((v) => v.size === size))
          variants.push({
            size,
            id: variants.length ? randomUUID() : doc.id,
            version: variants.length ? 0 : this.sentVersion(),
            revision: -1
          })
      }
      // Reserve stable asset IDs before the first write so retrying cannot duplicate a platform.
      const path = join(this.dir, 'platforms.json')
      atomic(path, JSON.stringify(variants))
      const changed: number[] = []
      const versions = new Map<number, number>()
      for (const v of variants) {
        if (!sizes.has(v.size)) continue
        const name = doc.name.slice(0, 74) + ' ' + v.size + '칸'
        const result = publish(
          this.root,
          libraryId,
          { ...doc, id: v.id, name, stage: { ...spec, size: v.size } },
          src,
          target ? Math.max(v.version, prior?.version ?? 0) : v.version, [], undefined, target
        )
        if (!result.unchanged) changed.push(v.size)
        versions.set(v.size, result.version)
        if (target) continue
        v.version = result.version
        v.revision = result.revision
        atomic(path, JSON.stringify(variants))
      }
      return remember({
        version: versions.get(spec.lengths?.[0] ?? spec.size)!,
        revision,
        changed
      })
    }
    // The exported images are the flattened PNGs. Stacks may refer to omitted cuts.
    delete doc.stacks
    const visible = (m: Attack) => !!m.frames.length && m.frames.every(f =>
      PNG.sync.read(read(f.image)).data.some((v, i) => i % 4 === 3 && v > 2))
    doc.motions = doc.motions.filter(m => (!only || m.id === only) && (m.kind !== 'attack' || visible(m)))
    const omitted = doc.turn && readyMotions(doc.turn, visible).omitted
    const turn = doc.turn?.map(v => ({ ...v, motions: v.motions.filter(m =>
      (!only || motionKey(m) === only) && !omitted?.has(motionKey(m))) }))
    const views = turn?.filter(t => !t.flip)
    if (views && !views[0].motions.length) throw Error('동작 하나를 네 방향 모두 그려 주세요.')
    const before = only ? (target ? prior : this.lastSent(doc))?.revision ?? -1 : revision
    const result: Edition = publish(
      this.root,
      libraryInfo(this.root).libraryId,
      turn ? { ...doc, turn } : doc,
      read(doc.layers[0].image),
      target ? Math.max(prior?.version ?? 0, this.sentVersion()) : this.sentVersion(),
      doc.ui ? piece.options.map(k=>{
        const p=doc.ui?.parts[k]
        if(!p)throw Error('먼저 한 벌을 완성해 주세요.')
        return read(p.image)
      }) : doc.scene
        ? doc.scene.planes.flatMap((p) => (p.image ? [read(p.image)] : []))
        : views ? [...views.slice(1), ...views.flatMap(t=>t.motions.flatMap(m=>m.frames.map(f=>f)))].map(f=>read(f.image))
        : motionFrames(doc).map((f) => read(f.image)),
      only, target
    )
    // One attack does not send the other edits, so the drawing still counts as changed.
    result.revision = before
    if (!target) atomic(join(this.dir, 'sent.json'), JSON.stringify(result))
    return remember(result)
  }

  save(value: Painting, pictures: Pictures, thumb?: Uint8Array) {
    const doc = painting.parse(value)
    const path = join(this.dir, 'work.json')
    if (doc.id !== this.key || (existsSync(path) ? readFileSync(path, 'utf8') : '') !== this.last)
      throw Error('밖에서 바뀐 그림입니다. 저장하지 않았습니다.')
    const prev: Painting | null = this.last ? readWork(JSON.parse(this.last)) : null
    if (doc.revision !== (prev?.revision ?? 0) || (prev && doc.original !== prev.original))
      throw Error('원본이나 저장 순서가 달라졌습니다.')
    const cuts = motionFrames(doc)
    const owners = new Map<string, string>()
    for (const target of drawingTargets(doc)) {
      for (const layer of doc.stacks?.[target.id] ?? []) owners.set(layer.image, target.image)
    }
    for (const key of imagesOf(doc)) {
      if (this.known.has(key)) continue
      const owner = owners.get(key) ?? key
      const part = doc.ui && piece.options.find(k => doc.ui?.parts[k]?.image === owner)
      const { width, height } = part ? {width:dimensions[part][0], height:dimensions[part][1]} : padded(doc, cuts.find(f => f.image === owner)?.pad)
      const data = Buffer.from(pictures[key])
      if (
        data.readUInt32BE(0) !== 0x89504e47 ||
        width > 4096 || height > 4096 ||
        data.readUInt32BE(16) !== width ||
        data.readUInt32BE(20) !== height
      )
        throw Error('레이어의 그림 크기가 다릅니다.')
      atomic(join(this.dir, key + '.png'), data)
      this.known.add(key)
    }
    doc.revision++
    const stretch = doc.ui && Object.values(doc.ui.parts).some(p => p?.stretch)
    const next = JSON.stringify({ schemaVersion: doc.scene?.planes.some(p => p.standingY !== undefined) ? 16 : doc.removedAttacks?.length || doc.turn?.some(v => v.motions.some(m => m.kind === 'attack' && (m.name || m.group))) ? 15 : doc.motions.some(m => m.kind === 'attack' && m.name) ? 14 : doc.guide ? 13 : doc.stacks ? 12 : doc.turn ? (doc.game?.camera === 'quarter' ? 11 : 10) : stretch ? 8 : doc.ui ? 7 : cuts.some(f => f.pad) ? 6 : 5, drawing: doc })
    if (thumb) atomic(join(this.dir, 'thumb.png'), thumb)
    atomic(path, next)
    this.last = next
    // work.json already points to the new image. Undo snapshots live in the editor.
    const retained = imagesOf(doc)
    // The folder also holds pictures and temporary files left by a crash during an earlier save.
    for (const file of readdirSync(this.dir)) {
      const [key, ext, rest] = file.split('.')
      if (ext !== 'png' || !id.safeParse(key).success || (rest === undefined && retained.has(key))) continue
      if (rest === undefined) this.known.delete(key)
      try {
        unlinkSync(join(this.dir, file))
      } catch {
        /* A leftover file does not undo the save. */
      }
    }
    return doc.revision
  }
}
