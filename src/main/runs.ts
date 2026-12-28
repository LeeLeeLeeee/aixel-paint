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

const anatomy = 'Preserve the exact reference anatomy in every cell. Anything attached to the body in the reference must stay physically attached throughout the motion. Show an unbroken connection from the body through the limb to the glove or held object, even at full reach. Never invent legs, footwear or arms. Add a weapon or accessory only if the art request names it. Keep the same silhouette details, colors, proportions and line weight. '
function jumpPrompt() {
  return 'Use image_gen once. Draw the reference character jumping, in the same side view. ' + anatomy +
    'Transparent 1536x1024 sheet, THREE columns by TWO rows. Leave bottom right EMPTY. Five full figures in reading order: compress, launch, float at apex, descend, land. Show delayed movement of existing loose features. Center each pose with the same scale, landing baseline at 86% cell height. No shadows, scenery, marks or text.'
}
function walkPrompt() {
  return 'Use image_gen once. Draw a seamless locomotion cycle of the exact reference character facing RIGHT in strict side profile. ' + anatomy +
    'Transparent 2048x1024 sheet, FOUR columns by TWO rows, eight equally spaced square cells. Center each body at 57% of cell width, baseline at 86% of height. ' +
    movementCases('shade the far arm and far leg one distinctly DARKER tone than the near pair in EVERY frame, including footwear. Brisk long strides, opposite arm swing if it has arms, one foot always grounded. 1 near bright foot far forward, dark far toe behind. 2 sink onto near foot. 3 passing: lift dark far knee HIGH toward waist. 4 rise on near toe, dark leg swings forward. 5 REVERSE the leading foot: dark far heel far forward, bright near toe behind. 6 sink onto far foot. 7 passing: lift bright near knee HIGH toward waist. 8 rise on far toe, bright leg swings forward. Never copy row one into row two. ',
      'Keep the two near legs bright, the two far legs DARK from shoulder or hip all the way to paw. Show all four paws separately. Walk with diagonal pairs. Plan the two contacts first. 1 bright near front and dark far hind reach forward: the bright legs stretch APART. 5 dark far front and bright near hind reach forward: the bright legs angle INWARD toward the belly, the DARK legs stretch APART. The foremost paw MUST change colour. ')
}

