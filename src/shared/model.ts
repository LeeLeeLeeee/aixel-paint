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
export const painting = z.object({
  id, name: z.string().trim().min(1).max(80), width: size, height: size,
  outputWidth: size, outputHeight: size, game: profile.optional(), original: id,
  placement:placement.optional(), flat:z.boolean().optional(), layers: z.array(layer).length(1), revision: z.number().int().nonnegative()
})
export type Painting = z.infer<typeof painting>
export type Layer = z.infer<typeof layer>
export type Pictures = Record<string, Uint8Array>
export interface Book {
  name: string
  games: Profile[]
  works: {id: string; name: string; thumbnail?: Uint8Array}[]
}
export type RequestArt={text:string;edit?:{source:Uint8Array;mask:Uint8Array}}
export interface Studio {
  generate(request:RequestArt):Promise<Uint8Array[]>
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
