import { defaultRig, newGuide } from '../src/core/walkPose'
import { dimensions, piece } from '../src/shared/ui'
import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { expect, it, onTestFinished } from 'vitest'
import { readWork, archive, list, recall, book, createLibrary, Work } from '../src/main/library'
import { initialPropHeight } from '../src/core/resize'
import { cutSize, initialStageSize, picturePixels, platformThickness, stageArt } from '../src/core/stage'
import { filledStrip, joinStrip, standingRow } from '../src/core/landscape'
import { heightWarnings } from '../src/core/standing'
import { dropPlainStacks, firstSentence, part, type Painting } from '../src/shared/model'

function fixture(alpha = 255) {
  const root = mkdtempSync(join(tmpdir(), 'paint-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  createLibrary(root)
  const original = randomUUID()
  const doc: Painting = {
    id: randomUUID(),
    name: '우체통',
    width: 6,
    height: 9,
    outputWidth: 2,
    outputHeight: 3,
    original,
    layers: [{ image: original, locked: false, visible: true, name: '그림' }],
    kind: 'prop',
    motions: [],
    revision: 0,
    placement: {
      anchor: [1, 3],
      collision: { x: 0, y: 2, width: 2, height: 1 },
      anchorSet: true,
      boxSet: true
    }
  }
  const png = new PNG({ width: 6, height: 9 })
  png.data.fill(alpha)
  const bytes = PNG.sync.write(png)
  const work = new Work(root, doc.id, true)
  doc.revision = work.save(doc, { [original]: bytes }, bytes)
  return { work, root, doc, bytes, dir: join(root, 'exports', doc.id) }
}
it('exports an installable v2, keeps hashes and tracks sent edits separately', () => {
  const { doc, root, work, dir, bytes } = fixture()
  expect(() => new Work(root, doc.id)).toThrow('다른 창')
  expect(work.send(1)).toEqual({ version: 1, revision: 1 })
  const m = JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8'))
  expect(m).toMatchObject({ version: 2, assetId: doc.id, exportVersion: 1, profile: null })
  expect(Object.keys(m.files).sort()).toEqual(['asset.json', 'prop.json', 'prop.png'])
  for (const [file, hash] of Object.entries(m.files))
    expect(
      createHash('sha256')
        .update(readFileSync(join(dir, file)))
        .digest('hex')
    ).toBe(hash)
  expect(PNG.sync.read(readFileSync(join(dir, 'prop.png')))).toMatchObject({ width: 2, height: 3 })
  expect(JSON.parse(readFileSync(join(dir, 'prop.json'), 'utf8'))).toMatchObject({
    display: 'smooth',
    anchor: [1, 3]
  })
  expect(JSON.parse(readFileSync(join(dir, 'prop.json'), 'utf8'))).not.toHaveProperty('bakedShadow')
  work.close()
  const again = new Work(root, doc.id)
  expect(again.open().sent).toEqual({ version: 1, revision: 1 })
  doc.flat = true
  doc.name = '소나무'
  doc.revision = again.save(doc, {}, bytes)
  expect(() => again.send(1)).toThrow()
  expect(again.send(2)).toEqual({ version: 2, revision: 2 })
  expect(JSON.parse(readFileSync(join(dir, 'prop.json'), 'utf8')).bakedShadow).toBe(true)
  writeFileSync(join(again.dir, 'work.json'), '{}')
  expect(() => again.save(doc, {}, bytes)).toThrow('밖에서')
  expect(() => again.send(2)).toThrow('바뀌었습니다')
  again.close()
})
it('rejects blank artwork and out-of-range collisions', () => {
  const { work, doc, bytes } = fixture(0)
  expect(() => work.send(1)).toThrow('투명')
  doc.placement!.collision.x = 1
  const rev = work.save(doc, {}, bytes)
  expect(() => work.send(rev)).toThrow('그림 안')
  work.close()
})
it('saves over a half-written PNG and keeps counting editions after exports are deleted', () => {
  const { work, doc, bytes, dir } = fixture()
  const key = randomUUID()
  writeFileSync(join(work.dir, key + '.png'), bytes.subarray(0, 30))
  doc.layers[0].image = key
  const revision = work.save(doc, { [key]: bytes }, bytes)
  expect(work.send(revision).version).toBe(1)
  rmSync(dir, { recursive: true })
  expect(work.send(revision).version).toBe(2)
  work.close()
})
it('lists the other pictures when one is damaged', () => {
  const { work, root } = fixture()
  const broken = join(root, 'paintings', randomUUID())
  mkdirSync(broken)
  writeFileSync(join(broken, 'work.json'), '{')
  expect(
    book(root)
      .works.map((w) => w.name)
      .sort()
  ).toEqual(['열지 못한 그림', '우체통'])
  work.close()
})

it('marks new libraries and leaves a pre-existing library file untouched on save', () => {
  const { work, root, doc, bytes } = fixture()
  const file = join(root, 'library.json')
  const { app, ...old } = JSON.parse(readFileSync(file, 'utf8'))
  expect(app).toBe('aixel-paint')
  work.close()
  const content = JSON.stringify(old, null, 2)
  writeFileSync(file, content)
  expect(book(root).works).toHaveLength(1)
  const reopened = new Work(root, doc.id)
  reopened.open()
  reopened.save(doc, {}, bytes)
  reopened.close()
  expect(readFileSync(file, 'utf8')).toEqual(content)
})
it('opens a versionless work and checks the version before reading a newer drawing', () => {
  const { doc, work, root, bytes } = fixture()
  const file = join(work.dir, 'work.json')
  work.close()
  writeFileSync(file, JSON.stringify(doc))
  const old = new Work(root, doc.id)
  expect(old.open().doc).toEqual(doc)
  old.save(doc, {}, bytes)
  old.close()
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ schemaVersion: 5, drawing: { id: doc.id } })
  writeFileSync(file, JSON.stringify({ schemaVersion: 17, drawing: doc }))
  const future = new Work(root, doc.id)
  expect(() => future.open()).toThrow('형식')
  future.close()
})
it('archives a response before applying it and filters edit results by cut', () => {
  const { work, bytes } = fixture()
  const cut = randomUUID()
  archive(work.dir, { text: '꼬리', edit: { cut, mask: bytes, source: bytes } }, [bytes])
  work.close()
  expect(list(work.dir, 'edit', randomUUID())).toEqual([])
  const damaged = join(work.dir, 'answers', randomUUID())
  mkdirSync(damaged)
  writeFileSync(join(damaged, 'answer.json'), '{')
  const entries = list(work.dir, 'edit', cut)
  expect(entries).toHaveLength(1)
  expect(recall(work.dir, entries[0].id)).toEqual({ pictures: [bytes], edit: { mask: bytes, source: bytes } })
})
it('recalls native crop origins for a multi-cut correction', () => {
  const { work, bytes } = fixture()
  const cut = randomUUID()
  const crops = [{ i: 1, x: 220, y: 36 }, { i: 2, x: 409, y: 0 }]
  archive(work.dir, { text: '꽃잎', edit: { cut, crops, mask: bytes, source: bytes } }, [bytes])
  work.close()
  const [item] = list(work.dir, 'edit', cut)
  expect(recall(work.dir, item.id).edit?.crops).toEqual(crops)
})
it('removes isolated haze after scaling each character cut and keeps the artwork and edges', () => {
  const { work, doc, dir } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 4]
  doc.outputHeight = 9
  doc.outputWidth = 6
  doc.placement = undefined
  doc.game = { schemaVersion: 1, version: 2, gameId: 'sea', view: 'side', tileSize: null, referenceHeight: 48 }
  const png = new PNG({ width: 6, height: 9 })
  const alpha = (row: number) => 4 * (6 * row + 2) + 3
  png.data[alpha(3)] = 255
  png.data[alpha(4)] = 1
  png.data[alpha(8)] = 1
  const bytes = PNG.sync.write(png)
  const image = randomUUID()
  doc.layers[0].image = image
  const frames = Array.from({ length: 5 }, () => ({
    id: randomUUID(), image: randomUUID(), foot: [1, 4] as [number, number], ms: 100
  }))
  doc.motions.push({ kind: 'jump', id: randomUUID(), scale: 100, airMs: 500, frames })
  const pictures = Object.fromEntries(frames.map((f) => [f.image, bytes]))
  doc.revision = work.save(doc, { ...pictures, [image]: bytes }, bytes)
  work.send(doc.revision)
  expect(JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8')).creationHeight).toBe(48)
  for (const file of ['기준그림.png', '점프.png']) {
    const { width, data } = PNG.sync.read(readFileSync(join(dir, file)))
    expect(data[4 * (4 * width + 6) + 3]).toBe(1)
    expect(data.subarray(8 * width * 4).some(Boolean)).toBe(false)
  }
  expect(work.open().pictures[image]).toEqual(bytes)
  work.close()
})
it('keeps the faintest brush stroke when a character is sent', () => {
  const { work, doc, dir } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 4]
  doc.outputHeight = 9
  doc.outputWidth = 6
  doc.placement = undefined
  const png = new PNG({ width: 6, height: 9 })
  const alpha = (row: number) => 4 * (6 * row + 2) + 3
  png.data[alpha(0)] = 255
  png.data[alpha(4)] = 3
  png.data[alpha(8)] = 2
  const bytes = PNG.sync.write(png)
  const image = randomUUID()
  doc.layers[0].image = image
  const frames = Array.from({ length: 5 }, () => ({
    id: randomUUID(), image: randomUUID(), foot: [1, 4] as [number, number], ms: 100
  }))
  doc.motions.push({ kind: 'jump', id: randomUUID(), scale: 100, airMs: 500, frames })
  doc.revision = work.save(doc, { ...Object.fromEntries(frames.map((f) => [f.image, bytes])), [image]: bytes }, bytes)
  work.send(doc.revision)
  const { data } = PNG.sync.read(readFileSync(join(dir, '기준그림.png')))
  const alphas = [...data].filter((v, i) => i % 4 === 3 && v > 0)
  expect(alphas).toEqual([255, 3])
  work.close()
})
it('sends five grounded jump cuts and keeps their ids on the next edition', () => {
  const { work, doc, bytes, dir } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const frames = [110, 190, 180, 200, 100].map((ms) => ({
    id: randomUUID(),
    image: randomUUID(),
    foot: [1, 2] as [number, number],
    ms
  }))
  doc.motions.push({ kind: 'jump', id: randomUUID(), scale: 100, airMs: 780, frames })
  doc.revision = work.save(doc, Object.fromEntries(frames.map((f) => [f.image, bytes])), bytes)
  work.send(doc.revision)
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
  expect(read('asset')).toMatchObject({
    kind: 'character',
    display: 'smooth',
    motions: {
      점프: {
        frameWidth: 2,
        frameHeight: 3,
        frameCount: 5,
        grounded: [true, false, false, false, true],
        durations: [110, 190, 180, 200, 100]
      }
    }
  })
  const first = read('export')
  frames[2].image = randomUUID()
  frames[4].ms = 250
  doc.revision = work.save(doc, { [frames[2].image]: bytes }, bytes)
  expect(work.send(doc.revision).version).toEqual(2)
  expect(read('export').motions).toEqual(first.motions)
  expect(read('asset').motions.점프.durations[4]).toBe(250)
  work.close()
})

