import { batch } from '../shared/ui'
import { uiPrompt } from './uiPrompt'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile, lstat, readFile, readdir } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { z } from 'zod'
import { facing, crops, motionKind, stageKind, type StageKind, id, part, type Part, type RequestArt } from '../shared/model'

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
    ', equally spaced square cells. No borders, text, symbols, scenery, shadows or floor. Keep the entire character including tail inside each cell. Same face, head size, costume, line width, colors. Keep hips at 57% of cell width throughout, ground baseline 86% of cell height. Brisk clear long steps, arms swing opposite legs. One foot always planted. Preserve bare feet if barefoot. Shade the far leg darker so it is clear which leg is leading. Read LEFT TO RIGHT. Top row: ' +
    half +
    'Bottom row: repeat these exact phases but REVERSE leg and arm roles. Far dark boot now reaches ahead first, near bright boot behind. Still face right. Final pose leads into first, do not duplicate the first. Keep posture clear. If present, a large tail, clusters of berries, scarf ends and hanging accessories MUST gently follow each step with visible delayed motion: on contacts (1,5) still lifted, on down (2,6) swing down, on passing (3,7) dip lowest, on rising (4,8) curl and lift back up, with the same attachment point. Do not let the tail touch the ground. Never add accessories.'
  )
}
function combatPrompt(kind: 'attack' | 'hit' | 'defeat') {
  const poses = {
    attack:
      'A single quick side swing. 1 grasp the weapon at rest, 2 wind up far BACK to screen left and lean back, 3 swing underhand past the hip, 4 IMPACT: lunge right, near arm fully extended horizontally at chest level with weapon reaching farthest to the RIGHT clear of the face, 5 follow through down and bend forwards, 6 return to standing. Keep feet planted. In 2 narrow the eyes with effort, in 4 open the mouth with determination. A tail or scarf swings opposite the weapon with a slight delay. Keep at least 6% clear margin on both sides of each square including weapon tip. If swinging a worn bag, move that SAME bag in the near paw, let the strap move with it. Never duplicate it.',
    hit: 'A single flinch from a bump from the right. 1 eyes squeeze shut, 2 recoil sharply leaning to left, 3 rock back farther eyes closed and paws up, 4 stagger, 5 straighten up, 6 recover. Keep feet on the baseline.',
    defeat:
      'A gentle comic faint. 1 startled, 2 knees buckle, 3 sit down suddenly, 4 tip over onto side, 5 lie on ground eyes closed, 6 settle lying down slightly squashed. Bottom of body stays at ground level. No injuries.'
  }
  return (
    'Use image_gen once. Transparent 1536x1024 sprite sheet, exactly SIX complete poses of the EXACT reference character in a precise THREE column TWO row grid, reading left to right. Always face screen RIGHT. Same costume, features, colors, head size, outlines and scale across all six. Leave transparent margin inside each square around the whole silhouette including accessories. Feet at 86% height, hips centered horizontally within each cell. No symbols, lines, text, scenery, enemies, effects, floor or shadows. ' +
    poses[kind]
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
function stagePrompt(kind: StageKind) {
  const intro =
    'Use image_gen once for a TRANSPARENT PNG sprite for a smooth hand-painted side-scrolling game. Match the light, palette and brushwork of the reference if supplied. No text, shadows, scenery, borders, characters, labels or UI. '
  if (kind === 'platform')
    return (
      intro +
      'One isolated floating grass-topped earth ledge, strict flat side elevation. Very long and low slab, FIVE times as wide as tall. Keep both ends fully visible with transparent padding. Asymmetric earth edges: left lip angular and craggy with overhanging grass, right lip slopes inward with a trailing root. NOT a capsule or rectangle. Perfectly level walkable turf, short sunlit lime and jade grass, tiny flowers at ends. Warm umber ochre earth cutaway with a few roots at ends. A distinctly uneven jagged earthen underside with irregular small lobes and broken edges, an organic clump of soil. NO geometric base, no regularly spaced stones, central strip has subtle varying earth textures only. No sky, floor or detached details.'
    )
  if (kind === 'item')
    return (
      intro +
      'One iconic collectible, centered on a square canvas. Whole object with transparent margin. Very clear contrasting silhouette, lively tilt, warm glints, bold simple shapes and dark rich outline so it reads even at 48px. No surrounding effects.'
    )
  const layout =
    'Exactly SIX sequential frames on one 1536x1024 transparent sprite sheet. Strict THREE columns and TWO rows, even square cells, left to right. Single short burst, all frames distinct. Keep all particles and soft translucent glow inside their own cell with transparent margins. No lines dividing cells. '
  if (kind === 'spark')
    return (
      intro +
      layout +
      'Golden stellar pickup sparkle, ONLY light. Center fixed in each square. 1 tiny bright spark, 2 four-point star, 3 brilliant broad starburst with buttery yellow light and small white stars, 4 opens into ring of sparkles with empty center, 5 smaller dispersed stars, 6 fading pinpoints.'
    )
  return (
    intro +
    layout +
    'Landing dust puff. Small soft pale tan dust clouds kicked out sideways from a single point at bottom center of each square. All anchored at 80% height, no ground line. 1 tiny two puffs, 2 blooming, 3 big low curls left and right, 4 separated little clouds expand sideways, 5 dissipating, 6 tiny fading flecks.'
  )
}
const request = z.object({
  ui: z.object({ key:batch, ref:z.instanceof(Uint8Array).optional() }).optional(),
  stage: z.object({ kind: stageKind, ref: z.instanceof(Uint8Array).optional() }).optional(),
  background: z.object({ part, ref: z.instanceof(Uint8Array).optional() }).optional(),
  motion: z.object({ kind: motionKind, ref: z.instanceof(Uint8Array) }).optional(),
  turn: z.object({quarter:z.boolean().optional(),dir:facing.optional(), walk:z.boolean().optional(), action:z.enum(['attack','hit','defeat']).optional(), ref:z.instanceof(Uint8Array).optional(), beat:z.instanceof(Uint8Array).optional()}).optional(),
  character: z.boolean().optional(),
  text: z.string().trim().min(1).max(1200),
  edit: z.object({ cut: id, crops: crops.optional(), repair: id.optional(), source: z.instanceof(Uint8Array), mask: z.instanceof(Uint8Array) }).optional()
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
  const { text, edit, turn, character, motion, background, stage, ui } = request.parse(input)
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
    if (edit || motion || turn?.ref || ui?.ref || stage?.ref || background?.ref)
      for (const [name, bytes] of Object.entries(
        edit
          ? { source: edit.source, mask: edit.mask }
          : { reference: turn?.ref ?? ui?.ref ?? stage?.ref ?? motion?.ref ?? background?.ref, beat: turn?.beat }
      )) {
        if (!bytes) continue
        const file = join(cwd, name + '.png')
        await writeFile(file, bytes)
        args.push('-i', file)
      }
    const prompt = turn ? turnPrompt(turn) : ui ? uiPrompt(ui.key) : stage
      ? stagePrompt(stage.kind)
      : background
        ? backgroundPrompt(background.part)
        : motion?.kind === 'walk'
          ? walkPrompt()
          : motion
            ? motion.kind === 'jump'
              ? jumpPrompt()
              : combatPrompt(motion.kind)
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
    const margin = motion
      ? ' Leave at least 10% clear transparent space INSIDE every edge of EVERY cell, even for tall hats, long ladles, weapons or swinging tails if present. Plan for the widest and tallest pose first and fit ALL poses at that same body scale. No clipping or crossing cells.'
      : ''
    child.stdin.end(prompt + margin + '\nOnly draw. The following is a description of the art:\n' + text)
    await closed
    signal.throwIfAborted()
    const pictures = await results(thread, since, edit || motion || turn || ui || stage || background ? 1 : 3)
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

function turnPrompt({dir,walk,beat,action,quarter}:NonNullable<RequestArt['turn']>) {
  const camera = quarter
    ? 'isometric 2:1 orthographic quarter-view game art. Show the TOP planes of the hat, shoulders, held objects and boots. Foreshorten the torso. Turn head and hips diagonally at 45 degrees. No ground or diamond.'
    : 'top-down game art, camera about 25 degrees above eye level.'
  const common = 'Use image_gen once. Smooth original full-body 2D '+camera+' True transparent PNG, no background, fog, shadow on the ground, text or grid lines. Keep every limb and accessory inside its cell with transparent margins. Carry items in the same anatomical hand even as the character turns. '
  const still = 'Stand STILL with feet side by side at hip width, toes pointing in the facing direction. Equal weight, legs straight, neither foot forward or lifted. The nearer boot is only slightly lower in the image due to perspective.'
  if (quarter && !dir) return common+'Square sheet of FOUR neutral standing views of the SAME character in a 2x2 equal grid. Top left toward LOWER RIGHT, top right away toward UPPER LEFT, bottom left toward LOWER LEFT, bottom right away toward UPPER RIGHT. Match height, face, colours, markings and line weight. '+still
  if (!dir) return common + 'Square sheet of FOUR neutral standing views of the SAME character in a 2x2 equal grid. Top left FRONT facing viewer, top right BACK facing away, bottom left facing screen LEFT, bottom right facing screen RIGHT. Match height, face, colours, markings and line weight. Both feet on the same baseline within each cell.'
  const angle = quarter ? {s:'LOWER RIGHT',n:'UPPER LEFT away',w:'LOWER LEFT',e:'UPPER RIGHT away'}[dir] : {s:'FRONT facing viewer', n:'BACK facing away, no face', w:'LEFT profile facing screen left',e:'RIGHT profile facing screen right'}[dir]
  const place = {s:'upper left',n:'upper right',w:'lower left',e:'lower right'}[dir]
  const right = quarter
    ? (dir === 'e' || dir === 'n' ? 'screen RIGHT in this rear view' : 'screen LEFT in this front view')
    : { s:'screen LEFT', n:'screen RIGHT in this rear view', e:'the near side', w:'the far side' }[dir]
  const hand = 'Identify the carrying hand from that standing view. The anatomical right hand is on '+right+', left hand on the opposite side. Keep the object in that same hand in BOTH rows, including every frame of row 2. Never mirror the prop with the stepping leg. '
  const ref = common + 'Match only the '+place+' character in reference 1. Keep the same '+angle+' view throughout. '+hand
  if (action) {
    const timing = beat ? 'Reference 2 shows ONLY the action timing. Do not copy the viewing direction or swap hands. ' : ''
    const sheet = ref + timing + 'Exactly six equal cells, 3 columns by 2 rows in reading order. Keep character size consistent. Keep standing height at 87.5% of a row. Leave room for the longest extension in EVERY cell. No effects or motion streaks. '
    if (action === 'hit') return sheet+'One reaction to getting hurt: 1 flinch with shut eyes, 2 recoil, 3 curl up, 4 wince, 5 straighten, 6 back to stance. Keep feet planted.'
    if (action === 'defeat') return sheet+'One continuous collapse: 1 stagger, 2 buckle, 3 knees touch floor, 4 tip over, 5 land, 6 lie still. Stay facing the same way. Show the ground contact at the same height within each cell.'
    const target = {s:'down towards viewer, low and clear BELOW the coat hem',n:'UP past the head so the object is clearly visible ABOVE the ears',w:'far LEFT beyond the nose',e:'far RIGHT beyond the nose'}[dir]
    return sheet+'Strong thrust with held object (or paw if empty-handed). 1 ready, 2 pull back, 3 already lean and lunge forward while the held object trails behind, never return to standing between wind-up and impact, 4 IMPACT (bottom left) ONLY full extension: thrust '+target+'. Lean into the strike, closing the hand around the handle through frames 3–5. The free end, never the handle, points in the direction of the thrust. Show the object completely clear of the body silhouette with a visible gap. 5 retract, 6 recover. Feet planted, determined expression. Secondary motion trails the thrust.'
  }
  if (!walk && quarter) return ref+still+' One square pose, no other views.'
  if (!walk) return ref+'One square standing pose, both feet on the same baseline. No other views.'
  const rhythm = beat ? 'Reference 2 shows FOOT TIMING only. Never copy its direction. ' : ''
  const hint = quarter ? 'Move diagonally toward the '+angle+'. Keep the far leg darker. The nearer leg reaches forward in frame '+(dir==='s'||dir==='e'?'1 and trails in frame 5.':'5 and trails in frame 1.') : {s:'The right foot lands on screen left in frame 1, the left foot on screen right in frame 5.',
    n:'Show a raised sole on screen left behind the planted boot in row 1. In row 2 only the sole on screen right is lifted.',
    w:'Frame 1 near leg goes back, far leg reaches left, near arm forward. Frame 5 near leg reaches left, far leg back, near arm back.',
    e:'Frame 1 near leg reaches right, far leg back, near arm back. Frame 5 near leg goes back, far leg reaches right, near arm forward.'}[dir]
  return ref+rhythm+'Wide sheet of eight walking frames, four equal columns by two rows. No turns. Consistent scale. Frames 1–4 anatomical RIGHT foot reaches forward, plants, bears weight as left passes, pushes off. Frames 5–8 MUST REVERSE FEET, LEFT foot reaches forward, plants, bears weight as right passes, pushes off. '+hint+' Walk, never run. Keep at least one boot touching the floor in EVERY frame. Swing the arms opposite the legs. Tail and accessories follow the motion slightly late. Do not repeat frame 1 at the end.'
}
