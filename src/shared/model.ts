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
export const painting = z.object({
  id, name: z.string().trim().min(1).max(80), width: size, height: size,
  outputWidth: size, outputHeight: size, game: profile.optional(), original: id,
  layers: z.array(layer).min(1).max(32), revision: z.number().int().nonnegative()
})
export type Painting = z.infer<typeof painting>
export type Layer = z.infer<typeof layer>
export type Pictures = Record<string, Uint8Array>
export interface Book {
  name: string
  games: Profile[]
  works: {id: string; name: string; thumbnail?: Uint8Array}[]
}
export interface Studio {
  library(action: 'current' | 'create' | 'open'): Promise<Book | null>
  newWindow(): Promise<void>
  open(id: string): Promise<{doc: Painting; pictures: Pictures}>
  save(doc: Painting, pictures: Pictures, thumbnail: Uint8Array): Promise<number>
  leave(): Promise<void>
  onClose(callback: () => void): () => void
  close(): void
}

declare global {
  interface Window { studio: Studio }
}