it('adds a loop with scaled strides, then a jump without replacing the walk', () => {
  const { work, doc, bytes, dir, root } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const cut = () => ({ id: randomUUID(), image: randomUUID(), foot: [1, 2] as [number, number], ms: 125 })
  const frames = Array.from({ length: 8 }, (_, i) => ({ ...cut(), stride: 10 * (i + 1) }))
  doc.motions.push({ kind: 'walk', id: randomUUID(), scale: 110, frames })
  doc.revision = work.save(doc, Object.fromEntries(frames.map((f) => [f.image, bytes])), bytes)
  work.send(doc.revision)
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
  expect(read('asset').motions.걷기).toMatchObject({
    loop: true,
    frameCount: 8,
    durations: Array(8).fill(125),
    strides: [11, 22, 33, 44, 55, 66, 77, 88]
  })
  const first = read('export')
  doc.motions.push({
    kind: 'jump',
    id: randomUUID(),
    scale: 100,
    airMs: 780,
    frames: Array.from({ length: 5 }, cut)
  })
  doc.revision = work.save(doc, Object.fromEntries(doc.motions[1].frames.map((f) => [f.image, bytes])), bytes)
  work.send(doc.revision)
  const png = (name: string) => readFileSync(join(dir, name + '.png'))
  const base = png('기준그림'),
    jump = png('점프'),
    walk = png('걷기')
  doc.motions[0].scale = 140
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(png('기준그림').equals(base)).toBe(true)
  expect(png('점프').equals(jump)).toBe(true)
  expect(png('걷기').equals(walk)).toBe(false)
  const larger = png('걷기')
  doc.motions[1].frames[1].foot = [0, 0]
  doc.motions[1].scale = 140
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(png('점프').equals(jump)).toBe(false)
  expect(png('걷기').equals(larger)).toBe(true)
  expect(png('기준그림').equals(base)).toBe(true)
  work.close()
  expect(read('export').motions.걷기).toEqual(first.motions.걷기)
  expect(read('asset').motions.점프.frameCount).toEqual(5)
  const reopened = new Work(root, doc.id)
  expect(reopened.open().doc).toEqual(doc)
  reopened.close()
})

it('opens the single jump from version 2 with the same base, motion and cut identities', () => {
  const { doc } = fixture()
  const frames = Array.from({ length: 5 }, () => ({
    id: randomUUID(),
    image: randomUUID(),
    foot: [1, 2],
    ms: 100
  }))
  const jump = { id: randomUUID(), scale: 110, ground: [1, 2], airMs: 780, frames }
  const old = { ...doc, kind: undefined, motions: undefined, character: true, jump }
  const got = readWork({ schemaVersion: 2, drawing: old })
  expect(got).toMatchObject({
    kind: 'character',
    ground: jump.ground,
    id: doc.id,
    motions: [{ kind: 'jump', id: jump.id, frames }]
  })
  expect(readWork({ schemaVersion: 3, drawing: got })).toEqual(got)
  expect(readWork({ schemaVersion: 4, drawing: got })).toEqual(got)
})

it('finds the first ground row with at least 85% coverage below scattered details', () => {
  const pixels = new Uint8Array(100 * 3 * 4)
  pixels.fill(255, 0, 4)
  pixels.fill(255, 400, 400 + 84 * 4)
  pixels.fill(180, 800)
  expect(standingRow(pixels, 100)).toBeUndefined()
  pixels.fill(181, 800, 800 + 85 * 4)
  expect(standingRow(pixels, 100)).toBe(2)
})

