import { footLimit, motionFrames, type Painting, type Profile } from '../shared/model'
import { characterHeight } from './resize'

export const camera = (p?: Profile) => p?.camera ?? (p?.view === 'top' ? 'top-down' : 'side')
export const viewOf = (d: Painting) => d.kind !== 'character' ? camera(d.game)
  : !d.turn ? 'side' : d.game?.camera === 'quarter' ? 'quarter' : 'top-down'

export function gameLabel(p: Profile, games: Profile[]) {
  const name = (g: Profile) => g.name || g.folderName || '이름 없는 게임'
  const same = games.filter(g => name(g) === name(p))
  if (same.length <= 1) return name(p)
  const folder = p.folderName
  const alike = same.filter(g => g.folderName === folder)
  const suffix = alike.length <= 1 ? '' : ' (' + (alike.findIndex(g => g.gameId === p.gameId) + 1) + ')'
  return name(p) + (folder && folder !== name(p) ? ' · ' + folder : '') + suffix
}

export function maxHeight(d: Painting, game: Profile) {
  return Math.min(d.turn ? 900 : 4096, game.screenHeight ?? 1080, Math.floor(4096 * d.outputHeight / d.outputWidth))
}
export function suggested(d: Painting, game: Profile) {
  const max = maxHeight(d, game)
  if (!game.referenceHeight || game.referenceHeight === d.game?.referenceHeight)
    return Math.min(max, d.outputHeight)
  // A tall boss or a small animal keeps its proportion to a person of the new game.
  if (d.game?.referenceHeight)
    return Math.min(max, Math.max(1, Math.round(d.outputHeight * game.referenceHeight / d.game.referenceHeight)))
  return characterHeight(game.referenceHeight, !!d.turn, max)
}

// Only the copy read for publishing changes. Anchors and stride are in output pixels.
export function resizeForGame(d: Painting, game: Profile, height = suggested(d, game)) {
  if (height > maxHeight(d, game)) throw Error('보낼 높이를 확인하세요.')
  if (height === d.outputHeight) return
  const ratio = height / d.outputHeight
  const scale = (v: number) => Math.round(v * ratio)
  d.outputWidth = Math.max(1, scale(d.outputWidth))
  d.outputHeight = height
  function move(foot: [number,number], [x,y] = footLimit(d)) {
    foot[0] = Math.min(x, scale(foot[0]))
    foot[1] = Math.min(y, scale(foot[1]))
  }
  if (d.ground) move(d.ground)
  for (const v of d.turn ?? []) move(v.foot)
  for (const f of motionFrames(d)) {
    move(f.foot, footLimit(d, f.pad))
    if ('stride' in f && typeof f.stride === 'number') f.stride = Math.max(1, scale(f.stride))
  }
}