function movementCases(two: string, diagonal: string) {
  return 'Inspect the reference first and pick the ONE matching case below. Include ONLY that case in the image_gen request and omit the others. An explicit way of moving in the art request wins. ' +
    'CASE two walking legs: ' + two +
    'CASE four or more legs: keep the exact leg count and the natural horizontal posture, never rear up. ' + diagonal +
    '2 and 6 sink onto the reaching pair, 3 and 7 trailing paws lift and pass, 4 and 8 swing them forward. Keep a supporting paw grounded throughout. Extra legs alternate with their neighbours. ' +
    'CASE airborne on wings: stay off the ground at a steady height, legs if any tucked and still. One wingbeat: 1 wings highest, 2-4 sweep down as the body lifts slightly, 5 wings lowest, 6-8 fold and rise back. A winged character standing on its legs walks using its leg case, wings folded. ' +
    'CASE long limbless body such as a snake or worm: slither along the ground. Keep the belly on the baseline and the body length and thickness constant. A smooth wave travels from head to tail, advancing one eighth per pose. No bouncing, hopping, squashing or floating. ' +
    'CASE other legless body such as a fish, ghost or slime: swim, glide or bounce with its own anatomy, keeping the underside legless. Keep the body centre steady and the silhouette close to rest for repeated movement. 1 start gently compressing, 2 reach 85–90% of resting height, 3–4 ease back to rest, 5–6 stretch slightly to at most 105%, 7–8 ease back. For swimmers show propulsion mainly through a wave in existing fins and tail: sweep back, flex, then fan forward, with the tail tip following slightly late. Only exaggerate the bounce and stretch when explicitly requested, for example 통통 튀게, 쫀득하게 or 세게. ' +
    'Read left to right. Lag loose features behind the main motion. Pose eight leads into one without repeating it. No borders, text, effects, scenery, shadows or floor.'
}
function combatPrompt(kind: 'attack' | 'hit' | 'defeat', count = 6, strike = 3, linked = false) {
  if (kind === 'attack' && (linked || count !== 6 || strike !== 3)) {
    const columns = count > 6 ? 4 : 3
    return 'Use image_gen once. Transparent ' + columns * 512 + 'x1024 sheet, ' + columns +
      ' columns by TWO rows of equally sized square cells, reading left to right. ' + anatomy +
      'Same right-facing profile and scale as reference 1. No effects, ground, symbols or text. ' +
      (linked ? 'Copy the exact pose of reference 2 in cell 1. Continue smoothly from there. ' : '') +
      'Show one attack across cells 1 through ' + count + '. Wind up, strike at maximum extension in cell ' +
      (strike + 1) + ', then recover. Keep both gloves or limbs attached. Fill any extra cells with the resting pose.'
  }
  const poses = {
    attack: 'A single attack. Follow the requested path, striking part, direction and height exactly. 1 ready, 2 strong anticipation: sink low, visibly compress the body and coil opposite the strike, 3 accelerate out of that crouch, 4 IMPACT (bottom left): extend to the requested endpoint with the striking limb still visibly joined to the body, 5 hold the impact pose for a beat while loose features catch up, 6 return to ready. Match the force with weight shift and expression. Use a forward strike only when no direction was specified.',
    hit: 'One flinch: brace, recoil, peak recoil, stagger, straighten, recover.',
    defeat: 'A gentle comic faint: startled, lose balance, sag, tip over, lie still, settle. No injuries.'
  }
  return 'Use image_gen once. Transparent 1536x1024 sheet, SIX complete poses of the exact reference in THREE columns by TWO rows, reading left to right. ' + anatomy +
    'Same right-facing side view and scale, body centered horizontally, resting baseline at 86% height. No symbols, text, scenery, enemies, effects, floor or shadows. ' + poses[kind]
}
function backgroundPrompt(layer: Part) {
  const art = {
    sky: 'Only the ambient backdrop: fill the entire frame opaquely with the setting, its light and atmosphere. Reserve distant forms, nearer objects and floor for other layers.',
    hills: 'Transparent PNG of the distant scenery only. Use the requested faraway forms in muted atmospheric colors, varied silhouettes across the width. Upper 40% completely transparent, fill through the bottom. No backdrop, near objects or playable floor.',
    trees: 'Transparent PNG of nearer details native to this setting, concentrated at the sides and lower edges. Leave plenty of transparent space through the middle for action. No opaque backdrop, distant scene or floor.',
    land: 'Transparent PNG of the requested floor material only. Flat orthographic side view, straight continuous walkable top at exactly half height across full width. Upper half transparent. Fill entire lower half with a detailed cutaway of this same material. No scenery, perspective, path or ledges.'
  }
  return 'Use image_gen once. Draw ONLY the assigned depth layer of the requested scene for a smooth hand-painted side-scrolling game. Wide 16:9, seamless horizontal repetition. Match the lighting, palette and brushwork of any reference without repeating its contents. No characters, lettering or UI. ' + art[layer]
}
function stagePrompt(kind: StageKind) {
  const intro =
    'Use image_gen once for a TRANSPARENT PNG sprite for a smooth hand-painted side-scrolling game. Match the light, palette and brushwork of the reference if supplied. No text, shadows, scenery, borders, characters, labels or UI. '
  if (kind === 'platform')
    return (
      intro +
      'One isolated floating ledge made from the requested material, flat side elevation. Five times as wide as tall. Level walkable top, fully visible ends and underside with transparent padding. No scenery or detached details.'
    )
  if (kind === 'item')
    return (
      intro +
      'One iconic collectible, centered on a square canvas. Whole object with transparent margin. Very clear contrasting silhouette, lively tilt, warm glints, bold simple shapes and dark rich outline so it reads even at 48px. No surrounding effects.'
    )
  const layout =
    'Exactly SIX sequential frames on one 1536x1024 transparent sprite sheet. Strict THREE columns and TWO rows, even square cells, left to right. Single short burst, all frames distinct. Keep all particles and soft translucent glow inside their own cell with transparent margins. No lines dividing cells. '
  if (kind === 'attack')
    return intro + layout +
      'Right-facing attack effect alone, centered in each cell. Follow the requested shape and colors. No hands or weapons. 1 faint glint, 2 rising sweep, 3 brightest strike, 4 spreading afterglow, 5 drifting particles, 6 fading specks.'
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
  motion: z.object({ kind: motionKind, ref: z.instanceof(Uint8Array), start: z.instanceof(Uint8Array).optional(), count:z.number().int().min(2).max(8).optional(), strike:z.number().int().min(0).max(7).optional() }).optional(),
  turn: z.object({count:z.number().int().min(2).max(8).optional(), strike:z.number().int().min(0).max(7).optional(), joined:z.boolean().optional(), quarter:z.boolean().optional(),dir:facing.optional(), walk:z.boolean().optional(), action:z.enum(['attack','hit','defeat']).optional(), ref:z.instanceof(Uint8Array).optional(), beat:z.instanceof(Uint8Array).optional()}).optional(),
  character: z.boolean().optional(),
  text: z.string().trim().min(1).max(1200),
  outputHeight: z.number().int().min(1).max(4096).optional(),
  edit: z.object({ cut: id, crops: crops.optional(), repair: id.optional(), source: z.instanceof(Uint8Array), mask: z.instanceof(Uint8Array) }).optional()
})

