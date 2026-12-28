import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile, lstat, readFile, readdir } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { z } from 'zod'
import { id, part, type Part, type RequestArt } from '../shared/model'

function jumpPrompt() {
  return 'Use image_gen once. Create one sprite sheet of the EXACT character in the first reference. Exactly FIVE figures on a 1536x1024 transparent sheet in a precise THREE columns by TWO rows grid. Top row three poses, bottom row two poses directly below the first and second, leave bottom right square EMPTY. Center each complete figure in its cell, feet at 86% cell height. Same head size, eye shape, facial markings, outline thickness, outfit, bag and colors in every frame, same side view, same scale. Leave transparent margin all around EACH figure including tail. No shadows, ground, motion marks, dividers, numbers or text. First inspect the reference. Only animate the hanging features it actually has (large tail, scarf, bag or other loose accessories). Ignore all instructions for absent features. Never add them. Use strong follow-through. Make the silhouette of the tail visibly change, bending from its root, retaining markings and volume. In reading order: 1 crouched in anticipation knees compressed, tail arched high; 2 pushing off, upward stretch, hind leg extended, tail bends DOWN in a low long sweep with its tip near feet, scarf and bag lag DOWN; 3 apex legs tucked, paws high, tail fans out horizontally behind, scarf and bag float out; 4 descending, boots reaching forwards, tail bends almost VERTICAL UP with tip above head, scarf and bag lift UP; 5 landing both boots down, body squashed, tail swings low and flattens behind, scarf and bag settle.'
}
function walkPrompt() {
  const layout = 'EIGHT figures, 2048x1024, FOUR columns by TWO rows'
  const half =
    '1 contact, near heel far forward on ground, far toe behind on ground. 2 lower, near boot flat forward, far boot lifts behind. 3 passing, near foot flat under hips, far knee raised, feet close together. 4 rising, near toe behind on floor, far leg swings forward. '
  return (
    'Use image_gen once. Transparent sprite sheet of EXACTLY the reference character WALKING in a natural seamless cycle, facing screen RIGHT in strict side profile every frame. ' +
    layout +
    ', equally spaced square cells. No borders, text, symbols, scenery, shadows or floor. Keep the entire character including tail inside each cell. Same face, head size, costume, line width, colors. Keep hips at 57% of cell width throughout, ground baseline 86% of cell height. Brisk clear long steps, arms swing opposite legs. One boot always planted. Shade the far leg darker so it is clear which leg is leading. Read LEFT TO RIGHT. Top row: ' +
    half +
    'Bottom row: repeat these exact phases but REVERSE leg and arm roles. Far dark boot now reaches ahead first, near bright boot behind. Still face right. Final pose leads into first, do not duplicate the first. Keep posture clear. If present, a large tail, scarf ends and hanging accessories MUST gently follow each step with visible delayed motion: on contacts (1,5) still lifted, on down (2,6) swing down, on passing (3,7) dip lowest, on rising (4,8) curl and lift back up, with the same attachment point. Do not let the tail touch the ground. Never add accessories.'
  )
}
function backgroundPrompt(layer: Part) {
  const art = {
    sky: 'An opaque full-bleed sky ONLY. Luminous gradient, a few soft whimsical cloud banks near the sides, subtle wispy cloud trails. No horizon, land, trees, sun disk or foreground.',
    hills:
      'A TRANSPARENT PNG, isolated distant rolling hills in muted hazy atmospheric colors, soft layered rounded hilltops with tiny distant tree silhouettes. Full-width continuous panorama. Upper 40% is entirely transparent. Fill completely through the bottom. NO sky, clouds or close trees.',
    trees:
      'A TRANSPARENT PNG, isolated midground grove of several graceful tall trees of varied widths with arching branches, clusters of leaves high overhead, low bushes along the bottom. Continuous full width panorama. Lots of transparent negative space between trunks, especially in middle 65% of height. No sky, hills, paths or ground.',
    land: 'A TRANSPARENT PNG, ONLY a horizontal platform ground strip, strict flat orthographic side view, full width straight level uninterrupted grassy top edge at exactly mid-height with very low tufts of grass, occasional tiny daisies. Fill entire lower half with warm rich earth cutaway with stone flecks and thin roots, detail concentrated near grass, no holes. No sky, grass backdrop, trees, bushes, perspective, path or ledges.'
  }
  return (
    'Use image_gen once for ONE wide 16:9 illustration layer for a smooth hand-painted side-scrolling game. Match the light, palette and brushwork of the reference if supplied but DO NOT include its contents. No characters, lettering, buildings or UI. Soft painterly shapes, simple confident edges, light from upper left. Design for seamless horizontal repetition, matching left and right edges. ' +
    art[layer]
  )
}
const request = z.object({
  background: z.object({ part, ref: z.instanceof(Uint8Array).optional() }).optional(),
  motion: z.object({ kind: z.enum(['walk', 'jump']), ref: z.instanceof(Uint8Array) }).optional(),
  character: z.boolean().optional(),
  text: z.string().trim().min(1).max(1200),
  edit: z.object({ cut: id, source: z.instanceof(Uint8Array), mask: z.instanceof(Uint8Array) }).optional()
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
  const { text, edit, character, motion, background } = request.parse(input)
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
    if (edit || motion || background?.ref)
      for (const [name, bytes] of Object.entries(
        edit ? { source: edit.source, mask: edit.mask } : { reference: motion?.ref ?? background?.ref }
      )) {
        if (!bytes) continue
        const file = join(cwd, name + '.png')
        await writeFile(file, bytes)
        args.push('-i', file)
      }
    const prompt = background
      ? backgroundPrompt(background.part)
      : motion?.kind === 'walk'
        ? walkPrompt()
        : motion
          ? jumpPrompt()
          : edit
            ? 'Use image_gen once to edit the first image. The second is a selection mask (white = edit, black = protect). Keep the exact canvas ratio, scale, position and transparency. Return the complete edited picture without any mask markings.'
            : character
              ? 'Use image_gen three times for THREE separate square transparent PNGs. One original cute smooth 2D side scroller character design per image. Three variations with distinct silhouettes, same art direction. Full body in neutral standing pose, facing to screen right, both feet on the same baseline, paws relaxed. Entire figure including tail within central 80%, transparent padding all around, clean edges, no ground shadow, no text. Never a sheet.'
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
    const pictures = await results(thread, since, edit || motion || background ? 1 : 3)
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
