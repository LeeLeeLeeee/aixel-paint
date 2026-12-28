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
const assert = require('node:assert/strict')
const exe = path.join(tmp, 'codex')
fs.writeFileSync(
  exe,
  '#!/bin/sh\nexec "' + process.execPath + '" "' + path.resolve('tests/fixture.cjs') + '" "$@"\n',
  { mode: 0o755 }
)
async function main() {
  const app = await _electron.launch({
    args: ['.', '--force-color-profile=srgb'],
    env: {
      ...process.env,
      PATH: tmp + ':' + process.env.PATH,
      PAINT_LIBRARY: lib,
      PAINT_USER_DATA: path.join(tmp, 'user'),
      CODEX_HOME: tmp,
      FIXTURES: output
    }
  })
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(5000)
    p.on('pageerror', console.error)
    const shot = async (name) => p.screenshot({ path: path.join(output, name + '.png'), scale: 'css' })
    const click = (text) => p.getByText(text, { exact: true }).click()
    async function run(text) {
      await p.getByLabel('그릴 소품').fill(text)
      await p.locator('.prompt button').click()
    }
    await p.getByLabel('그릴 소품').fill('소품 글')
    await click('캐릭터')
    await p.getByLabel('그릴 캐릭터').fill('캐릭터 글')
    await click('소품')
    assert.equal(await p.getByLabel('그릴 소품').inputValue(), '소품 글')
    await p.getByRole('button', { name: '새 소품 접기' }).click()
    await click('캐릭터')
    assert.equal(await p.getByLabel('그릴 캐릭터').inputValue(), '캐릭터 글')
    for (const kind of ['배경', '게임 UI 한 벌', '빈 그림']) {
      await click(kind)
      await p.getByTitle('내 그림').click()
      await p.getByLabel('그릴 소품').waitFor()
      assert.equal(await p.locator('.cards button').count(), 0)
    }
    await p.getByLabel('게임에 보낼 높이').fill('300')
    await app.evaluate(({ dialog }, lib) => {
      dialog.showOpenDialog = async () => ({ filePaths: [lib] })
    }, lib)
    await click('보관함 열기')
    await p.locator('.captions').getByText('그림 384px').waitFor()
    assert.equal(await p.getByLabel('게임에 보낼 높이').inputValue(), '384')
    await p.getByLabel('게임에 보낼 높이').fill('300')
    await run('차례로')
    await p.getByText(/시안 1 \/ 3장/).waitFor()
    assert.equal(await p.locator('.drafts canvas').count(), 1)
    await shot('00-first')
    await p.getByText(/시안 2 \/ 3장/).waitFor()
    await p.locator('.drafts button').nth(1).click()
    await p.locator('.decision').waitFor()
    assert.equal(await p.locator('.drafts canvas').count(), 3)
    assert.equal(await p.locator('.drafts [aria-pressed=true] strong').innerText(), 'B')
    await run('중지')
    await click('멈추기')
    await p.getByText('그리기를 멈췄습니다.').waitFor()
    await run('실패')
    await p.getByText('시험용 실패').waitFor()
    await shot('00-failure')
    await run('두 장')
    await p.getByText(/2장만/).waitFor()
    await shot('00-partial')
    await run('도토리 우체통. 빨간 지붕을 그려 줘.')
    await p.getByText(/그리는 중 ·/).waitFor()
    await shot('00-working')
    await p.locator('.decision').waitFor()
    await p.locator('.drafts canvas').nth(2).waitFor()
    await shot('00-start')
    await click('기준 그림으로 고르기 →')
    assert.equal(await p.getByLabel('그림 이름').inputValue(), '도토리 우체통')
    const stage = p.locator('.stage canvas').first()
    const r = await stage.boundingBox(),
      x = r.x + r.width / 2,
      y = r.y + r.height / 2
    const alpha = () => stage.evaluate((c) => c.getContext('2d').getImageData(2, 2, 1, 1).data[3])
    assert.equal(await alpha(), 255)
    await click('배경 지우기')
    await p.mouse.click(r.x + 2, r.y + 2)
    assert.equal(await alpha(), 0)
    await p.getByTitle('되돌리기').click()
    assert.equal(await alpha(), 255)
    await p.getByTitle('다시 하기').click()
    assert.equal(await alpha(), 0)
    await shot('01-bg')
    await click('보내기 설정')
    await p.getByRole('checkbox', { name: /기준점/ }).check()
    await click('확정하고 보내기')
    await p.getByText(/1판 보냄/).waitFor()
    const sent = fs.readdirSync(path.join(lib, 'exports'))[0]
    const png = fs.readFileSync(path.join(lib, 'exports', sent, 'prop.png'))
    assert.equal(png.readUInt32BE(20), 300)
    fs.cpSync(path.join(lib, 'exports'), path.join(tmp, 'first'), { recursive: true })
    await click('그리기')
    const at = async (dx, dy) =>
      stage.evaluate(
        (c, [dx, dy]) =>
          Array.from(c.getContext('2d').getImageData(c.width / 2 + dx, c.height / 2 + dy, 1, 1).data),
        [dx, dy]
      )
    const prior = await at(0, -141)
    const lidY = y - 141 * r.height / (await stage.evaluate(c => c.height))
    const outside = await at(0, 50)
    await p.getByTitle('부분 수정').click()
    assert.equal(await p.getByText('AI로 다시 그리기').isDisabled(), true)
    await p.locator('textarea').fill('도토리 뚜껑 가운데를 민트색으로 칠해 줘')
    await p.mouse.move(x - 72, lidY)
    await p.mouse.down()
    await p.mouse.move(x + 72, lidY, { steps: 15 })
    await p.mouse.up()
    await shot('02-mask')
    await click('AI로 다시 그리기')
    await click('멈추기')
    await click('범위로 돌아가기')
    await click('다시 부탁하기')
    await p.getByText(/그리는 중 ·/).waitFor()
    await p.mouse.click(x, lidY)
    const hand = await at(0, -141)
    assert.notDeepEqual(prior, hand)
    await p.getByText(/픽셀이 겹칩니다/).waitFor()
    const apply = p.getByText('적용하기', { exact: true })
    assert.equal(await apply.isDisabled(), true)
    await shot('02-overlap')
    await click('AI 그림')
    await click('내 그림')
    assert.equal(await p.getByRole('button', { name: '내 그림', exact: true, pressed: true }).count(), 1)
    await shot('02-redraw')
    await apply.click()
    assert.deepEqual(await at(0, -141), hand)
    assert.deepEqual(await at(-45, -141), [30, 190, 150, 255])
    assert.deepEqual(await at(0, 50), outside)
    await p.getByTitle('되돌리기').click()
    assert.deepEqual(await at(0, -141), hand)
    assert.notDeepEqual(await at(-45, -141), [30, 190, 150, 255])
    await p.getByTitle('다시 하기').click()
    await click('보내기 설정')
    await p.getByText('고친 뒤 아직 안 보냄').waitFor()
    await click('고쳐 보내기')
    await p.getByText(/2판 보냄/).waitFor()
    await shot('04-resent')
    await p.getByTitle('내 그림').click()
    await p.getByRole('button', { name: '새 소품 만들기' }).click()
    assert.equal(await p.getByLabel('그릴 소품').inputValue(), '')
    await p.getByLabel('그릴 소품').fill('남겨 둔 소품 글')
    await p.locator('.cards button').first().click()
    await p.getByTitle('내 그림').click()
    assert.equal(await p.getByLabel('그릴 소품').inputValue(), '남겨 둔 소품 글')
    // An answer to the first request must stay with its picture, even on a blank one.
    await click('빈 그림')
    await p.getByTitle('부분 수정').click()
    await p.locator('textarea').fill('민트색 점')
    await p.mouse.move(x - 40, y)
    await p.mouse.down()
    await p.mouse.move(x + 40, y, { steps: 5 })
    await p.mouse.up()
    const answers = () => fs.readdirSync(path.join(lib, 'answers')).length
    const before = answers()
    await click('AI로 다시 그리기')
    await apply.waitFor()
    assert.equal(answers(), before)
    assert.equal(fs.readdirSync(path.join(lib, 'paintings')).length, 2)
  } finally {
    await app.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