it('keeps one screen of landscape and lists layer hashes only inside asset.json', () => {
  const { work, dir, doc, root, bytes } = fixture()
  doc.kind = 'background'
  doc.scene = {
    text: '숲',
    planes: part.options.map((part, i) => ({
      part,
      speed: i / 3,
      image: randomUUID(),
      wash: 0,
      joined: i > 0
    }))
  }
  doc.revision = work.save(doc, Object.fromEntries(doc.scene.planes.map((p) => [p.image!, bytes])), bytes)
  work.send(doc.revision)
  const read = (file: string) => readFileSync(join(dir, file))
  expect(Object.keys(JSON.parse(read('export.json').toString()).files).sort()).toEqual([
    'asset.json',
    'background.png'
  ])
  expect(PNG.sync.read(read('background.png'))).toMatchObject({ width: 6, height: 9 })
  const layers = JSON.parse(read('asset.json').toString()).layers
  expect(layers.map((p: { id: string }) => p.id)).toEqual(part.options)
  expect(layers[0]).not.toHaveProperty('repeat')
  expect(layers.map((p: { standingY?: number }) => p.standingY)).toEqual([undefined, undefined, undefined, 0])
  for (const layer of layers) {
    if (layer.speed) expect(layer.repeat).toBe('x')
    expect(layer.sha256).toBe(createHash('sha256').update(read(layer.file)).digest('hex'))
  }
  work.close()
  const again = new Work(root, doc.id)
  expect(again.open().doc.scene).toEqual(doc.scene)
  doc.scene.planes[2].joined = false
  const next = again.save(doc, {}, bytes)
  expect(() => again.send(next)).toThrow('양 끝')
  doc.revision = next
  doc.scene.planes[2].joined = true
  doc.scene.planes[2].wash = 30
  doc.scene.planes[3].standingY = 5
  const format = () => JSON.parse(readFileSync(join(again.dir, 'work.json'), 'utf8')).schemaVersion
  expect(format()).toBe(5)
  const retry = again.save(doc, {}, bytes)
  // An older Paint would drop the line without a word, so it must not open this drawing.
  expect(format()).toBe(16)
  expect(again.open().doc.scene!.planes[3].standingY).toBe(5)
  expect(again.send(retry).version).toBe(2)
  const updated = JSON.parse(read('asset.json').toString()).layers
  expect(updated[3].standingY).toBe(5)
  for (const [i, layer] of layers.entries()) {
    expect(updated[i].sha256 !== layer.sha256).toBe(layer.id === 'trees')
  }
  again.close()
})

it('restores the shifted reference for a layer without mixing it with character edits', () => {
  const { work, bytes } = fixture()
  archive(
    work.dir,
    { text: '잇기', edit: { source: bytes, mask: bytes, part: 'trees', cut: randomUUID() } },
    [bytes]
  )
  const [joined] = list(work.dir, 'background')
  expect(joined).toMatchObject({ part: 'trees', joined: true })
  expect(recall(work.dir, joined.id).edit?.source).toEqual(bytes)
  work.close()
})

it('uses only the centre strip, meeting the source on matching paint', () => {
  const w = 100,
    base = new Uint8ClampedArray(w * 4 * 5),
    patch = new Uint8ClampedArray(base.length).fill(255)
  for (let y = 0; y < 5; y++) {
    for (const x of [39 + y, 54 + y]) patch.fill(0, 4 * (y * w + x), 4 * (y * w + x + 1))
  }
  joinStrip(base, patch, w)
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < w; x++) expect(base[4 * (y * w + x)]).toBe(x > 39 + y && x < 54 + y ? 255 : 0)
})
it('notices a join answer that fills the clear air behind a layer', () => {
  const w = 100,
    trees = new Uint8ClampedArray(w * 4 * 5),
    answer = trees.slice().fill(255)
  for (let i = 3; i < 4 * w; i += 4) trees[i] = 255
  expect(filledStrip(trees, answer, w)).toBe(true)
  // Clear pixels outside the strip do not reach the picture.
  answer.fill(0, 0, 4 * 30)
  expect(filledStrip(trees, answer, w)).toBe(true)
  answer[4 * (3 * w + 50) + 3] = 5
  expect(filledStrip(trees, answer, w)).toBe(false)
  expect(filledStrip(trees.slice().fill(255), trees.slice().fill(255), w)).toBe(false)
})

it('keeps the id and last export of a platform omitted from a later batch', () => {
  const { root, work, doc, bytes } = fixture()
  doc.kind = 'stage'
  doc.stage = { kind: 'platform', size: 8, lengths: [3, 5, 8] }
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  const variants = (): { size: number; id: string; version: number }[] =>
    JSON.parse(readFileSync(join(work.dir, 'platforms.json'), 'utf8'))
  const first = variants()
  expect(JSON.parse(readFileSync(join(root, 'exports', first[0].id, 'prop.json'), 'utf8')).platform).toBe(true)
  expect(first.map((v) => v.size)).toEqual([3, 5, 8])
  expect(new Set(first.map((v) => v.id)).size).toBe(3)
  const file = join(root, 'exports', first[1].id, 'export.json')
  const before = readFileSync(file)
  work.close()
  const again = new Work(root, doc.id)
  expect(again.open().doc.stage).toEqual(doc.stage)
  doc.stage = { kind: 'platform', size: 5, lengths: [3, 8] }
  doc.revision = again.save(doc, {}, bytes)
  expect(again.send(doc.revision)).toMatchObject({ changed: [] })
  expect(variants().map((v) => v.version)).toEqual([1, 1, 1])
  doc.stage.lengths = [3, 4, 5, 8]
  doc.revision = again.save(doc, {}, bytes)
  expect(again.send(doc.revision)).toMatchObject({ changed: [4] })
  expect(readFileSync(file)).toEqual(before)
  expect(
    variants()
      .slice(0, 3)
      .map((v) => v.id)
  ).toEqual(first.map((v) => v.id))
  expect(variants().map((v) => v.version)).toEqual([1, 1, 1, 1])
  doc.name = '풀섬'
  doc.stage.lengths = [3, 8]
  doc.revision = again.save(doc, {}, bytes)
  expect(again.send(doc.revision)).toMatchObject({ changed: [3, 8] })
  expect(variants().map((v) => v.version)).toEqual([2, 1, 2, 1])
  expect(readFileSync(file)).toEqual(before)
  rmSync(join(root, 'exports', first[0].id, 'prop.png'))
  expect(again.send(doc.revision)).toMatchObject({ changed: [3] })
  expect(variants().map((v) => v.version)).toEqual([3, 1, 2, 1])
  again.close()
})

it('keeps existing cut sizes when the displayed number is unchanged', () => {
  for (const kind of ['item', 'spark', 'dust'] as const)
    for (let size = 16; size <= 512; size++)
      expect(cutSize({ kind, size }, picturePixels(kind, size))).toBe(size)
  const dust = { kind: 'dust' as const, size: 224 }
  expect([NaN, 0, 183.5, 900].map(n => cutSize(dust, n))).toEqual([224, 16, 184, 512])
})

it('keeps the requested item length and floating room in all twelve cuts', () => {
  const source = new Uint8ClampedArray(6 * 9 * 4).fill(255)
  for (const length of [12, 87, 157, 399]) {
    const size = cutSize({ kind: 'item', size: 64 }, length)
    const { frames } = stageArt({ kind: 'item', size }, 60, source, 6, 9)
    expect(frames).toHaveLength(12)
    for (const frame of frames) {
      const top = Math.floor(frame.indexOf(255) / (size * 4))
      const bottom = Math.floor(frame.lastIndexOf(255) / (size * 4))
      expect(bottom - top + 1).toBe(length)
      expect(top).toBeGreaterThan(0)
      expect(bottom).toBeLessThan(size - 1)
    }
  }
})

