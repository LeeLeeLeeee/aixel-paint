import { camera } from './receiver'
import type { Profile } from '../shared/model'
import { scaledStride } from './walk'
import { piece, dimensions, labels, type Kit, type Piece } from '../shared/ui'
import { tailOverlap } from './ui'
import { stageArt } from './stage'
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
import { isDeepStrictEqual } from 'node:util'
import { PNG } from 'pngjs'
import { z } from 'zod'
import { id, names, motionKey, motionNames, motionName, attackName, painting, padded, footLimit, type Padding, type Painting } from '../shared/model'
import { standingRow, wash } from './landscape'
import { clearDraftHaze } from './pixels'
import { area, type SamplingGrid } from './resize'

const json = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2))
const previous = z.object({ libraryId: id, assetId: id, exportVersion: z.number().int().positive() })
function exportRoot(root: string, target?: Profile) {
  if (!target) return join(root, 'exports')
  if (!/^[a-zA-Z0-9_-]+$/.test(target.gameId)) throw Error('게임 폴더 이름을 확인하세요.')
  let path = root
  for (const part of ['exports-by-game', target.gameId]) {
    path = join(path, part)
    if (!existsSync(path)) mkdirSync(path)
    if (!lstatSync(path).isDirectory()) throw Error('묶음 폴더를 확인하세요.')
  }
  return path
}

