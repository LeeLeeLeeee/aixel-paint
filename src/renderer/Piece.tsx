import { useMemo, useState } from 'react'
import { Picture } from './Draw'
import { looseEdges } from '../core/looseEdges'
import type { FillArea } from '../core/pixels'
import { canvas, type Session } from './session'
import { compose, insertPiece, layer, type PieceSide } from './layers'

function findEdges(picture: HTMLCanvasElement, base: HTMLCanvasElement, region: FillArea) {
  const radius = Math.max(1, Math.min(8, Math.round(Math.min(base.width, base.height) / 180)))
  const margin = 5 * radius + 4
  const x = region.x - margin, y = region.y - margin
  const w = region.w + 2 * margin, h = region.h + 2 * margin
  const read = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(x, y, w, h)
  const rest = read(base)
  const pixels = looseEdges(read(picture).data, rest.data, w, h, radius)
  if (!pixels.length) return
  const clean = canvas(base.width, base.height, base)
  const mark = canvas(w, h)
  const ctx = mark.getContext('2d')!
  ctx.fillStyle = '#ff5936'
  for (const i of pixels) {
    rest.data[4*i+3] = 0
    ctx.fillRect(i%w-1, Math.floor(i/w)-1, 3, 3)
  }
  clean.getContext('2d')!.putImageData(rest, x, y)
  return { clean, mark, x, y, count: pixels.length }
}

export function usePiece(s: Session, part: { base: HTMLCanvasElement; region?: FillArea } | undefined, moved: boolean) {
  const [side, put] = useState<PieceSide | 'same'>('same')
  const [erase, clean] = useState(false)
  const [show, highlight] = useState(true)
  const picture = s.ink
  const item = s.layer
  const edges = useMemo(() => part?.region && findEdges(picture, part.base, part.region), [picture, part?.base])
  const base = erase && edges ? edges.clean : part?.base
  const separate = side !== 'same'
  const changed = moved || separate || erase
  function reset() {
    put('same')
    clean(false)
    highlight(true)
  }
  function preview(dst: HTMLCanvasElement, body: HTMLCanvasElement, piece: HTMLCanvasElement) {
    if (side === 'same') return
    const active = item ?? layer('', '그림')
    const stack = s.stack?.slice() ?? [active]
    const next = layer('', '조각')
    insertPiece(stack, active, next, side)
    compose(s, dst, stack, l => l === active ? body : l === next ? piece : s.image(l.image)!)
  }
  const panel = (locked: boolean) => <>
    <h3>조각 옮기기<i/><small>{s.motion && s.selected >= 0 ? (s.selected+1) + '컷만' : item?.name}</small></h3>
    <div className="pieceGroup">
      <b>옮긴 조각을 놓을 곳</b>
      <div className="row">
        <button aria-pressed={!separate} onClick={() => put('same')}>같은 레이어</button>
        <button aria-pressed={side === 'front'} disabled={item?.clip} onClick={() => put('front')}>몸 앞</button>
        <button aria-pressed={side === 'back'} disabled={item?.clip} onClick={() => put('back')}>몸 뒤</button>
      </div>
      <small>{item?.clip ? '아래로 묶인 레이어입니다. 묶기를 풀면 앞뒤로 옮길 수 있습니다.' :
        separate ? '‘' + (item?.name ?? '그림') + '’' + (side === 'front' ? ' 위' : ' 아래') + '에 새 레이어로 놓습니다.' : '지금 레이어 안에서 옮깁니다.'}</small>
    </div>
    {edges && changed && <div className="pieceGroup">
      <b>잘린 가는 선 · {edges.count.toLocaleString()} px</b>
      <div className="row">
        <button disabled={erase} aria-pressed={!erase && show} onClick={() => highlight(!show)}>주황색 표시</button>
        <button disabled={locked} onClick={() => clean(!erase)}>{erase ? '가는 선 복원' : '가는 선 지우기'}</button>
      </div>
    </div>}
  </>
  return { panel, reset, base, side, changed, preview, mark: changed && show && !erase ? edges : undefined }
}

export function DonorCuts({ s, index, picking, choose }: {
  s: Session; index: number; picking: boolean; choose: (index: number) => void
}) {
  const cuts = s.motion!.frames.map((f, i) => ({ f, i })).filter(c => c.i !== s.selected)
  cuts.sort((a, b) => Math.abs(a.i - s.selected) - Math.abs(b.i - s.selected))
  return <>
    <div className="pieceCuts">
      {cuts.map(({ f, i }) => (
        <button key={i} aria-pressed={i === index} onClick={() => choose(i)}>
          <Picture source={s.image(f.image)!} height={42} />{i+1}컷
        </button>
      ))}
    </div>
    {picking ? <small>{index+1}컷에서 가져올 부분만 고르세요. 이 컷은 바뀌지 않습니다.</small> :
      <div className="row"><small>빈자리 뒤에 놓습니다.</small><button onClick={() => choose(index)}>다시 고르기</button></div>}
  </>
}