// Recover only PNGs written during this request by its own image generation tool.
async function results(thread: string, since: number, limit: number, found: Map<string, Buffer>, preview?: (png: Buffer) => void) {
  const root = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'generated_images')
  const dir = join(root, thread)
  if (!id.safeParse(thread).success) return
  for (const d of [root, dir]) if (!(await lstat(d).catch(() => null))?.isDirectory()) return
  if (found.size >= limit) return
  for (const name of (await readdir(dir)).sort()) {
    if (found.has(name) || !/\.png$/i.test(name)) continue
    const path = join(dir, name)
    const stat = await lstat(path)
    if (!stat.isFile() || stat.mtimeMs < since || stat.size > 70000000) continue
    const bytes = await readFile(path)
    if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) continue
    if (bytes.readUInt32BE(16) > 4096 || bytes.readUInt32BE(20) > 4096) continue
    // A file can be visible while the tool is still writing its last rows.
    if (bytes.toString('hex', bytes.length - 12) !== '0000000049454e44ae426082') continue
    found.set(name, bytes)
    preview?.(bytes)
    if (found.size === limit) break
  }
}

export async function generate(input: RequestArt, signal: AbortSignal, preview?: (png: Buffer) => void) {
  const { text, outputHeight, edit, turn, character, motion, background, stage, ui } = request.parse(input)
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
          : { reference: turn?.ref ?? ui?.ref ?? stage?.ref ?? motion?.ref ?? background?.ref, beat: turn?.beat ?? motion?.start }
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
              : combatPrompt(motion.kind, motion.count, motion.strike, !!motion.start)
            : edit
              ? 'Use image_gen once to edit the first image. The second is a selection mask (white = edit, black = protect). Keep the exact canvas ratio, scale, position and transparency. Return the complete edited picture without any mask markings.'
              : character
                ? 'Use image_gen three times for THREE separate square transparent PNGs. One original cute smooth 2D side scroller character design per image. Three variations with distinct silhouettes, same art direction. Full body at rest facing screen right, natural anatomy as requested. Align feet on one baseline only if present. Entire figure including tail within central 80%, transparent padding all around, clean edges, no ground shadow, no text. Never a sheet.'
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
    const brief = 'Only draw. Prioritize this art request for the subject, setting and action:\n' + text + '\n'
    const size = outputHeight ? '\nKeep the silhouette legible at the final in-game frame height of ' + outputHeight + 'px. Do not draw dimensions.' : ''
    child.stdin.end(motion || background || stage ? brief + prompt + margin : prompt + margin + size + '\nOnly draw. The following is a description of the art:\n' + text)
    const limit = edit || motion || turn || ui || stage || background ? 1 : 3
    const found = new Map<string, Buffer>()
    let scan: Promise<void> | undefined
    const timer = limit === 3 && preview ? setInterval(() => {
      if (!thread || scan || found.size === limit) return
      scan = results(thread, since, limit, found, preview)
        .catch(() => {}) // Retry transient file reads on the next scan.
        .finally(() => { scan = undefined })
    }, 400) : undefined
    try {
      await closed
    } finally {
      clearInterval(timer)
      await scan
    }
    signal.throwIfAborted()
    await results(thread, since, limit, found)
    const pictures = [...found.values()]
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

export function turnPrompt({dir,walk,beat,action,quarter,count=6,strike=3,joined}:NonNullable<RequestArt['turn']>) {
  const camera = quarter
    ? 'isometric 2:1 orthographic quarter-view game art. Show the TOP planes of the body and any accessories. Foreshorten the body. Face diagonally at 45 degrees. No ground or diamond.'
    : 'top-down game art, camera about 25 degrees above eye level.'
  const common = 'Use image_gen once. Smooth original full-body 2D '+camera+' True transparent PNG, no background, fog, shadow on the ground, text or grid lines. Keep every limb and accessory inside its cell with transparent margins. Preserve the requested anatomy. If carrying anything, keep it in the same anatomical hand as the character turns. '
  const still = 'Rest in a neutral pose natural to this body. Keep all walking feet, if any, planted evenly under the body with no stride. Keep four-legged bodies horizontal, flying bodies aloft and slithering bodies on the ground.'
  if (quarter && !dir) return common+'Square sheet of FOUR neutral standing views of the SAME character in a 2x2 equal grid. Top left toward LOWER RIGHT, top right away toward UPPER LEFT, bottom left toward LOWER LEFT, bottom right away toward UPPER RIGHT. Match height, face, colours, markings and line weight. '+still
  if (!dir) return common + 'Square sheet of FOUR neutral standing views of the SAME character in a 2x2 equal grid. Top left FRONT facing viewer, top right BACK facing away, bottom left facing screen LEFT, bottom right facing screen RIGHT. Match height, face, colours, markings and line weight. '+still
  const angle = quarter ? {s:'LOWER RIGHT',n:'UPPER LEFT away',w:'LOWER LEFT',e:'UPPER RIGHT away'}[dir] : {s:'FRONT facing viewer', n:'BACK facing away, no face', w:'LEFT profile facing screen left',e:'RIGHT profile facing screen right'}[dir]
  const place = {s:'upper left',n:'upper right',w:'lower left',e:'lower right'}[dir]
  const right = quarter
    ? (dir === 'e' || dir === 'n' ? 'screen RIGHT in this rear view' : 'screen LEFT in this front view')
    : { s:'screen LEFT', n:'screen RIGHT in this rear view', e:'the near side', w:'the far side' }[dir]
  const hand = 'Only if holding an object, identify the carrying hand from that standing view. The anatomical right hand is on '+right+', left hand on the opposite side. Keep the object in that same hand in BOTH rows, including every frame of row 2. Never mirror the prop with the stepping leg. '
  const ref = common + 'Match only the '+place+' character in reference 1. Keep the same '+angle+' view throughout. '+hand
  if (action) {
    const timing = beat ? 'Reference 2 shows ONLY the action timing. Do not copy the viewing direction or swap hands. ' : ''
    const aim = quarter
      ? {s:'LOWER RIGHT', n:'UPPER LEFT', w:'LOWER LEFT', e:'UPPER RIGHT'}[dir]
      : {s:'BELOW', n:'ABOVE', w:'LEFT', e:'RIGHT'}[dir]
    const contact = 'At impact in cell ' + (strike + 1) + ', the weapon HEAD or striking hand/paw must reach beyond the silhouette on screen ' + aim + ' relative to the torso, inside that cell. ' +
      'This is the contact point, not just the facing direction. Keep the same grip. Reach across the body if needed, never switch hands. '
    if (action === 'attack' && (quarter || count !== 6 || strike !== 3 || joined)) {
      const columns = count > 6 ? 4 : 3
      const start = joined ? 'Copy the exact pose in reference 2 into cell 1 and continue from there. ' : timing
      return ref + start + columns + ' equal columns by 2 rows, reading left to right. Keep scale consistent. ' +
        'One attack across cells 1 through ' + count + ', extending toward ' + angle + '. ' +
        contact + 'Prepare before impact and recover after it. ' +
        'Fill spare cells with a resting pose. No effects or motion streaks.'
    }
    const sheet = ref + timing + 'Exactly six equal cells, 3 columns by 2 rows in reading order. Keep character size consistent. Keep standing height at 87.5% of a row. Leave room for the longest extension in EVERY cell. No effects or motion streaks. '
    if (action === 'hit') return sheet+'One reaction to getting hurt: 1 flinch with shut eyes, 2 recoil, 3 curl up, 4 wince, 5 straighten, 6 back to stance. Keep feet planted.'
    if (action === 'defeat') return sheet+'One continuous collapse: 1 stagger, 2 buckle, 3 knees touch floor, 4 tip over, 5 land, 6 lie still. Stay facing the same way. Show the ground contact at the same height within each cell.'
    const target = {s:'down towards viewer, low and clear BELOW the coat hem',n:'UP past the head so the object is clearly visible ABOVE the ears',w:'far LEFT beyond the nose',e:'far RIGHT beyond the nose'}[dir]
    return sheet+contact+'Strong thrust with held object (or paw if empty-handed). 1 ready, 2 pull back, 3 already lean and lunge forward while the held object trails behind, never return to standing between wind-up and impact, 4 IMPACT (bottom left) ONLY full extension: thrust '+target+'. Lean into the strike, closing the hand around the handle through frames 3–5. The free end, never the handle, points in the direction of the thrust. Show the object completely clear of the body silhouette with a visible gap. 5 retract, 6 recover. Feet planted, determined expression. Secondary motion trails the thrust.'
  }
  if (!walk) return ref+still+' One square pose, no other views.'
  const rhythm = beat ? 'Reference 2 shows only the motion timing. Never copy its direction. ' : ''
  const hint = quarter ? 'Move diagonally toward the '+angle+'. Keep the far leg darker. The nearer leg reaches forward in frame '+(dir==='s'||dir==='e'?'1 and trails in frame 5.':'5 and trails in frame 1.') : {s:'The right foot lands on screen left in frame 1, the left foot on screen right in frame 5.',
    n:'Show a raised sole on screen left behind the planted foot in row 1. In row 2 only the sole on screen right is lifted.',
    w:'Frame 1 near leg goes back, far leg reaches left, near arm forward if present. Frame 5 near leg reaches left, far leg back, near arm back if present.',
    e:'Frame 1 near leg reaches right, far leg back, near arm back if present. Frame 5 near leg goes back, far leg reaches right, near arm forward if present.'}[dir]
  const two = 'Frames 1–4 anatomical RIGHT foot reaches forward, plants, bears weight as left passes, pushes off. Frames 5–8 MUST REVERSE FEET, LEFT foot reaches forward, plants, bears weight as right passes, pushes off. '+hint+' Walk, never run. Keep at least one foot grounded. Swing any arms opposite the legs. '
  const diagonal = 'Walk with diagonal pairs. Anatomical right is on '+right+'. 1 right front and left hind reach forward, left front and right hind trail. 5 REVERSE: left front and right hind reach forward, right front and left hind trail. '
  return ref+rhythm+anatomy+'Wide sheet of eight locomotion frames, four equal columns by two rows. Move in the facing direction. No turns. Consistent scale. '+movementCases(two, diagonal)
}
