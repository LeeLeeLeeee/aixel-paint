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
import { id, painting, profile, type Book, type Painting, type Pictures } from '../shared/model'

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

export function book(root: string): Book {
  const { name } = libraryInfo(root)
  const games = readdirSync(join(root, 'profiles'))
    .filter((f) => f.endsWith('.json'))
    .map((file) => profile.parse(read(join(root, 'profiles', file))))
  const works: Book['works'] = []
  for (const entry of readdirSync(join(root, 'paintings'), { withFileTypes: true })) {
    if (!entry.isDirectory() || !id.safeParse(entry.name).success) continue
    const dir = join(root, 'paintings', entry.name)
    if (!existsSync(join(dir, 'work.json'))) continue
    let name = '열지 못한 그림'
    try {
      name = painting.parse(read(join(dir, 'work.json'))).name
    } catch {
      // One damaged picture must not hide the others. Opening it shows the reason.
    }
    const thumb = join(dir, 'thumb.png')
    works.push({
      id: entry.name,
      name,
      thumbnail: existsSync(thumb) && lstatSync(thumb).isFile() ? readFileSync(thumb) : undefined
    })
  }
  return { name, games, works }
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
    const doc = painting.parse(JSON.parse(this.last))
    if (doc.id !== this.key) throw Error('그림의 번호가 폴더와 다릅니다.')
    const pictures: Pictures = {}
    for (const key of [doc.original, ...doc.layers.map((l) => l.image)]) {
      const file = join(this.dir, key + '.png')
      if (!lstatSync(file).isFile()) throw Error('그림 파일이 없습니다.')
      pictures[key] = readFileSync(file)
      this.known.add(key)
    }
    return { doc, pictures, sent: this.lastSent() }
  }
  private lastSent() {
    try {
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

  send(revision: number) {
    const doc = painting.parse(JSON.parse(this.last))
    if (doc.revision !== revision || readFileSync(join(this.dir, 'work.json'), 'utf8') !== this.last)
      throw Error('저장된 그림이 바뀌었습니다. 다시 열어 주세요.')
    const file = join(this.dir, doc.layers[0].image + '.png')
    if (!lstatSync(file).isFile()) throw Error('그림 파일을 확인해 주세요.')
    const result = publish(this.root, libraryInfo(this.root).libraryId, doc, readFileSync(file), this.sentVersion())
    atomic(join(this.dir, 'sent.json'), JSON.stringify(result))
    return result
  }

  save(value: Painting, pictures: Pictures, thumb: Uint8Array) {
    const doc = painting.parse(value)
    const path = join(this.dir, 'work.json')
    if (doc.id !== this.key || (existsSync(path) ? readFileSync(path, 'utf8') : '') !== this.last)
      throw Error('밖에서 바뀐 그림입니다. 저장하지 않았습니다.')
    const prev: Painting | null = this.last ? JSON.parse(this.last) : null
    if (doc.revision !== (prev?.revision ?? 0) || (prev && doc.original !== prev.original))
      throw Error('원본이나 저장 순서가 달라졌습니다.')
    for (const key of [doc.original, ...doc.layers.map((l) => l.image)]) {
      if (this.known.has(key)) continue
      const data = Buffer.from(pictures[key])
      if (
        data.readUInt32BE(0) !== 0x89504e47 ||
        data.readUInt32BE(16) !== doc.width ||
        data.readUInt32BE(20) !== doc.height
      )
        throw Error('레이어의 그림 크기가 다릅니다.')
      atomic(join(this.dir, key + '.png'), data)
      this.known.add(key)
    }
    doc.revision++
    const next = JSON.stringify(doc)
    atomic(join(this.dir, 'thumb.png'), thumb)
    atomic(path, next)
    this.last = next
    // work.json already points to the new image. Undo snapshots live in the editor.
    const old = prev?.layers[0].image
    if (old && old !== doc.original && old !== doc.layers[0].image && this.known.delete(old)) {
      try {
        unlinkSync(join(this.dir, old + '.png'))
      } catch {
        /* A leftover file does not undo the save. */
      }
    }
    return doc.revision
  }
}