it('starts new props, items and effects at the linked character scale only', () => {
  expect(initialPropHeight(undefined, 1080)).toBe(384)
  expect(initialPropHeight(48, 216)).toBe(80)
  expect(initialStageSize('item')).toBe(112)
  expect(picturePixels('item', initialStageSize('item', 48))).toBe(24)
  expect(initialStageSize('platform', 48)).toBe(5)
  for (const kind of ['spark', 'dust', 'attack'] as const) {
    expect(initialStageSize(kind)).toBe(224)
    expect(initialStageSize(kind, 48)).toBe(80)
    expect(initialStageSize(kind, 400)).toBe(512)
  }
})

it('aligns identical cells at odd effect sizes', () => {
  const source = new Uint8ClampedArray(96 * 64 * 4)
  for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++)
    if (Math.abs(x % 32 - 16) < 6 && Math.abs(y % 32 - 16) < 6) source[(y * 96 + x) * 4 + 3] = 255
  for (const kind of ['spark', 'dust', 'attack'] as const) {
    const { frames } = stageArt({ kind, size: 173 }, 60, source, 96, 64)
    expect(frames).toHaveLength(6)
    expect(frames[0][(86 * 173 + 86) * 4 + 3]).toBe(255)
    for (const frame of frames) {
      expect(frame.length).toBe(173 * 173 * 4)
      expect(frame.every((v, i) => v === frames[0][i])).toBe(true)
    }
  }
})

it('finds one landing line, clears outside mist and keeps enclosed translucency', () => {
  const source = new Uint8ClampedArray(96 * 64 * 4).fill(20)
  for (let y = 8; y < 25; y++) for (let x = 6; x < 26; x++) source[(y * 96 + x) * 4 + 3] = 255
  source[(16 * 96 + 16) * 4 + 3] = 80
  const bake = () => stageArt({ kind: 'dust', size: 32 }, 60, source, 96, 64)
  const { frames, ms, surface } = bake()
  expect(surface).toBe(25)
  expect(ms * frames.length).toBe(300)
  expect(frames[0][(16 * 32 + 16) * 4 + 3]).toBe(80)
  for (const f of frames)
    for (let i = 0; i < 32; i++)
      for (const p of [i, 31 * 32 + i, i * 32, i * 32 + 31]) expect(f[p * 4 + 3]).toBe(0)
  expect(frames[1].filter((_, i) => i % 4 === 3).some(Boolean)).toBe(false)
  source[3] = 200
  expect(bake).toThrow('1번째 컷')
})

it('keeps pale smoke that never reaches the cell edge and ignores a stray fleck below it', () => {
  const w = 96
  const sheet = (alpha: number, mist: number) => {
    const data = new Uint8ClampedArray(w * 64 * 4).fill(200)
    for (let p = 0; p < w * 64; p++) data[p * 4 + 3] = mist
    for (let i = 0; i < 6; i++)
      for (let y = 14; y < 24; y++)
        for (let x = 8; x < 24; x++)
          data[((Math.floor(i / 3) * 32 + y) * w + (i % 3) * 32 + x) * 4 + 3] = alpha
    return data
  }
  const bake = (data: Uint8ClampedArray) => stageArt({ kind: 'dust', size: 32 }, 60, data, w, 64)
  const middle = (f: Uint8ClampedArray) => f[(18 * 32 + 16) * 4 + 3]
  const pale = bake(sheet(60, 0))
  expect(pale.frames.map(middle)).toEqual(Array(6).fill(60))
  expect(pale.surface).toBe(24)
  const misty = bake(sheet(255, 40))
  expect(misty.frames[0][(8 * 32 + 16) * 4 + 3]).toBeLessThan(10)
  expect(middle(misty.frames[0])).toBe(255)
  const fleck = sheet(255, 0)
  for (let x = 14; x < 16; x++) fleck[((32 + 28) * w + 32 + x) * 4 + 3] = 255
  expect(bake(fleck).surface).toBe(24)
})

it('fits the chosen item length inside every floating frame', () => {
  const { frames, ms } = stageArt(
    { kind: 'item', size: 112 },
    60,
    new Uint8ClampedArray(6 * 9 * 4).fill(255),
    6,
    9
  )
  expect(frames.length).toBe(12)
  expect(ms).toBe(80)
  const tops = frames.map((f) => {
    const rows = Array.from({ length: 112 }, (_, y) => y).filter((y) => f[(y * 112 + 56) * 4 + 3] > 0)
    expect(rows).toHaveLength(87)
    return rows[0]
  })
  expect(Math.max(...tops) - Math.min(...tops)).toBe(15)
})

it('keeps combat cut ids when moving the strike, and exports only attack intents', () => {
  const { work, doc, bytes, dir } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const durations = [60, 140, 30, 100, 60, 70]
  const cuts = () =>
    durations.map((ms) => ({ id: randomUUID(), image: randomUUID(), foot: [1, 2] as [number, number], ms }))
  const attack = { kind: 'attack' as const, id: randomUUID(), scale: 100, frames: cuts(), strike: 3 }
  doc.motions.push(
    attack,
    { kind: 'hit', id: randomUUID(), scale: 100, frames: cuts() },
    { kind: 'defeat', id: randomUUID(), scale: 100, frames: cuts() }
  )
  const images = Object.fromEntries(doc.motions.flatMap((m) => m.frames.map((f) => [f.image, bytes])))
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8')).motions
  doc.revision = work.save(doc, images, bytes)
  work.send(doc.revision)
  const first = read('export')
  const sent = read('asset')
  expect(sent.공격).toMatchObject({
    loop: false,
    durations,
    frameIntents: ['준비', '준비', '준비', '타격', '거두기', '거두기'].map((intent) => ({
      intent,
      next: '다음'
    }))
  })
  for (const m of [sent.맞기, sent.쓰러지기]) {
    expect(m).toMatchObject({ loop: false, frameCount: 6 })
    expect(m).not.toHaveProperty('frameIntents')
    expect(m).not.toHaveProperty('strides')
  }
  attack.strike = 2
  attack.frames[2].ms = 40
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(read('export')).toEqual(first)
  expect(read('asset').공격.frameIntents[2].intent).toBe('타격')
  expect(read('asset').공격.durations[2]).toBe(40)
  attack.strike = 6
  expect(() => work.save(doc, {}, bytes)).toThrow()
  work.close()
})

it('publishes named attacks separately, ignoring drafts and keeping prior attacks by id', () => {
  const { work, doc, dir, bytes } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const attack = (name: string, count: number) => ({
    name, kind: 'attack' as const, id: randomUUID(), scale: 100, strike: 1,
    frames: Array.from({length:count}, () => ({
      id: randomUUID(), image: randomUUID(), foot: [1,2] as [number,number], ms: 60
    }))
  })
  const weak = attack('약한 주먹', 4)
  const strong = attack('센 주먹', 8)
  const draft = { ...attack('이어치기', 0), planned: 5 }
  doc.motions.push(weak, strong, draft)
  const images = Object.fromEntries(doc.motions.flatMap(m => m.frames.map(f => [f.image,bytes])))
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8')).motions
  doc.revision = work.save(doc, images, bytes)
  expect(JSON.parse(readFileSync(join(work.dir, 'work.json'), 'utf8')).schemaVersion).toBe(14)
  work.send(doc.revision)
  expect(Object.keys(read('export'))).toEqual(['기준그림','약한 주먹','센 주먹'])
  const original = read('export')['센 주먹']
  weak.frames[0].ms = 130
  strong.name = '올려치기'
  strong.strike = 5
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision, strong.id)
  expect(read('asset')['약한 주먹'].durations[0]).toBe(60)
  expect(read('asset').올려치기.frameIntents[5].intent).toBe('타격')
  expect(read('export').올려치기).toEqual(original)
  doc.motions = [weak]
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(read('asset')['약한 주먹'].durations[0]).toBe(130)
  expect(read('export').올려치기).toEqual(original)
  work.close()
})

