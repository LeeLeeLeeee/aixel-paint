const { _electron } = require('playwright'),
  fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const output = process.argv[2],
  tmp = fs.mkdtempSync(path.join(output, 'paint-')),
  lib = path.join(tmp, 'book')
for (const d of ['book', 'user', 'book/paintings', 'book/exports', 'book/profiles'])
  fs.mkdirSync(path.join(tmp, d))
fs.writeFileSync(
  path.join(lib, 'library.json'),
  JSON.stringify({
    schemaVersion: 1,
    name: '그림 보관함',
    libraryId: crypto.randomUUID(),
    createdAt: new Date().toISOString()
  })
)
console.log(tmp)
async function main() {
  const app = await _electron.launch({
    args: ['.', '--force-color-profile=srgb'],
    env: { ...process.env, PAINT_LIBRARY: lib, PAINT_USER_DATA: path.join(tmp, 'user') }
  })
  try {
    const p = await app.firstWindow()
    p.on('pageerror', (e) => console.error(e))
    p.setDefaultTimeout(5000)
    const shot = async (name) => p.screenshot({ path: path.join(output, name + '.png'), scale: 'css' })
    const open = async (file) => {
      await p.locator('input[type=file]').setInputFiles(path.join(output, file + '.png'))
      await p.getByText('저장됨', { exact: true }).waitFor()
      await p.waitForTimeout(150)
    }
    await open('우편배달부 보리')
    await shot('01-draw')
    const assert = require('node:assert/strict')
    const dir = path.join(lib, 'paintings', fs.readdirSync(path.join(lib, 'paintings'))[0])
    const doc = require(path.join(dir, 'work.json')).drawing
    assert.deepEqual(
      fs.readFileSync(path.join(dir, doc.original + '.png')),
      fs.readFileSync(path.join(output, '우편배달부 보리.png'))
    )
    assert.equal(
      await p
        .locator('aside')
        .first()
        .evaluate((e) => e.scrollHeight - e.clientHeight),
      0
    )
    const win = app.waitForEvent('window')
    await p.evaluate(() => window.studio.newWindow())
    const other = await win
    await other.getByText('우편배달부 보리').click()
    await other.getByText(/다른 창에서 이 그림/).waitFor()
    await other.evaluate(() => window.studio.close())
    await p.bringToFront()
    const perf = []
    async function stroke() {
      const stage = p.locator('.stage canvas').first()
      const r = await stage.boundingBox(),
        x = r.x + r.width / 2,
        y = r.y + r.height / 2
      const pixel = () =>
        stage.evaluate((c) =>
          Array.from(c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data)
        )
      const prev = await pixel()
      await p.mouse.move(x - 125, y)
      await p.mouse.down()
      await stage.evaluate((c) => {
        const times = []
        c.done = () => {
          const dt = times
            .slice(1)
            .map((v, i) => v - times[i])
            .sort((a, b) => a - b)
          c.done = null
          return {
            width: c.width,
            height: c.height,
            frames: dt.length,
            mean: (times.at(-1) - times[0]) / dt.length,
            p95: dt[Math.floor(dt.length * 0.95)],
            max: dt.at(-1)
          }
        }
        const tick = (t) => {
          if (c.done) {
            times.push(t)
            requestAnimationFrame(tick)
          }
        }
        requestAnimationFrame(tick)
      })
      for (let i = 1; i <= 120; i++) {
        await p.mouse.move(x - 125 + (250 * i) / 120, y + Math.sin((i * Math.PI) / 30) * 32)
        await p.waitForTimeout(10)
      }
      perf.push(await stage.evaluate((c) => c.done()))
      await p.mouse.up()
      await p.getByText('저장됨', { exact: true }).waitFor()
      const brush = await pixel()
      assert.notDeepEqual(brush, prev)
      await p.getByTitle('지우개').click()
      await p.mouse.click(x, y)
      assert.equal((await pixel())[3], 0)
      await p.getByTitle('되돌리기').click()
      assert.deepEqual(await pixel(), brush)
      await p.getByTitle('다시 실행').click()
      assert.equal((await pixel())[3], 0)
      await p.getByTitle('내 그림').click()
      return pixel
    }
    const pixel = await stroke()
    await p.getByText('우편배달부 보리').click()
    await p.getByText('저장됨', { exact: true }).waitFor()
    assert.equal((await pixel())[3], 0)
    const work = path.join(dir, 'work.json')
    const saved = fs.readFileSync(work, 'utf8')
    fs.appendFileSync(work, '\n')
    await p.getByLabel('그림 이름').fill('보리의 가방')
    await p.getByText('저장 못 함', { exact: true }).waitFor()
    assert.equal(fs.readFileSync(work, 'utf8'), saved + '\n')
    await shot('01-save-error')
    assert.equal(await p.locator('aside').first().evaluate((e) => e.scrollHeight - e.clientHeight), 0)
    fs.writeFileSync(work, saved)
    await p.getByText('다시 저장').click()
    await p.getByText('저장됨', { exact: true }).waitFor()
    assert.equal(JSON.parse(fs.readFileSync(work, 'utf8')).drawing.name, '보리의 가방')
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.png')).length, 3)
    await p.getByTitle('내 그림').click()
    await open('숲길')
    await stroke()
    console.log(perf)
    fs.writeFileSync(path.join(output, 'perf.json'), JSON.stringify(perf, null, 2))
    await open('도토리 우체통')
    await p.getByText('기준점과 충돌 설정').click()
    await p.getByText('2 : 1', { exact: true }).click()
    for (const [selector, dx, dy] of [
      ['.anchor', 1, 0],
      ['.lt', 2, 3]
    ]) {
      const r = await p.locator(selector).boundingBox(),
        x = r.x + r.width / 2,
        y = r.y + r.height / 2
      await p.mouse.move(x, y)
      await p.mouse.down()
      await p.mouse.move(x + dx, y + dy, { steps: 2 })
      await p.mouse.up()
    }
    await p.getByText('저장됨', { exact: true }).waitFor()
    await shot('04-check')
    await p.getByText('확정하고 보내기').click()
    await p.getByText('1판 보냄').waitFor()
    await shot('04-sent')
    const folder = path.join(lib, 'exports', fs.readdirSync(path.join(lib, 'exports'))[0])
    const prop = require(path.join(folder, 'prop.json'))
    console.log(prop)
    assert.equal(prop.anchor[0], 96 + Math.round((await p.evaluate(() => devicePixelRatio)) / 2))
  } finally {
    await app.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
