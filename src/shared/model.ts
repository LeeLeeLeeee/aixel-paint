import { paces } from '../core/pace'
import { walkGuide } from './pose'
import { ui, batch } from './ui'
import { z } from 'zod'

export const appName = 'aixel Paint'
export function firstSentence(text: string) {
  const line = text.trim()
  const first = line.split(/(?:[。！？!?\n]|\.(?!\d))/, 1)[0].trim()
  return (first || line || '새 그림').slice(0, 80)
}
export const id = z.uuid()
const size = z.number().int().min(1).max(4096)
export const profile = z.object({
  schemaVersion: z.literal(1), gameId: z.string().min(1), version: z.number().int().positive(),
  name: z.string().optional(), folderName: z.string().optional(), view: z.enum(['side', 'top']),
  camera: z.enum(['side', 'top-down', 'quarter']).optional(), screenHeight: size.optional(),
  referenceHeight: z.number().positive().optional().catch(undefined),
  tileSize: z.object({ width: size, height: size }).nullable()
})
export type Profile = z.infer<typeof profile>
export const layer = z.object({
  name: z.string().min(1).max(80), visible: z.boolean(), locked: z.boolean(), image: id
})
const paintLayer = layer.extend({
  id, group: id.optional(), opacity: z.number().int().min(0).max(100), clip: z.boolean()
})
export type PaintLayer = z.infer<typeof paintLayer>
const coord=z.number().int().nonnegative()
const placement=z.object({
  anchor:z.tuple([coord,coord]),collision:z.object({x:coord,y:coord,width:size,height:size}),
  anchorSet:z.boolean(),boxSet:z.boolean()
})
export type Placement=z.infer<typeof placement>
export const destination = z.object({gameId:z.string(),height:size.optional()})
export type Destination = z.infer<typeof destination>
export type Receipt = Destination & Edition
export type Edition={version:number;revision?:number;changed?:number[]}
const foot = z.tuple([coord,coord])
const padding=z.object({left:coord,top:coord,right:coord,bottom:coord})
export type Padding=z.infer<typeof padding>
export function padded(doc:{width:number;height:number}, pad?:Padding){
  if(!pad)return {width:doc.width,height:doc.height}
  return {width:doc.width+pad.left+pad.right,height:doc.height+pad.top+pad.bottom}
}
// The last foot position inside a cut, in output pixels. Space added below or to the right counts.
export function footLimit(doc:{width:number;height:number;outputWidth:number;outputHeight:number}, pad?:Padding):[number,number]{
  return [
    doc.outputWidth-1+Math.floor((pad?.right??0)*doc.outputWidth/doc.width),
    doc.outputHeight-1+Math.floor((pad?.bottom??0)*doc.outputHeight/doc.height)
  ]
}
export const facing=z.enum(['s','e','n','w'])
export type Facing=z.infer<typeof facing>
const spots=z.array(foot).optional()
const cut=z.object({id,image:id,spots,pad:padding.optional(),foot,ms:z.number().int().min(20).max(2000)})
const jump=z.object({
  id,kind:z.literal('jump'),scale:z.number().int().min(60).max(140),airMs:z.number().int().min(1).max(10000),
  frames:z.array(cut).length(5)
})
const walk=jump.omit({airMs:true}).extend({
  kind:z.literal("walk"),frames:z.array(cut.extend({stride:z.number().int().min(1).max(4096)})).length(8)
})
const six=jump.omit({airMs:true}).extend({frames:z.array(cut).length(6)})
export const attackName = z.string().trim().min(1).max(24)
  .regex(/^[가-힣A-Za-z0-9][가-힣A-Za-z0-9 _-]*$/)
  .refine(n => !/^(기준그림|걷기|점프|맞기|쓰러지기|constructor)$|_(n|albedo)$|-(n|s|e|w|nw|ne|sw|se)$/i.test(n))