it('refuses a kit with an erased picture and keeps the edition sent before', () => {
  const { work, doc, dir, bytes } = fixture()
  doc.kind = 'ui'
  doc.ui = { parts: {}, text: '달빛', inset: [20, 12, 20, 12] }
  const pictures: Record<string, Buffer> = {}
  for (const name of piece.options) {
    const image = randomUUID()
    const [width, height] = dimensions[name]
    const png = new PNG({ width, height })
    png.data.fill(255)
    pictures[image] = PNG.sync.write(png)
    doc.ui.parts[name] = { image, id: randomUUID(), slice: [4, 4, 4, 4] }
  }
  doc.revision = work.save(doc, pictures, bytes)
  work.send(doc.revision)
  const image = randomUUID()
  doc.ui.parts['heart-full']!.image = image
  doc.revision = work.save(doc, { [image]: PNG.sync.write(new PNG({ width: 56, height: 56 })) }, bytes)
  expect(() => work.send(doc.revision)).toThrow('찬 하트')
  work.close()
  expect(JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8')).exportVersion).toBe(1)
})

it('saves and reopens two extended cuts without moving any other cut relative to its feet', () => {
  const { doc, work, root, bytes, dir } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  const frames = Array.from({ length: 6 }, () => ({
    id: randomUUID(),
    image: randomUUID(),
    foot: [1, 2] as [number, number],
    ms: 60
  }))
  doc.motions.push({ kind: 'hit', id: randomUUID(), scale: 100, frames })
  doc.revision = work.save(doc, Object.fromEntries(frames.map((f) => [f.image, bytes])), bytes)
  work.send(doc.revision)
  const read = () => PNG.sync.read(readFileSync(join(dir, '맞기.png')))
  const old = read()
  const pictures: Record<string, Buffer> = {}
  for (const i of [1, 3]) {
    const left = i === 1 ? 3 : 0
    const pic = new PNG({ width: 6 + left, height: 12 })
    pic.data.fill(0)
    PNG.bitblt(PNG.sync.read(bytes), pic, 0, 0, 6, 9, left, 3)
    pic.data.fill(255, 4 * left, 4 * (left + 3))
    const f = doc.motions[0].frames[i]
    f.pad = { left, top: 3, bottom: 0, right: 0 }
    f.image = randomUUID()
    pictures[f.image] = PNG.sync.write(pic)
  }
  doc.revision = work.save(doc, pictures, bytes)
  work.close()
  const reopened = new Work(root, doc.id)
  expect(reopened.open().doc).toEqual(doc)
  reopened.send(doc.revision)
  const after = read()
  expect(JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions.맞기).toMatchObject({
    directionGroundY: 3,
    frameWidth: 4,
    frameHeight: 4
  })
  for (let i = 0; i < 6; i++) {
    const cell = new PNG({ width: 2, height: 3 })
    PNG.bitblt(after, cell, 4 * i + 1, 1, 2, 3, 0, 0)
    expect(cell.data.every((v) => v === 255)).toBe(true)
    expect(after.data[4 * (4 * i + 1) + 3]).toBe(i === 1 || i === 3 ? 85 : 0)
  }
  expect(old.width).toBe(12)
  // Boots cut at the bottom end lower once they are mended, so the foot may enter the added space.
  const f = doc.motions[0].frames[4]
  const tall = new PNG({ width: 6, height: 12 })
  tall.data.fill(255)
  Object.assign(f, { pad: { left: 0, top: 0, right: 0, bottom: 3 }, image: randomUUID(), foot: [1, 3] })
  doc.revision = reopened.save(doc, { [f.image]: PNG.sync.write(tall) }, bytes)
  reopened.send(doc.revision)
  f.foot = [1, 4]
  doc.revision = reopened.save(doc, {}, bytes)
  expect(() => reopened.send(doc.revision)).toThrow('발 위치')
  reopened.close()
})

it('opens a v7 kit and sends twelve smooth UI pictures without the preview scene', () => {
  const { work, doc, dir, bytes } = fixture()
  doc.kind = 'ui'
  doc.ui = { parts: {}, text: '달빛', inset: [20, 12, 20, 12] }
  const pictures: Record<string, Buffer> = {}
  for (const name of piece.options) {
    const image = randomUUID()
    const [width, height] = dimensions[name]
    const png = new PNG({ width, height })
    png.data.fill(255)
    pictures[image] = PNG.sync.write(png)
    doc.ui.parts[name] = { image, id: randomUUID(), slice: [4, 4, 4, 4] }
  }
  doc.revision = work.save(doc, pictures, bytes)
  const saved = JSON.parse(readFileSync(join(work.dir, 'work.json'), 'utf8'))
  expect(saved.schemaVersion).toBe(7)
  expect(readWork(saved).ui).toEqual(doc.ui)
  work.send(doc.revision)
  const asset = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
  expect(asset).toMatchObject({
    kind: 'ui',
    display: 'smooth',
    parts: {
      heart: { full: { file: 'heart-full.png' }, empty: { file: 'heart-empty.png' } },
      bubble: { tail: { file: 'bubble-tail.png' } },
      bar: { inset: doc.ui.inset }
    }
  })
  expect(asset.parts.window.stretch).toBeUndefined()
  doc.ui.parts.window!.stretch = true
  doc.ui.parts['button-normal']!.stretch = true
  doc.ui.parts['bar-fill']!.stretch = true
  doc.revision = work.save(doc, {}, bytes)
  const updated = JSON.parse(readFileSync(join(work.dir, 'work.json'), 'utf8'))
  expect(updated.schemaVersion).toBe(8)
  expect(readWork(updated).ui).toEqual(doc.ui)
  work.send(doc.revision)
  work.close()
  const { parts } = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
  expect(parts.window.stretch).toBe(true)
  expect(parts.button.stretch).toBe(true)
  expect(parts.bar.fill.stretch).toBe(true)
  expect(parts.bar.frame.stretch).toBeUndefined()
  expect(parts.dialog.stretch).toBeUndefined()
  const manifest = JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8'))
  expect(Object.keys(manifest.files).sort()).toEqual(
    ['asset.json', ...piece.options.map((name) => name + '.png')].sort()
  )
})

function turningFixture() {
  const { doc, work, bytes, dir } = fixture()
  doc.kind = 'character'
  doc.placement = undefined
  doc.ground = [1, 2]
  doc.turn = (['s', 'e', 'n', 'w'] as const).map((dir, i) => ({
    dir,
    id: randomUUID(),
    image: i ? randomUUID() : doc.original,
    foot: [1, 2],
    motions: [{
      id: randomUUID(),
      kind: 'walk',
      scale: 100,
      frames: Array.from({ length: 8 }, () => ({
        id: randomUUID(),
        image: randomUUID(),
        foot: [1, 2] as [number, number],
        stride: 10,
        ms: 120
      }))
    }]
  }))
  const images = doc.turn.flatMap(v => [v.image, ...v.motions[0].frames.map(f => f.image)])
  const pictures = Object.fromEntries(images.slice(1).map(id => [id, bytes]))
  return { doc: { ...doc, turn: doc.turn }, work, dir, bytes, pictures }
}

it('sends all four quarter views as diagonals, without flipping', () => {
  const { doc, work, dir, bytes, pictures } = turningFixture()
  doc.game = { schemaVersion: 1, version: 1, gameId: 'q', view: 'top', camera: 'quarter', tileSize: null }
  doc.revision = work.save(doc, pictures, bytes)
  expect(readWork({ schemaVersion: 11, drawing: doc }).turn).toEqual(doc.turn)
  work.send(doc.revision)
  const asset = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8'))
  expect(asset.directions).toMatchObject({ set: 'quarter', base: 'se', drawn: ['se', 'ne', 'nw', 'sw'], flip: {} })
  expect(asset.motions['걷기-nw']).toMatchObject({ of: '걷기', dir: 'nw' })
  doc.turn[3].flip = true
  expect(() => readWork({ schemaVersion: 11, drawing: doc })).toThrow()
})

it('keeps the other three views intact when replacing a walk and mirrors only by choice', () => {
  const { doc, work, bytes, dir, pictures } = turningFixture()
  doc.revision = work.save(doc, pictures, bytes)
  const old = doc.turn.map(({motions,...view})=>({...view,walk:motions[0]}))
  expect(readWork({ schemaVersion: 9, drawing: {...doc,turn:old} }).turn).toEqual(doc.turn)
  const directions = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).directions
  const png = (name: string) => readFileSync(join(dir, name + '.png'))
  work.send(doc.revision)
  expect(directions()).toMatchObject({ base: 's', drawn: ['s', 'e', 'n', 'w'], flip: {} })
  const others = ['기준그림', '기준그림-e', '기준그림-n', '기준그림-w', '걷기', '걷기-e', '걷기-w']
  const before = others.map(png)
  const back = png('걷기-n')
  const cut = doc.turn[2].motions[0].frames[7]
  cut.image = randomUUID()
  const picture = PNG.sync.read(bytes)
  picture.data.fill(120)
  doc.revision = work.save(doc, { [cut.image]: PNG.sync.write(picture) }, bytes)
  work.send(doc.revision)
  expect(png('걷기-n')).not.toEqual(back)
  expect(others.map(png)).toEqual(before)
  const attacks: Record<string, Buffer> = {}
  for (const view of doc.turn) {
    const frames = [70,110,50,140,70,80].map(ms=>{
      const image = randomUUID()
      attacks[image] = bytes
      return {id:randomUUID(),image,foot:view.foot,ms}
    })
    view.motions.push({kind:'attack',id:randomUUID(),frames,scale:100,strike:3})
  }
  doc.revision = work.save(doc,attacks,bytes)
  work.send(doc.revision)
  const sent = JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions
  for (const name of ['공격','공격-e','공격-n','공격-w']) {
    expect(sent[name].durations[3]).toBe(140)
    expect(sent[name].frameIntents[3].intent).toBe('타격')
  }
  expect(sent['공격-w']).toMatchObject({of:'공격',dir:'w'})
  expect(others.map(png)).toEqual(before)
  doc.turn[3].motions.pop()
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  const exported = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions
  // Sending just the walk must not erase a previously sent skill.
  expect(exported()['공격-w']).toEqual(sent['공격-w'])
  expect(others.map(png)).toEqual(before)
  doc.turn[3].flip = true
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(directions()).toMatchObject({ drawn: ['s', 'e', 'n'], flip: { w: 'e' } })
  expect(exported()['공격-n']).toMatchObject({of:'공격',dir:'n'})
  for (const v of doc.turn) v.motions = v.motions.filter(m => m.kind === 'attack')
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(exported()['공격']).toBeDefined()
  expect(exported()['걷기']).toBeUndefined()
  doc.turn[2].motions = []
  doc.revision = work.save(doc, {}, bytes)
  expect(() => work.send(doc.revision)).toThrow('동작 하나를 네 방향 모두 그려 주세요.')
})

