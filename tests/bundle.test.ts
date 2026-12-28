import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { expect, it, onTestFinished } from 'vitest'
import { book, createLibrary, Work } from '../src/main/library'
import type { Painting } from '../src/shared/model'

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
  expect(book(root).works.map((w) => w.name).sort()).toEqual(['열지 못한 그림', '우체통'])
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
