import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { z } from 'zod'
import { id, painting, type Painting } from '../shared/model'
import { area } from './resize'

const json = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2))
const previous = z.object({ libraryId: id, assetId: id, exportVersion: z.number().int().positive() })
export function edition(root: string, libraryId: string, key: string) {
  const exports = join(root, 'exports')
  const dir = join(exports, id.parse(key))
  if (!existsSync(dir)) {
    // Recover an interrupted swap before offering a new edition.
    for (const name of readdirSync(exports).filter((n) => /^\.old-[a-f0-9]{8}$/.test(n))) {
      const path = join(exports, name)
      if (!lstatSync(path).isDirectory()) continue
      const file = join(path, 'export.json')
      if (!existsSync(file)) continue
      const m = previous.parse(JSON.parse(readFileSync(file, 'utf8')))
      if (m.libraryId === libraryId && m.assetId === key) {
        renameSync(path, dir)
        break
      }
    }
  }
  if (!existsSync(dir)) return null
  if (!lstatSync(dir).isDirectory()) throw Error('묶음 폴더를 확인해 주세요.')
  const m = previous.parse(JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8')))
  if (m.libraryId !== libraryId || m.assetId !== key)
    throw Error('기존 묶음의 출처가 달라 보내지 못했습니다.')
  return { version: m.exportVersion }
}

function scaled(doc: Painting, src: Buffer, w: number, h: number) {
  const img = PNG.sync.read(src)
  if (img.width !== doc.width || img.height !== doc.height) throw Error('저장된 그림의 크기가 다릅니다.')
  const png = new PNG({ width: w, height: h })
  png.data.set(area(img.data, img.width, img.height, w, h))
  if (!png.data.some((v, i) => i % 4 === 3 && v > 0)) throw Error('그림 전체가 투명합니다.')
  return png
}

function propFiles(doc: Painting, src: Buffer) {
  const { outputWidth: w, outputHeight: h, game, placement } = doc
  if (!doc.layers[0].visible || !placement) throw Error('그림과 바닥 위치를 확인해 주세요.')
  const { anchor, collision } = placement
  const { x, y, width, height } = collision
  if (anchor[0] > w || anchor[1] > h || x + width > w || y + height > h)
    throw Error('기준점과 충돌 영역은 그림 안에 두세요.')
  const tileSize = game?.tileSize?.width ?? 64
  if (tileSize < 8 || tileSize > 64 || w > 8 * tileSize)
    throw Error('바닥 너비가 8칸을 넘습니다. 출력 크기를 줄여 주세요.')
  const prop = {
    display: 'smooth',
    ...(doc.flat ? { bakedShadow: true } : {}),
    tileSize,
    footprint: [Math.ceil(w / tileSize), 1],
    anchor,
    collision
  }
  const png = scaled(doc, src, w, h)
  const files: Record<string, Buffer> = {
    'asset.json': json({ version: 1, kind: 'prop' }),
    'prop.png': PNG.sync.write(png),
    'prop.json': json(prop)
  }
  return { files, kind: 'prop', motions: {} }
}

function characterFiles(doc: Painting, src: Buffer, pictures: Buffer[]) {
  const { jump, outputWidth: w, outputHeight: h } = doc
  if (!jump || pictures.length !== 5 || !doc.layers[0].visible)
    throw Error('기준 그림과 점프 다섯 컷을 확인해 주세요.')
  const cells = [jump.ground, ...jump.frames.map((f) => f.foot)].map(([x, y], i) => {
    if (x >= w || y >= h) throw Error('발 위치를 그림 안에 두세요.')
    const scale = i ? jump.scale / 100 : 1
    return {
      x: Math.round(x * scale),
      y: Math.round(y * scale),
      width: Math.round(w * scale),
      height: Math.round(h * scale)
    }
  })
  // Align every foot to the same ground line. Keep padding transparent, including behind the tail.
  const center = Math.max(...cells.map((c) => Math.max(c.x, c.width - c.x)))
  const ground = Math.max(...cells.map((c) => c.y))
  const height = ground + Math.max(...cells.map((c) => c.height - c.y))
  const width = center * 2
  if (width * 5 > 8192 || height > 4096)
    throw Error('점프 그림이 너무 큽니다. 배율이나 발 위치를 확인해 주세요.')
  const idle = new PNG({ width, height }),
    sheet = new PNG({ width: width * 5, height })
  cells.forEach((c, i) => {
    const pic = scaled(doc, i ? pictures[i - 1] : src, c.width, c.height)
    PNG.bitblt(
      pic,
      i ? sheet : idle,
      0,
      0,
      c.width,
      c.height,
      (i ? i - 1 : 0) * width + center - c.x,
      ground - c.y
    )
  })
  const common = { frameWidth: width, frameHeight: height, directionGroundY: ground }
  const files: Record<string, Buffer> = {
    '기준그림.png': PNG.sync.write(idle),
    '점프.png': PNG.sync.write(sheet),
    'asset.json': json({
      version: 1,
      kind: 'character',
      display: 'smooth',
      motions: {
        기준그림: { ...common, frameCount: 1 },
        점프: {
          ...common,
          frameCount: 5,
          loop: false,
          grounded: [true, false, false, false, true],
          durations: jump.frames.map((f) => f.ms)
        }
      }
    })
  }
  return {
    files,
    kind: 'character',
    goal: 'move',
    motions: {
      기준그림: { motionId: doc.original, cutIds: [doc.id] },
      점프: { motionId: jump.id, cutIds: jump.frames.map((f) => f.id) }
    }
  }
}

export function publish(
  root: string,
  libraryId: string,
  value: Painting,
  src: Buffer,
  sent = 0,
  pictures: Buffer[] = []
) {
  const doc = painting.parse(value),
    { id: key, game } = doc
  const { files, ...details } = doc.character ? characterFiles(doc, src, pictures) : propFiles(doc, src)
  const version = Math.max(edition(root, libraryId, key)?.version ?? 0, sent) + 1
  const manifest = {
    version: 2,
    libraryId,
    assetId: key,
    exportVersion: version,
    exportedAt: new Date().toISOString(),
    ...details,
    name: doc.name,
    rig: { body: null, weaponPart: false, hasPartRig: false },
    profile: game ? { gameId: game.gameId, version: game.version } : null,
    files: Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [name, createHash('sha256').update(bytes).digest('hex')])
    )
  }
  const exports = join(root, 'exports'),
    dir = join(exports, key)
  const suffix = randomUUID().slice(0, 8),
    tmp = join(exports, '.tmp-' + suffix),
    old = join(exports, '.old-' + suffix)
  mkdirSync(tmp)
  for (const [name, data] of Object.entries(files)) writeFileSync(join(tmp, name), data)
  writeFileSync(join(tmp, 'export.json'), json(manifest))
  if (existsSync(dir)) renameSync(dir, old)
  try {
    renameSync(tmp, dir)
  } catch (e) {
    if (existsSync(old)) renameSync(old, dir)
    throw e
  }
  if (existsSync(old)) rmSync(old, { recursive: true, force: true })
  return { version, revision: doc.revision }
}