it('keeps hidden layer sources while exporting and copying only the composite', () => {
  const { work, root, doc, dir, bytes } = fixture()
  const version = (w: Work) => JSON.parse(readFileSync(join(w.dir, 'work.json'), 'utf8')).schemaVersion
  expect(version(work)).toBe(5)
  const image = randomUUID()
  const ink = { ...doc.layers[0], id: randomUUID(), clip: false, opacity: 100 }
  const star = { ...ink, id: randomUUID(), group: randomUUID(), image, visible: false, locked: true, opacity: 70 }
  doc.stacks = { [doc.id]: [ink, star] }
  expect(() => work.save({ ...doc, stacks: { [randomUUID()]: [ink] } }, {}, bytes)).toThrow()
  expect(() => work.save(doc, { [image]: PNG.sync.write(new PNG({ width: 3, height: 3 })) }, bytes)).toThrow('크기')
  doc.revision = work.save(doc, { [image]: bytes }, bytes)
  expect(version(work)).toBe(12)
  expect(work.open().pictures[image]).toEqual(bytes)
  expect(() => work.flatten(1)).toThrow('바뀌었습니다')
  const copy = new Work(root, work.flatten(doc.revision))
  expect(version(copy)).toBe(5)
  const flat = copy.open()
  expect(flat.doc.stacks).toBeUndefined()
  expect(flat.pictures).toEqual({ [doc.original]: bytes })
  expect(work.open().doc.stacks).toEqual(doc.stacks)
  work.send(doc.revision)
  expect(Object.keys(JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8')).files).sort()).toEqual(['asset.json', 'prop.json', 'prop.png'])
  copy.close()
  work.close()
})

it('keeps the previous layered save if the next composite is written but a layer fails', () => {
  const { work, doc, bytes } = fixture()
  const star = { ...doc.layers[0], id: randomUUID(), image: randomUUID(), opacity: 100, clip: false }
  const bottom = { ...star, id: randomUUID(), image: doc.original }
  doc.stacks = { [doc.id]: [bottom, star] }
  doc.revision = work.save(doc, { [star.image]: bytes }, bytes)
  const previous = work.open()
  const composite = randomUUID()
  doc.layers[0].image = composite
  star.image = randomUUID()
  const small = PNG.sync.write(new PNG({ width: 1, height: 1 }))
  expect(() => work.save(doc, { [composite]: bytes, [star.image]: small })).toThrow('크기')
  expect(readFileSync(join(work.dir, composite + '.png'))).toEqual(bytes)
  expect(work.open()).toEqual(previous)
  work.close()
})

it('saves a layer lock without resubmitting the pictures or thumbnail', () => {
  const { work, doc, bytes } = fixture()
  const locked = { ...doc.layers[0], locked: true, id: randomUUID(), opacity: 100, clip: false }
  doc.stacks = { [doc.id]: [locked] }
  doc.revision = work.save(doc, {})
  expect(readFileSync(join(work.dir, 'thumb.png'))).toEqual(bytes)
  expect(work.open().doc.stacks).toEqual(doc.stacks)
  work.close()
})

it('clears pictures left by a crash on the next save, never on opening', () => {
  const { work, doc, bytes } = fixture()
  const left = [randomUUID() + '.png', randomUUID() + '.png.' + randomUUID()]
  for (const name of left) writeFileSync(join(work.dir, name), bytes)
  work.open()
  expect(left.every((name) => existsSync(join(work.dir, name)))).toBe(true)
  work.save(doc, {}, bytes)
  expect(left.some((name) => existsSync(join(work.dir, name)))).toBe(false)
  expect(work.open().pictures[doc.original]).toEqual(bytes)
  work.close()
})

it('returns to the old format only when no layer setting is left', () => {
  const { work, doc } = fixture()
  work.close()
  const plain = { ...doc.layers[0], id: randomUUID(), opacity: 100, clip: false }
  const kept = (patch: object) => {
    const copy = structuredClone({ ...doc, stacks: { [doc.id]: [{ ...plain, ...patch }] } })
    dropPlainStacks(copy)
    return !!copy.stacks
  }
  expect(kept({})).toBe(false)
  for (const patch of [{ locked: true }, { visible: false }, { opacity: 99 }, { group: randomUUID() }, { image: randomUUID() }])
    expect(kept(patch)).toBe(true)
})

it('saves the guide only in the working file, preserving the thumbnail and every exported PNG', () => {
  const { work, root, doc, bytes, dir } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const frames = Array.from({ length: 8 }, () => ({
    id: randomUUID(), image: randomUUID(), foot: [1, 2] as [number, number], ms: 125, stride: 8
  }))
  doc.motions.push({ kind: 'walk', id: randomUUID(), scale: 100, frames })
  doc.revision = work.save(doc, Object.fromEntries(frames.map(f => [f.image, bytes])), bytes)
  const images = () => {
    work.send(doc.revision)
    return [join(work.dir, 'thumb.png'), join(dir, '기준그림.png'), join(dir, '걷기.png')].map(f => readFileSync(f))
  }
  const before = images()
  doc.guide = newGuide(defaultRig)
  doc.guide.cuts[2].front = { x: 12, y: -15 }
  doc.revision = work.save(doc, {})
  expect(images()).toEqual(before)
  expect(work.open().doc.guide).toEqual(doc.guide)
  const copy = new Work(root, work.flatten(doc.revision))
  expect(copy.open().doc.guide).toBeUndefined()
  expect(JSON.parse(readFileSync(join(copy.dir, 'work.json'), 'utf8')).schemaVersion).toBe(5)
  copy.close()
  work.close()
})

it('uses the first sentence to name new paintings', () => {
  expect(firstSentence(' 복어 권투 선수 복실. Original character.')).toBe('복어 권투 선수 복실')
  expect(firstSentence('키 1.5m 꼬마! 노란 우비')).toBe('키 1.5m 꼬마')
  expect(firstSentence('여우\n빨간 스카프')).toBe('여우')
})

it('checks attack preparation and recovery at export scale without changing the drawing', () => {
  const { doc } = fixture()
  doc.kind = 'character'
  const frames = Array.from({ length: 6 }, (_, i) => ({
    id: randomUUID(), image: String(i), foot: [1, 2] as [number, number], ms: 120
  }))
  doc.motions = [{ id: randomUUID(), kind: 'attack', strike: 3, scale: 100, frames }]
  const measure = (image: string) => image === doc.original ? 307 : image === '0' ? 230 : image === '5' ? 236 : 100
  expect(heightWarnings(doc, measure)).toMatchObject([{ kind: 'attack', base: 307, current: 233 }])
  expect(doc.motions[0].scale).toBe(100)
  doc.motions[0].scale = 130
  expect(heightWarnings(doc, measure)).toEqual([])
  doc.motions = [{ id: randomUUID(), kind: 'jump', airMs: 200, scale: 100, frames: frames.slice(0, 5) }]
  expect(heightWarnings(doc, measure)).toMatchObject([{ kind: 'jump' }])
  expect(heightWarnings(doc, image => image === '0' ? 307 : measure(image))).toEqual([])
})

it('checks only completed, drawn directions and allows exactly ten percent', () => {
  const { doc } = turningFixture()
  doc.turn.forEach((view, i) => { view.motions[0].scale = [90, 110, 89, 111][i] })
  const check = () => heightWarnings(doc, () => 100).map(w => w.dir)
  expect(check()).toEqual(['n', 'w'])
  doc.turn[3].flip = true
  expect(check()).toEqual(['n'])
  doc.turn[1].motions = []
  expect(check()).toEqual([])
})

it.each(['top-down','quarter'] as const)('keeps separate attacks and prior skills in %s', camera => {
  const { doc, work, dir, bytes, pictures } = turningFixture()
  doc.game = { schemaVersion: 1, version: 1, gameId: 'q', view: 'top', camera, tileSize: null }
  const quick = randomUUID(), heavy = randomUUID(), draft = randomUUID()
  for (const [i, v] of doc.turn.entries()) {
    if (camera === 'top-down' && i === 3) v.flip = true
    for (const [group, name, count] of [[quick,'찌르기',3], [heavy,'올려치기',8], [draft,'내리기',5]] as const) {
      const planned = (v.flip || (group === draft && i === 1)) ? count : undefined
      const frames = Array.from({length: planned ? 0 : count}, (_, j) => {
        const image = randomUUID()
        pictures[image] = bytes
        return {id:randomUUID(),image,foot:v.foot,ms:40 + 10*j}
      })
      v.motions.push({kind:'attack',id:randomUUID(),group,name,planned,frames,scale:100,strike:count-2})
    }
  }
  doc.revision = work.save(doc, pictures, bytes)
  expect(JSON.parse(readFileSync(join(work.dir, 'work.json'), 'utf8')).schemaVersion).toBe(15)
  expect(work.open().doc.turn).toEqual(doc.turn)
  work.send(doc.revision)
  const specs = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).motions
  const ids = () => JSON.parse(readFileSync(join(dir, 'export.json'), 'utf8')).motions
  const first = ids()
  const suffixes = camera === 'quarter' ? ['', '-ne', '-nw', '-sw'] : ['', '-e', '-n']
  expect(Object.keys(specs())).toHaveLength(1 + 3*suffixes.length)
  for (const suffix of suffixes) {
    expect(specs()['내리기'+suffix]).toBeUndefined()
    expect(specs()['찌르기'+suffix].frameIntents[1].intent).toBe('타격')
    expect(specs()['올려치기'+suffix].durations).toHaveLength(8)
  }
  const hit = doc.turn[1].motions[2].frames[6]
  hit.ms = 240
  expect(() => work.save(doc, {}, bytes)).toThrow()
  for (const v of doc.turn) {
    const m = v.motions[2]
    if (m.kind !== 'attack') throw Error()
    m.name = '위로 치기'
    if (!v.flip) m.frames[6].ms = 240
  }
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision, heavy)
  for (const suffix of suffixes) {
    expect(ids()['찌르기'+suffix]).toEqual(first['찌르기'+suffix])
    expect(ids()['위로 치기'+suffix]).toEqual(first['올려치기'+suffix])
    expect(specs()['위로 치기'+suffix].durations[6]).toBe(240)
    expect(specs()['올려치기'+suffix]).toBeUndefined()
  }
  for (const v of doc.turn) v.motions.splice(1,1)
  const { foot } = doc.turn[0]
  doc.turn[0].foot = doc.ground = [foot[0], foot[1] - 1]
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(ids()['찌르기']).toEqual(first['찌르기'])
  doc.turn[0].foot = doc.ground = foot
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  doc.removedAttacks = [first['찌르기'].motionId]
  const rename = (name: string) => {
    for (const v of doc.turn!) for (const m of v.motions) if (m.kind === 'attack' && m.group === heavy) m.name = name
    doc.revision = work.save(doc, {}, bytes)
  }
  rename('찌르기')
  expect(() => work.send(doc.revision)).toThrow('뺀 공격의 이름')
  rename('위로 치기')
  doc.revision = work.save(doc, {}, bytes)
  expect(work.open().doc.removedAttacks).toEqual(doc.removedAttacks)
  work.send(doc.revision, heavy)
  for (const suffix of suffixes) {
    expect(ids()['찌르기'+suffix]).toBeUndefined()
    expect(specs()['찌르기'+suffix]).toBeUndefined()
    expect(existsSync(join(dir, '찌르기'+suffix+'.png'))).toBe(false)
    expect(ids()['위로 치기'+suffix]).toEqual(first['올려치기'+suffix])
  }
  work.close()
})