const attack=six.extend({
  kind:z.literal('attack'), strike:z.number().int().min(0).max(7),
  group:id.optional(), name:attackName.optional(), text:z.string().max(180).optional(),
  start:z.object({motion:id,cut:id}).optional(),
  pace:z.enum(paces).optional(), planned:z.number().int().min(2).max(8).optional(), frames:z.array(cut).max(8)
}).refine(a => {
  if (!a.name) return a.frames.length === 6 && !a.planned && a.strike < 6
  if (a.planned) return !a.frames.length && a.strike < a.planned
  return a.frames.length >= 2 && a.strike < a.frames.length
})
export type Attack = z.infer<typeof attack>
const reaction=six.extend({kind:z.enum(['hit','defeat'])})
const motion=z.discriminatedUnion('kind',[jump,walk,attack,reaction])
export const motionKind=z.enum(['jump','walk','attack','hit','defeat'])
export const motionNames={jump:'점프',walk:'걷기',attack:'공격',hit:'맞기',defeat:'쓰러지기'}
export type MotionData=z.infer<typeof motion>
export type Jump=z.infer<typeof jump>
export const part=z.enum(['sky','hills','trees','land'])
export type Part=z.infer<typeof part>
export const names={sky:'바탕',hills:'먼 풍경',trees:'가까운 풍경',land:'바닥'}
const plane=z.object({part,image:id.optional(),standingY:z.number().int().nonnegative().optional(),joined:z.boolean().optional(),speed:z.number().min(0).max(1),wash:z.number().int().min(0).max(80)})
const scene=z.object({text:z.string().max(1200),planes:z.array(plane).length(4).refine(ps=>ps.every((p,i)=>p.part===part.options[i]))})
export type Scene=z.infer<typeof scene>
export const stageKind=z.enum(['platform','item','spark','dust','attack'])
export type StageKind=z.infer<typeof stageKind>
export const stageNames={platform:'발판',item:'아이템',spark:'줍기 반짝임',dust:'착지 먼지',attack:'공격'}
export function isStageEffect(kind: StageKind) {
  return kind !== 'platform' && kind !== 'item'
}
const stage=z.object({kind:stageKind,lengths:z.array(z.number().int().min(3).max(8)).max(6).optional(),prompt:z.string().max(1200).optional(),size:z.number().int().min(3).max(512),reference:z.string().max(80).optional()})
  .refine(p=>p.kind==='platform'?p.size<=8:p.size>=16)
export type StageData=z.infer<typeof stage>
export function motionName(m: MotionData) {
  return m.kind === 'attack' && m.name ? m.name : motionNames[m.kind]
}
const motions=z.array(motion).refine(ms =>
  new Set(ms.map(m => motionName(m).toLowerCase())).size === ms.length &&
  new Set(ms.map(m => m.id)).size === ms.length)
