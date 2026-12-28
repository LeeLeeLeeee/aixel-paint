import { z } from 'zod'

export const appName = 'aixel Paint'
export const id = z.uuid()
const size = z.number().int().min(1).max(4096)
export const profile = z.object({
  schemaVersion: z.literal(1), gameId: z.string().min(1), version: z.number().int().positive(),
  name: z.string().optional(), folderName: z.string().optional(), view: z.enum(['side', 'top']),
  camera: z.enum(['side', 'top-down', 'quarter']).optional(), screenHeight: size.optional(),
  tileSize: z.object({ width: size, height: size }).nullable()
})
export type Profile = z.infer<typeof profile>
export const layer = z.object({
  name: z.string().min(1).max(80), visible: z.boolean(), locked: z.boolean(), image: id
})
const coord=z.number().int().nonnegative()
const placement=z.object({
  anchor:z.tuple([coord,coord]),collision:z.object({x:coord,y:coord,width:size,height:size}),
  anchorSet:z.boolean(),boxSet:z.boolean()
})
export type Placement=z.infer<typeof placement>
export type Edition={version:number;revision?:number}
const foot = z.tuple([coord,coord])
const cut=z.object({id,image:id,foot,ms:z.number().int().min(20).max(2000)})
const jump=z.object({
  id,kind:z.literal('jump'),scale:z.number().int().min(60).max(140),airMs:z.number().int().min(1).max(10000),
  frames:z.array(cut).length(5)
})
const walk=jump.omit({airMs:true}).extend({
  kind:z.literal("walk"),frames:z.array(cut.extend({stride:z.number().int().min(1).max(4096)})).length(8)
})
const motion=z.discriminatedUnion('kind',[jump,walk])
export type MotionData=z.infer<typeof motion>
export type Jump=z.infer<typeof jump>
export const painting = z.object({
  kind:z.enum(['prop','character']),ground:foot.optional(),
  motions:z.array(motion).refine(ms=>new Set(ms.map(m=>m.kind)).size===ms.length), id, name: z.string().trim().min(1).max(80), width: size, height: size,
  outputWidth: size, outputHeight: size, game: profile.optional(), original: id,
  placement:placement.optional(), flat:z.boolean().optional(), layers: z.array(layer).length(1), revision: z.number().int().nonnegative()
})
const oldPainting=painting.omit({kind:true,ground:true,motions:true}).extend({
  character:z.boolean().optional(),jump:jump.omit({kind:true}).extend({ground:foot}).optional()
})
export function migrate(raw:unknown):Painting{
  const {character,jump:old,...doc}=oldPainting.parse(raw)
  const kind=character?'character':'prop'
  if(!old)return {...doc,kind,motions:[]}
  const {ground,...move}=old
  return {...doc,kind,ground,motions:[{kind:'jump',...move}]}
}
export type Painting = z.infer<typeof painting>
export function motionFrames(doc:Painting){
  return doc.motions.flatMap(m=>m.frames.map(f=>f))
}
export function imagesOf(doc:Painting){
  return new Set([doc.original,doc.layers[0].image,...motionFrames(doc).map(f=>f.image)])
}
export type Layer = z.infer<typeof layer>
export type Pictures = Record<string, Uint8Array>
export interface Book {
  name: string
  games: Profile[]
  works: {id: string; name: string; thumbnail?: Uint8Array}[]
}
export type RequestArt={text:string;motion?:{kind:MotionData["kind"];ref:Uint8Array};character?:boolean;edit?:{cut:string;source:Uint8Array;mask:Uint8Array}}
export interface Studio {
  generate(request:RequestArt):Promise<Uint8Array[]>
  list(kind:ArtKind,cut?:string):Promise<Entry[]>
  recall(id:string):Promise<ArtResult>
  stop():void
  library(action: 'current' | 'create' | 'open'): Promise<Book | null>
  newWindow(): Promise<void>
  open(id: string): Promise<{doc: Painting; pictures: Pictures;sent:Edition|null}>
  send(revision:number):Promise<Edition>
  save(doc: Painting, pictures: Pictures, thumbnail: Uint8Array): Promise<number>
  leave(): Promise<void>
  onClose(callback: () => void): () => void
  close(): void
}

declare global {
  interface Window { studio: Studio }
}

export const archiveKind=z.enum(['prop','character','sheet','edit'])
export type ArtKind=z.infer<typeof archiveKind>
export const entry=z.object({id,kind:archiveKind,motion:z.enum(['walk','jump']).optional(),cut:id.optional(),text:z.string(),count:z.number().int().min(1).max(3),at:z.number()})
export type Entry=z.infer<typeof entry>
export type ArtResult={pictures:Uint8Array[];edit?:{source:Uint8Array;mask:Uint8Array}}