it('still reports unsent edits after sending one attack', () => {
  const { work, doc, dir, bytes } = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const attack = (name: string) => ({
    name, kind: 'attack' as const, id: randomUUID(), scale: 100, strike: 1,
    frames: Array.from({ length: 3 }, () => ({
      id: randomUUID(), image: randomUUID(), foot: [1, 2] as [number, number], ms: 60
    }))
  })
  const weak = attack('약한 주먹'), strong = attack('센 주먹')
  doc.motions.push(weak, strong)
  doc.revision = work.save(doc, Object.fromEntries(doc.motions.flatMap(m => m.frames.map(f => [f.image, bytes]))), bytes)
  const full = work.send(doc.revision)
  weak.frames[0].ms = 130
  doc.revision = work.save(doc, {}, bytes)
  expect(work.send(doc.revision, strong.id)).toEqual({ version: 2, revision: full.revision })
  expect(work.open().sent?.revision).not.toBe(doc.revision)
  expect(work.send(doc.revision).revision).toBe(doc.revision)
  doc.motions = [strong]
  doc.removedAttacks = [weak.id]
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  const file = join(dir, 'export.json')
  expect(JSON.parse(readFileSync(file, 'utf8')).motions['약한 주먹']).toBeUndefined()
  const replacement = attack(weak.name)
  doc.motions.push(replacement)
  doc.revision = work.save(doc, Object.fromEntries(replacement.frames.map(f => [f.image, bytes])), bytes)
  work.send(doc.revision)
  expect(JSON.parse(readFileSync(file, 'utf8')).motions['약한 주먹'].motionId).toBe(replacement.id)
  work.close()
})