const view=z.object({dir:facing,id,image:id,foot,spots,motions,flip:z.boolean().optional()})
const view9=view.omit({motions:true}).extend({walk:walk.optional()})
export type View=z.infer<typeof view>
// A mirrored direction uses its partner's motions, even if old drawings are still stored.
export const drawnView = (turn: View[], v: View) => v.flip ? turn.find(t => t.dir === (v.dir === 'e' ? 'w' : 'e'))! : v
// Old direction sheets have one unnamed attack per view.
export const motionKey = (m: MotionData) => m.kind === 'attack' ? m.group ?? 'attack' : m.kind
export function viewMotion(v: View, key: string) {
  return v.motions.find(m => motionKey(m) === key && (m.kind !== 'attack' || !m.planned))
}
export function readyMotions(turn: View[], visible?: (a: Attack) => boolean) {
  const names = new Map(turn.filter(v => !v.flip).flatMap(v => v.motions.map(m => [motionKey(m), motionName(m)] as const)))
  const omitted = new Map<string, number>()
  for (const key of names.keys()) {
    const count = turn.filter(v => {
      const m = viewMotion(drawnView(turn, v), key)
      return m && (m.kind !== 'attack' || !visible || visible(m))
    }).length
    if (count < turn.length) omitted.set(key, count)
  }
  return { names, omitted, ready: names.size > omitted.size }
}
function matchingAttacks(turn: View[]) {
  const groups = new Map<string, Attack>()
  const names = new Map<string, string>()
  for (const v of turn) {
    const seen = new Set<string>()
    for (const m of v.motions) {
      if (m.kind !== 'attack') continue
      const key = motionKey(m), name = motionName(m).toLowerCase()
      if (seen.has(key) || (names.has(name) && names.get(name) !== key)) return false
      seen.add(key)
      names.set(name, key)
      const first = groups.get(key)
      if (first && (motionName(first) !== motionName(m) || first.strike !== m.strike ||
        (first.planned ?? first.frames.length) !== (m.planned ?? m.frames.length) ||
        (first.frames.length && m.frames.some((f,i) => f.ms !== first.frames[i].ms)))) return false
      if (!first || first.planned) groups.set(key, m)
    }
  }
  return true
}
const documentShape = z.object({
  removedAttacks: z.array(id).optional(),
  guide: walkGuide.optional(),
  stacks: z.record(id, z.array(paintLayer).min(1)).optional(),
  turn:z.array(view).length(4).optional(),
  kind:z.enum(['prop','character','background','stage','ui']),ui:ui.optional(),stage:stage.optional(),scene:scene.optional(),ground:foot.optional(),
  motions, id, name: z.string().trim().min(1).max(80), width: size, height: size,
  outputWidth: size, outputHeight: size, game: profile.optional(), original: id,
  placement:placement.optional(), flat:z.boolean().optional(), layers: z.array(layer).length(1), revision: z.number().int().nonnegative()
})
export function drawingTargets(doc: z.infer<typeof documentShape>) {
  return [...(doc.turn ?? [{ id: doc.id, image: doc.layers[0].image }]),
    ...Object.values(doc.ui?.parts ?? {}), ...motionFrames(doc)]
}
// Locking and unlocking, or adding and deleting a layer, leaves nothing that needs version 12.
export function dropPlainStacks(doc: Painting) {
  const { locked, visible } = doc.layers[0]
  const plain = drawingTargets(doc).every(t => {
    const stack = doc.stacks?.[t.id]
    if (!stack) return true
    const [l] = stack
    return stack.length === 1 && visible && l.visible && l.locked === locked && l.opacity === 100 && !l.group && l.image === t.image
  })
  if (plain) delete doc.stacks
}
export const painting=documentShape.refine(doc => {
  if (!doc.stacks) return true
  const targets = new Set(drawingTargets(doc).map(t => t.id))
  const ids = new Set<string>()
  for (const [key, stack] of Object.entries(doc.stacks)) {
    if (!targets.has(key) || stack[0].clip) return false
    const groups = new Set<string>()
    for (const item of stack) {
      if (ids.has(item.id) || (item.group && groups.has(item.group))) return false
      ids.add(item.id)
      if (item.group) groups.add(item.group)
    }
  }
  return true
}).refine(({turn,kind,layers,motions,game})=>{
  if(!turn)return true
  if(game?.camera==='quarter' && turn.some(t=>t.flip || t.motions.some(m=>m.kind!=='walk' && m.kind!=='attack')))return false
  return matchingAttacks(turn) && kind==='character' && !motions.length && turn[0].image===layers[0].image &&
    turn.every((t,i)=>t.dir===facing.options[i] && (!t.flip||t.dir==='e'||t.dir==='w')) && turn.filter(t=>t.flip).length<=1
}).refine(d=>(d.kind==='ui')===!!d.ui && (d.kind==="background")===!!d.scene && (d.kind==="stage")===!!d.stage)
const oldPainting=documentShape.omit({turn:true,ui:true,stage:true,scene:true,kind:true,ground:true,motions:true}).extend({
  character:z.boolean().optional(),jump:jump.omit({kind:true}).extend({ground:foot}).optional()
})
export function migrateViews(raw:unknown){
  const doc=documentShape.extend({turn:z.array(view9).length(4)}).parse(raw)
  return painting.parse({...doc,turn:doc.turn.map(({walk,...rest})=>({...rest,motions:walk?[walk]:[]}))})
}
export function migrate(raw:unknown):Painting{
  const {character,jump:old,...doc}=oldPainting.parse(raw)
  const kind=character?'character':'prop'
  if(!old)return {...doc,kind,motions:[]}
  const {ground,...move}=old
  return {...doc,kind,ground,motions:[{kind:'jump',...move}]}
}
export type Painting = z.infer<typeof painting>
export function motionFrames(doc:z.infer<typeof documentShape>){
  if(doc.turn)return doc.turn.flatMap(t=>t.motions.flatMap(m=>m.frames.map(f=>f)))
  return doc.motions.flatMap(m=>m.frames.map(f=>f))
}
export function imagesOf(doc:Painting){
  return new Set([...drawingTargets(doc).map(t => t.image), doc.original, doc.layers[0].image,
    ...Object.values(doc.stacks ?? {}).flatMap(stack => stack.map(l => l.image)),
    ...(doc.scene?.planes.flatMap(p=>p.image?[p.image]:[])??[])])
}
export type Layer = z.infer<typeof layer>
export type Pictures = Record<string, Uint8Array>
export interface Book {
  libraryId: string
  name: string
  games: Profile[]
  works: {id: string; name: string; kind?:Painting['kind']; gameId?:string; hero?:{height:number;foot:number;x?:number}; thumbnail?: Uint8Array}[]
}
export const crops=z.array(z.object({i:z.number().int().min(0).max(7),x:coord,y:coord})).min(1).max(8)
export type Crop=z.infer<typeof crops>[number]
export type RequestArt={outputHeight?:number;turn?:{count?:number;strike?:number;joined?:boolean;quarter?:boolean;dir?:Facing;action?:'attack'|'hit'|'defeat';walk?:boolean;ref?:Uint8Array;beat?:Uint8Array};ui?:{key:import("./ui").Batch;ref?:Uint8Array};stage?:{kind:StageKind;reference?:string;ref?:Uint8Array};background?:{part:Part;ref?:Uint8Array};text:string;motion?:{kind:MotionData["kind"];ref:Uint8Array;start?:Uint8Array;count?:number;strike?:number};character?:boolean;edit?:{crops?:Crop[];repair?:string;part?:Part;cut:string;source:Uint8Array;mask:Uint8Array}}
export interface Studio {
  generate(request:RequestArt, preview?:(bytes:Uint8Array)=>void):Promise<Uint8Array[]>
  list(kind:ArtKind,cut?:string):Promise<Entry[]>
  recall(id:string):Promise<ArtResult>
  stop():void
  games(): Promise<Profile[]>
  library(action: 'current' | 'create' | 'open'): Promise<Book | null>
  reference(id:string):Promise<Uint8Array>
  newWindow(): Promise<void>
  open(id: string): Promise<{doc: Painting; pictures: Pictures;sent:Edition|null;receipts?:Receipt[]}>
  flatten(revision:number):Promise<string>
  send(revision:number,only?:string,to?:Destination):Promise<Edition>
  save(doc: Painting, pictures: Pictures, thumbnail?: Uint8Array): Promise<number>
  leave(): Promise<void>
  onClose(callback: () => void): () => void
  close(): void
}

declare global {
  interface Window { studio: Studio }
}

export const archiveKind=z.enum(['turn','ui','prop','character','sheet','edit','background',...stageKind.options])
export type ArtKind=z.infer<typeof archiveKind>
export const entry=z.object({id,kind:archiveKind,cells:z.number().int().optional(),quarter:z.boolean().optional(),dir:facing.optional(),ui:batch.optional(),reference:z.string().max(80).optional(),joined:z.boolean().optional(),part:part.optional(),motion:motionKind.optional(),cut:id.optional(),repair:id.optional(),crops:crops.optional(),text:z.string(),count:z.number().int().min(1).max(3),at:z.number()})
export type Entry=z.infer<typeof entry>
export type ArtResult={pictures:Uint8Array[];edit?:{crops?:Crop[];source:Uint8Array;mask:Uint8Array}}
