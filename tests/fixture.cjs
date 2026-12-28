// Simulates Codex JSONL events in an isolated CODEX_HOME. No network calls.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  { PNG } = require('pngjs')
const id = crypto.randomUUID()
const out = path.join(process.env.CODEX_HOME, 'generated_images', id)
fs.mkdirSync(out, { recursive: true })
console.log(JSON.stringify({ type: 'thread.started', thread_id: id }))
let text = ''
process.stdin.on('data', (c) => (text += c))
process.stdin.on('end', () => {
  const edit = process.argv.includes('-i')
  if (text.includes('실패')) {
    console.log(JSON.stringify({ type: 'turn.failed', error: { message: '시험용 실패' } }))
    return
  }
  const wait = text.includes('중지') ? 30000 : edit ? 1500 : 500
  setTimeout(() => {
    const files = ['도토리 우체통', '바다빛 우체통', '꿀빛 우체통']
    if (text.includes('두 장')) files.pop()
    if (edit) {
      const [source, mask] = process.argv.flatMap((v, i) => (v === '-i' ? [process.argv[i + 1]] : []))
      const base = PNG.sync.read(fs.readFileSync(source)),
        selection = PNG.sync.read(fs.readFileSync(mask))
      if (base.width !== selection.width || !selection.data.includes(0)) throw Error('mask')
      for (let j = 0; j < base.data.length; j += 4) {
        base.data[j] = 30
        base.data[j + 1] = 190
        base.data[j + 2] = 150
      }
      fs.writeFileSync(path.join(out, '1.png'), PNG.sync.write(base))
      return
    }
    if (text.includes('차례로')) {
      // Reverse filename order and expose an incomplete PNG for one poll.
      files.forEach((v, i) => {
        const bytes = fs.readFileSync(path.join(process.env.FIXTURES, v + '.png'))
        const file = path.join(out, 3 - i + '.png')
        fs.writeFileSync(file, bytes.subarray(0, -12))
        setTimeout(() => fs.appendFileSync(file, bytes.subarray(-12)), i * 1400)
      })
      return
    }
    files.forEach((v, i) => {
      const png = PNG.sync.read(fs.readFileSync(path.join(process.env.FIXTURES, v + '.png')))
      if (i === 0)
        for (let j = 0; j < png.data.length; j += 4) if (!png.data[j + 3]) png.data.fill(255, j, j + 4)
      fs.writeFileSync(path.join(out, i + '.png'), PNG.sync.write(png))
    })
  }, wait)
})