it('ignores crouches, strikes and linked first poses when checking heights', () => {
  const { doc } = fixture()
  doc.kind = 'character'
  const heights: Record<string, number> = { [doc.original]: 300, 0: 220, 1: 200, 2: 290 }
  const frames = [0, 1, 2].map(i => ({
    id: randomUUID(), image: String(i), foot: [1, 2] as [number, number], ms: 60
  }))
  const attack = { id: randomUUID(), kind: 'attack' as const, name: '올려치기', strike: 1, scale: 100, frames }
  const check = () => heightWarnings(doc, image => heights[image])
  doc.motions = [attack]
  expect(check()).toEqual([])
  heights[2] = 200
  expect(check()).toMatchObject([{ name: '올려치기', current: 210 }])
  doc.motions = [{ ...attack, start: { motion: randomUUID(), cut: randomUUID() } }]
  expect(check()).toMatchObject([{ current: 200 }])
  doc.motions = [{ ...attack, start: { motion: randomUUID(), cut: randomUUID() }, strike: 2 }]
  expect(check()).toEqual([])
})

it('shows the same platform thickness range before drawing as in the export', () => {
  const bake = (h: number) => stageArt({ kind: 'platform', size: 5 }, 60, new Uint8ClampedArray(24 * h * 4).fill(255), 24, h)
  const { min, max } = platformThickness(60)
  expect([min, max]).toEqual([75, 120])
  expect([bake(2).height, bake(6).height, bake(12).height]).toEqual([min, 90, max])
})

it('publishes another game at its own size without touching the original drawing or bundle', () => {
  const {work, root, doc, bytes, dir} = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  doc.game = {schemaVersion:1, version:1, gameId:'first', view:'side', tileSize:null, referenceHeight:3}
  const frames = Array.from({length:5}, () => ({
    id:randomUUID(), image:randomUUID(), foot:[1,2] as [number,number], ms:100
  }))
  doc.motions.push({kind:'jump', id:randomUUID(), scale:100, airMs:500, frames})
  doc.revision = work.save(doc, Object.fromEntries(frames.map(f => [f.image,bytes])), bytes)
  const raw = (path:string) => readFileSync(path,'utf8')
  const drawing = join(root,'paintings',doc.id,'work.json')
  const before = raw(drawing)
  work.send(doc.revision)
  const first = raw(join(dir,'export.json'))
  expect(JSON.parse(first)).not.toHaveProperty('targetProfile')
  const gameId = 'second'
  const profile = {...doc.game,gameId,referenceHeight:6}
  writeFileSync(join(root,'profiles','second.json'),JSON.stringify(profile))
  writeFileSync(join(root,'profiles','third.json'),JSON.stringify({...profile,gameId:'third',camera:'quarter'}))
  expect(() => work.send(doc.revision,undefined,{gameId:'third'})).toThrow(/시점/)
  expect(() => work.send(doc.revision,undefined,{gameId:'missing'})).toThrow()
  work.send(doc.revision,undefined,{gameId})
  const second = join(root,'exports-by-game',gameId,doc.id)
  expect(JSON.parse(raw(join(second,'export.json')))).toMatchObject({
    assetId:doc.id, profile:{gameId:'first'}, targetProfile:{gameId}, creationHeight:6, exportVersion:2
  })
  expect(JSON.parse(raw(join(second,'asset.json'))).motions.점프).toMatchObject({frameWidth:4,frameHeight:6})
  expect(work.send(doc.revision,undefined,{gameId,height:9}).version).toBe(3)
  expect(work.open().receipts?.[0]).toMatchObject({gameId,height:9,version:3})
  expect(raw(join(dir,'export.json'))).toBe(first)
  expect(work.send(doc.revision).version).toBe(2)
  expect(work.open().receipts?.[0].gameId).toBe('first')
  expect(raw(drawing)).toBe(before)
  work.close()
})

it('keeps the size against a person, survives a damaged receipt, and removes an attack in each game', () => {
  const {work, root, doc, bytes, dir} = fixture()
  doc.kind = 'character'
  doc.ground = [1, 2]
  doc.placement = undefined
  const height = doc.outputHeight
  doc.game = {schemaVersion:1, version:1, gameId:'first', view:'side', tileSize:null, referenceHeight:2}
  writeFileSync(join(root,'profiles','second.json'), JSON.stringify({...doc.game, gameId:'second', referenceHeight:4}))
  const cuts = (n:number) => Array.from({length:n}, () => ({
    id:randomUUID(), image:randomUUID(), foot:[1,2] as [number,number], ms:100
  }))
  const attack = (name:string) => ({kind:'attack' as const, id:randomUUID(), scale:100, strike:1, name, frames:cuts(3)})
  const punch = attack('주먹'), kick = attack('발차기')
  doc.motions.push({kind:'jump', id:randomUUID(), scale:100, airMs:500, frames:cuts(5)}, punch, kick)
  doc.revision = work.save(doc, Object.fromEntries(doc.motions.flatMap(m => m.frames.map(f => [f.image,bytes]))), bytes)
  const second = join(root,'exports-by-game','second',doc.id)
  const names = (folder:string) => Object.keys(JSON.parse(readFileSync(join(folder,'asset.json'),'utf8')).motions)
  work.send(doc.revision)
  work.send(doc.revision, undefined, {gameId:'second'})
  expect(work.open().receipts?.[0].height).toBe(height * 2)

  doc.motions = doc.motions.filter(m => m !== kick)
  doc.removedAttacks = [kick.id]
  doc.revision = work.save(doc, {}, bytes)
  work.send(doc.revision)
  expect(names(dir)).not.toContain('발차기')
  expect(names(second)).toContain('발차기')

  writeFileSync(join(work.dir,'receivers.json'), '{')
  expect(work.open().receipts).toBeUndefined()
  expect(work.send(doc.revision, undefined, {gameId:'second'}).version).toBe(3)
  expect(names(second)).toEqual(names(dir))
  work.close()
})