export function edition(root: string, libraryId: string, key: string, target?: Profile) {
  const exports = exportRoot(root, target)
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

function scaled(
  doc: Painting,
  src: Buffer,
  w: number,
  h: number,
  border?: { pad: Padding; grid: SamplingGrid }
) {
  const img = PNG.sync.read(src)
  const expected = padded(doc, border?.pad)
  if (img.width !== expected.width || img.height !== expected.height)
    throw Error('저장된 그림의 크기가 다릅니다.')
  const png = new PNG({ width: w, height: h })
  const pixels = area(img.data, img.width, img.height, w, h, border?.grid)
  // A speck beyond the feet changes the height and the shadow measured by the game.
  // The faintest brush (1%) leaves alpha 3, so painted smoke and light stay.
  if (doc.kind === 'character') clearDraftHaze(pixels, w, true, 2)
  png.data.set(pixels)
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
  const { outputWidth: w, outputHeight: h } = doc
  // 그림판의 네 자리는 두 시점이 공유하고, 게임은 화면에서 보는 방향을 쓴다.
  const quarter = doc.game?.camera === 'quarter'
  const diagonals = {s:'se', e:'ne', n:'nw', w:'sw'}
  const views = doc.turn?.filter(t => !t.flip).map(t => ({...t,dir:quarter ? diagonals[t.dir] : t.dir}))
  const kinds = new Map(views?.flatMap(v => v.motions.map(m => [motionKey(m), motionName(m)] as const)))
  for (const view of views ?? []) {
    for (const [key, name] of kinds) {
      if (!view.motions.some(m => motionKey(m) === key && m.frames.length)) throw Error(name+'의 남은 방향을 그려 주세요.')
    }
  }
  const actions = views?.flatMap(v=>v.motions) ?? doc.motions
  const dirs = views?.flatMap(v=>v.motions.map(()=>v.dir))
  if (
    !doc.ground ||
    !actions.length ||
    pictures.length !== actions.reduce((n, m) => n + m.frames.length, views ? views.length-1 : 0) ||
    !doc.layers[0].visible
  )
    throw Error('기준 그림과 동작을 확인해 주세요.')
  function cell([x, y]: number[], scale: number, pad?: Padding) {
    const [right, bottom] = footLimit(doc, pad)
    if (x > right || y > bottom) throw Error('발 위치를 그림 안에 두세요.')
    const width = Math.round(w * scale),
      height = Math.round(h * scale)
    const base = { x: Math.round(x * scale), y: Math.round(y * scale), width, height }
    if (!pad) return { ...base, border: undefined }
    // Keep the sampling grid anchored at the old cell, including fractional scales.
    const dx = doc.width / width,
      dy = doc.height / height
    const left = Math.ceil(pad.left / dx),
      top = Math.ceil(pad.top / dy)
    return {
      x: base.x + left,
      y: base.y + top,
      width: width + left + Math.ceil(pad.right / dx),
      height: height + top + Math.ceil(pad.bottom / dy),
      border: { pad, grid: { dx, dy, x: left, y: top, left: pad.left, top: pad.top } }
    }
  }
  const files: Record<string, Buffer> = {}
  let offset = 0
  function strip(name: string, cells: ReturnType<typeof cell>[], bounds = cells) {
    // Each sheet has its own foot line. Padding must not depend on other motions.
    const center = Math.max(...bounds.map((c) => Math.max(c.x, c.width - c.x)))
    const ground = Math.max(...bounds.map((c) => c.y))
    const height = ground + Math.max(...bounds.map((c) => c.height - c.y))
    const width = center * 2
    if (width * cells.length > 8192 || height > 4096)
      throw Error('동작 그림이 너무 큽니다. 배율이나 발 위치를 확인해 주세요.')
    const sheet = new PNG({ width: width * cells.length, height })
    for (const [i, c] of cells.entries()) {
      const pic = scaled(doc, offset ? pictures[offset - 1] : src, c.width, c.height, c.border)
      PNG.bitblt(pic, sheet, 0, 0, c.width, c.height, i * width + center - c.x, ground - c.y)
      offset++
    }
    files[name + '.png'] = PNG.sync.write(sheet)
    return { frameWidth: width, frameHeight: height, directionGroundY: ground, frameCount: cells.length }
  }
  const motions: Record<string, { motionId: string; cutIds: string[] }> = {
    기준그림: { motionId: doc.original, cutIds: [doc.id] }
  }
  const stands = views?.map(t => cell(t.foot, 1)) ?? [cell(doc.ground, 1)]
  const base = strip('기준그림', [stands[0]], stands)
  const specs: Record<string, object> = { 기준그림: base }
  const directions = views && {
    set: quarter ? 'quarter' : 'top-down', base: views[0].dir, drawn: views.map(v => v.dir),
    flip: Object.fromEntries(doc.turn!.filter(t=>t.flip).map(t=>[t.dir, t.dir==='w'?'e':'w'])),
    groundY: Object.fromEntries(views.map(v=>[v.dir,base.directionGroundY]))
  }
  views?.slice(1).forEach((t,i) => strip('기준그림-'+t.dir, [stands[i+1]], stands))
  for (const [i, action] of actions.entries()) {
    const dir = dirs?.[i] === directions?.base ? undefined : dirs?.[i]
    const name = motionName(action) + (dir ? '-'+dir : '')
    const cells = action.frames.map((f) => cell(f.foot, action.scale / 100, f.pad))
    motions[name] = { motionId: action.id, cutIds: action.frames.map((f) => f.id) }
    const strides = action.kind === 'walk' ? action.frames.map(f => scaledStride(f.stride, action.scale)) : undefined
    specs[name] = {
      ...strip(name, cells),
      ...(dir && {of: motionName(action), dir}),
      loop: action.kind === 'walk',
      durations: action.frames.map((f) => f.ms),
      ...(action.kind === 'jump' && { grounded: [true, false, false, false, true] }),
      ...(strides && { strides }),
      ...(action.kind === 'attack' && {
        frameIntents: action.frames.map((_, i) => ({
          intent: i < action.strike ? '준비' : i === action.strike ? '타격' : '거두기',
          next: '다음'
        }))
      })
    }
  }
  files['asset.json'] = json({ version: 1, kind: 'character', display: 'smooth', directions, motions: specs })
  return { files, kind: 'character', goal: 'move', motions }
}

function landscape(doc: Painting, src: Buffer, pictures: Buffer[]) {
  const { scene, width, height } = doc
  if (!scene || pictures.length !== 4 || scene.planes.some((p) => !p.image))
    throw Error('네 겹을 다 그려 주세요.')
  if (scene.planes.some((p) => p.speed && !p.joined)) throw Error('움직이는 겹의 양 끝을 이어 주세요.')
  const files: Record<string, Buffer> = { 'background.png': PNG.sync.write(scaled(doc, src, width, height)) }
  const layers = scene.planes.map(({ part: id, speed, wash: amount, standingY: line }, index) => {
    const file = 'layer-' + id + '.png'
    const pic = scaled(doc, pictures[index], width, height)
    wash(pic.data, amount)
    const standingY = id === 'land' ? line ?? standingRow(pic.data, width) : undefined
    if (standingY !== undefined && standingY >= height) throw Error('서는 선을 바닥 그림 안에 놓아 주세요.')
    const bytes = PNG.sync.write(pic)
    files[file] = bytes
    return {
      id,
      name: names[id],
      standingY,
      file,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      speed,
      ...(speed ? { repeat: 'x' } : {})
    }
  })
  files['asset.json'] = json({ version: 1, kind: 'background', layers })
  return { files, kind: 'background', motions: {} }
}

function stageFiles(doc: Painting, src: Buffer) {
  const spec = doc.stage!,
    tileSize = doc.game?.tileSize?.width ?? 64
  const raw = PNG.sync.read(src)
  const { width, height, frames, ms, surface } = stageArt(
    spec,
    tileSize,
    new Uint8ClampedArray(raw.data),
    raw.width,
    raw.height
  )
  const kind = spec.kind === 'platform' ? 'prop' : spec.kind === 'item' ? 'item' : 'effect'
  const files: Record<string, Buffer> = { 'asset.json': json({ version: 1, kind }) }
  const frameCount = frames.length,
    durations = frames.map(() => ms),
    display = 'smooth'
  const sheet = new PNG({ width: width * frameCount, height })
  for (const [index, pixels] of frames.entries()) {
    const pic = new PNG({ width, height })
    pic.data.set(pixels)
    PNG.bitblt(pic, sheet, 0, 0, width, height, index * width, 0)
    if (index === 0 && kind !== 'effect') files[kind + '.png'] = PNG.sync.write(pic)
  }
  if (kind === 'prop') {
    files['prop.json'] = json({
      display,
      bakedShadow: true,
      platform: true,
      tileSize,
      footprint: [spec.size, 1],
      anchor: [Math.floor(width / 2), surface + tileSize],
      collision: { x: 0, y: surface, width, height: tileSize }
    })
  }
  if (kind === 'item') {
    files['item.json'] = json({
      size: width,
      display,
      grip: null,
      animation: { sheet: 'item.animation.png', frameCount, durations, loop: true }
    })
    files['item.animation.png'] = PNG.sync.write(sheet)
  }
  if (kind === 'effect') {
    files['effect.json'] = json({
      sheet: {
        file: 'sheet.png',
        display,
        frameWidth: width,
        frameHeight: height,
        frameCount,
        durations,
        loop: false,
        anchor: { x: Math.floor(width / 2), y: surface }
      }
    })
    files['sheet.png'] = PNG.sync.write(sheet)
  }
  return { files, kind, motions: {} }
}

function uiFiles(kit: Kit, pictures: Buffer[]) {
  const files: Record<string, Buffer> = {}
  const file = (key: Piece) => ({ file: key + '.png' })
  const layout = (key: Piece) => {
    const { slice, stretch } = kit.parts[key]!
    return stretch ? { slice, stretch } : { slice }
  }
  const box = (key: Piece) => ({ ...file(key), ...layout(key) })
  for (const [i, key] of piece.options.entries()) {
    const png = pictures[i],
      [w, h] = dimensions[key]
    if (!kit.parts[key] || !png || png.readUInt32BE(16) !== w || png.readUInt32BE(20) !== h)
      throw Error('한 벌의 그림 수와 크기를 확인해 주세요.')
    if (!PNG.sync.read(png).data.some((v, j) => j % 4 === 3 && v > 0))
      throw Error(labels[key] + ' 그림 전체가 투명합니다.')
    files[file(key).file] = png
  }
  const parts = {
    window: box('window'),
    dialog: box('dialog'),
    pointer: file('pointer'),
    bubble: { ...box('bubble'), tail: { ...file('bubble-tail'), overlap: tailOverlap(PNG.sync.read(files['bubble.png']).data) } },
    heart: { full: file('heart-full'), empty: file('heart-empty') },
    bar: { frame: box('bar-frame'), fill: box('bar-fill'), inset: kit.inset },
    button: {
      normal: file('button-normal'),
      hover: file('button-hover'),
      pressed: file('button-pressed'),
      ...layout('button-normal')
    }
  }
  files['asset.json'] = json({ version: 1, kind: 'ui', display: 'smooth', parts })
  return { files, kind: 'ui', motions: {} }
}

// A partial send is still a complete edition. Missing attacks must not delete a skill in the game.
function keepPublished(
  dir: string, files: Record<string, Buffer>,
  motions: Record<string, { motionId: string; cutIds: string[] }>, removed: string[] = [], only?: string
) {
  const manifest = z.object({
    files: z.record(z.string(), z.string()),
    motions: z.record(z.string(), z.object({motionId:id, cutIds:z.array(id)}))
  }).parse(JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8')))
  function verified(file: string) {
    const path = join(dir, file)
    if (lstatSync(path).isFile()) {
      const bytes = readFileSync(path)
      if (createHash('sha256').update(bytes).digest('hex') === manifest.files[file]) return bytes
    }
    throw Error('이전 묶음의 ' + file + ' 파일이 바뀌었습니다.')
  }
  const old = z.object({directions:z.unknown().optional(), motions:z.record(z.string(),z.looseObject({of:z.string().optional(),dir:z.string().optional(),frameIntents:z.array(z.unknown()).optional()}))})
    .parse(JSON.parse(verified('asset.json').toString()))
  const next = JSON.parse(files['asset.json'].toString())
  // Each kept sheet has its own foot line. Moving the standing feet does not change its directions.
  const shape = (d: unknown) => JSON.stringify(d && { ...d, groundY: undefined })
  const sameViews = shape(old.directions) === shape(next.directions)
  if (only && (!sameViews || Object.keys(files).some(file =>
    /^기준그림(-[nsew]+)?\.png$/.test(file) && !files[file].equals(verified(file)))))
    throw Error('기준 그림이 바뀌었습니다. 전체를 보내 주세요.')
  const included = new Set(Object.values(motions).map(m => m.motionId))
  for (const [name, m] of Object.entries(manifest.motions)) {
    if (included.has(m.motionId) || (!only && !old.motions[name]?.frameIntents)) continue
    const spec = old.motions[name]
    const base = spec?.of ?? name
    if (old.motions[base]?.frameIntents && removed.includes(manifest.motions[base]?.motionId)) {
      // The game refuses a new motion while the removed one still has its name.
      if (Object.keys(motions).some(n => n.toLowerCase() === name.toLowerCase()))
        throw Error('뺀 공격의 이름은 바로 다시 쓸 수 없습니다. 새 공격에 다른 이름을 써서 보내고, 게임에서 뺀 공격을 지운 뒤 이름을 바꿔 주세요. · ' + base)
      continue
    }
    // A new flip can remove an old direction from an otherwise complete attack.
    if (spec?.of && included.has(manifest.motions[base]?.motionId)) continue
    if (!sameViews) throw Error('방향 구성이 바뀌었습니다. 이전 공격을 모두 완성하거나 원래 방향으로 돌려 주세요.')
    if (!spec || (!Object.values(motionNames).includes(base) && !attackName.safeParse(base).success) ||
      (spec.of !== undefined && (!/^(s|n|e|w|se|ne|nw|sw)$/.test(spec.dir ?? '') || name !== base+'-'+spec.dir)))
      throw Error('이전 동작 이름을 확인해 주세요.')
    if (Object.keys(motions).some(n => n.toLowerCase() === name.toLowerCase()))
      throw Error('이미 게임에 보낸 동작 이름입니다. 다른 이름을 써 주세요. · ' + name)
    files[name + '.png'] = verified(name + '.png')
    motions[name] = m
    next.motions[name] = old.motions[name]
  }
  files['asset.json'] = json(next)
}

export function publish(
  root: string,
  libraryId: string,
  value: Painting,
  src: Buffer,
  sent = 0,
  pictures: Buffer[] = [],
  only?: string,
  target?: Profile
) {
  const doc = painting.parse(value)
  const { id: key, game } = doc
  const exports = exportRoot(root, target)
  if (target) doc.game = target
  const { files, ...details } = doc.ui ? uiFiles(doc.ui,pictures) : doc.stage
    ? stageFiles(doc, src)
    : doc.kind === 'background'
      ? landscape(doc, src, pictures)
      : doc.kind === 'character'
        ? characterFiles(doc, src, pictures)
        : propFiles(doc, src)
  const prior = edition(root, libraryId, key, target)
  const actions = doc.turn?.[0].motions ?? doc.motions
  if (only && (!prior || !actions.some(m => m.kind === 'attack' && (doc.turn ? motionKey(m) : m.id) === only)))
    throw Error('먼저 캐릭터 전체를 보내 주세요.')
  if (prior && doc.kind === 'character')
    keepPublished(join(exports, key), files, details.motions, doc.removedAttacks, only)
  const version = Math.max(prior?.version ?? 0, sent) + 1
  const manifest = {
    version: 2,
    libraryId,
    assetId: key,
    exportVersion: version,
    exportedAt: new Date().toISOString(),
    ...details,
    name: doc.name,
    rig: { body: null, weaponPart: false, hasPartRig: false },
    ...(doc.kind === 'character' && doc.game?.referenceHeight && { creationHeight: doc.game.referenceHeight }),
    ...(target && { targetProfile: { gameId: target.gameId, version: target.version },
      targetCamera: camera(target), sourceCamera: camera(target) }),
    profile: game ? { gameId: game.gameId, version: game.version } : null,
    files: Object.fromEntries(
      Object.entries(files)
        .filter(([name]) => !name.startsWith('layer-'))
        .map(([name, bytes]) => [name, createHash('sha256').update(bytes).digest('hex')])
    )
  }
  const dir = join(exports, key)
  if (doc.stage?.kind === 'platform' && prior && prior.version >= sent) {
    const oldManifest = JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8'))
    const same = isDeepStrictEqual(oldManifest, {
      ...manifest,
      exportVersion: prior.version,
      exportedAt: oldManifest.exportedAt
    })
    if (
      same &&
      Object.entries(files).every(([name, bytes]) => {
        const path = join(dir, name)
        return existsSync(path) && lstatSync(path).isFile() && bytes.equals(readFileSync(path))
      })
    )
      return { version: prior.version, revision: doc.revision, unchanged: true }
  }
  const suffix = randomUUID().slice(0, 8),
    tmp = join(exports, '.tmp-' + suffix),
    old = join(exports, '.old-' + suffix)
  mkdirSync(tmp)
  try {
    for (const [name, data] of Object.entries(files)) writeFileSync(join(tmp, name), data)
    writeFileSync(join(tmp, 'export.json'), json(manifest))
    if (existsSync(dir)) renameSync(dir, old)
    renameSync(tmp, dir)
  } catch (e) {
    if (existsSync(old)) renameSync(old, dir)
    rmSync(tmp, { recursive: true, force: true })
    throw e
  }
  if (existsSync(old)) rmSync(old, { recursive: true, force: true })
  return { version, revision: doc.revision }
}
