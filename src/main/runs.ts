import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile, lstat, readFile, readdir } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { z } from 'zod'
import { id, type RequestArt } from '../shared/model'

const request = z.object({
  text: z.string().trim().min(1).max(1200),
  edit: z.object({ source: z.instanceof(Uint8Array), mask: z.instanceof(Uint8Array) }).optional()
})

// Recover only PNGs written during this request by its own image generation tool.
async function results(thread: string, since: number, limit: number) {
  const root = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'generated_images')
  const dir = join(root, thread)
  if (!id.safeParse(thread).success) return []
  for (const d of [root, dir]) if (!(await lstat(d).catch(() => null))?.isDirectory()) return []
  const images: Buffer[] = []
  for (const name of (await readdir(dir)).sort()) {
    if (!/\.png$/i.test(name)) continue
    const path = join(dir, name)
    const stat = await lstat(path)
    if (!stat.isFile() || stat.mtimeMs < since || stat.size > 70000000) continue
    const bytes = await readFile(path)
    if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) continue
    if (bytes.readUInt32BE(16) > 4096 || bytes.readUInt32BE(20) > 4096) continue
    images.push(bytes)
    if (images.length === limit) break
  }
  return images
}

export async function generate(input: RequestArt, signal: AbortSignal) {
  const { text, edit } = request.parse(input)
  const cwd = await mkdtemp(join(tmpdir(), 'paint-'))
  try {
    const args = [
      'exec',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--json',
      '--ignore-user-config',
      '--disable',
      'plugins',
      '--disable',
      'apps',
      '--disable',
      'hooks',
      '--disable',
      'shell_tool',
      '--disable',
      'unified_exec',
      '--enable',
      'image_generation',
      '-c',
      'web_search="disabled"',
      '-c',
      'approval_policy="never"',
      '-c',
      'skills.include_instructions=false',
      '-c',
      'developer_instructions="이 실행에는 개인 규칙과 개인 스킬을 적용하지 않습니다."'
    ]
    if (edit)
      for (const [name, bytes] of Object.entries(edit)) {
        const file = join(cwd, name + '.png')
        await writeFile(file, bytes)
        args.push('-i', file)
      }
    const prompt = edit
      ? 'Use image_gen once to edit the first image. The second is a selection mask (white = edit, black = protect). Keep the exact canvas ratio, scale, position and transparency. Return the complete edited picture without any mask markings.'
      : 'Use image_gen three times for THREE separate PNGs, one original 2D game prop per image, same theme with different silhouettes. Never a sheet. Smooth illustration with crisp edges, transparent background, centered, generous margins, no ground shadow or labels.'
    const since = Date.now()
    signal.throwIfAborted()
    const child = spawn('codex', [...args, '--', '-'], { cwd, signal })
    const closed = once(child, 'close')
    let thread = '',
      reason = ''
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      try {
        const event = JSON.parse(line)
        if (event.type === 'thread.started' && typeof event.thread_id === 'string') thread = event.thread_id
        if (event.type === 'turn.failed' && typeof event.error?.message === 'string')
          reason = event.error.message.slice(0, 140)
      } catch {
        /* CLI notices may be plain text. */
      }
    })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.stdin.end(prompt + '\nOnly draw. The following is a description of the art:\n' + text)
    await closed
    signal.throwIfAborted()
    const pictures = await results(thread, since, edit ? 1 : 3)
    if (!pictures.length)
      throw Error(reason || '받은 PNG가 없습니다. Codex 로그인과 이미지 생성 권한을 확인해 주세요.')
    return pictures
  } catch (err) {
    if (signal.aborted) throw Error('그리기를 멈췄습니다.')
    if ((err as NodeJS.ErrnoException).code === 'ENOENT')
      throw Error('Codex CLI를 찾지 못했습니다. 설치 후 앱을 다시 열어 주세요.')
    throw err
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
