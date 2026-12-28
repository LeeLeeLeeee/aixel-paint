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

export function publish(root: string, libraryId: string, value: Painting, src: Buffer, sent = 0) {
  const doc = painting.parse(value),
    { outputWidth: w, outputHeight: h, game, id: key, placement } = doc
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
  const img = PNG.sync.read(src)
  if (img.width !== doc.width || img.height !== doc.height) throw Error('저장된 그림의 크기가 다릅니다.')
  const png = new PNG({ width: w, height: h })
  png.data.set(area(img.data, img.width, img.height, w, h))
  if (!png.data.some((v, i) => i % 4 === 3 && v > 0)) throw Error('그림 전체가 투명합니다.')
  const files: Record<string, Buffer> = {
    'asset.json': json({ version: 1, kind: 'prop' }),
    'prop.png': PNG.sync.write(png),
    'prop.json': json(prop)
  }
  const version = Math.max(edition(root, libraryId, key)?.version ?? 0, sent) + 1
  const manifest = {
    version: 2,
    libraryId,
    assetId: key,
    exportVersion: version,
    exportedAt: new Date().toISOString(),
    kind: 'prop',
    name: doc.name,
    rig: { body: null, weaponPart: false, hasPartRig: false },
    motions: {},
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
