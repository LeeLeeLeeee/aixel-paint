import { camera, gameLabel, maxHeight, suggested, viewOf } from '../core/receiver'
import type { Session } from './session'

const labels = {side:'옆뷰', 'top-down':'탑뷰', quarter:'쿼터뷰'}
export function Recipient({s}: {s: Session}) {
  const d = s.doc
  const games = d.game && !s.games.some(g => g.gameId === d.game?.gameId) ? [d.game, ...s.games] : s.games
  const game = games.find(g => g.gameId === s.destination?.gameId)
  const height = s.destination?.height
  return <div className="recipient">
    <label>받는 게임
      <select disabled={s.sending} value={s.destination?.gameId ?? d.game?.gameId ?? ''}
        onChange={e => s.chooseGame(games.find(g => g.gameId === e.target.value))}>
        {!d.game && <option value="">공용 보관함</option>}
        {games.map(g => {
          const view = camera(g)
          const mismatch = view !== viewOf(d)
          return <option key={g.gameId} value={g.gameId} disabled={mismatch}>
            {gameLabel(g, games)}{mismatch ? ' · '+labels[view]+'라 보낼 수 없음' : g.gameId === d.game?.gameId ? ' · 만든 게임' : ''}
          </option>
        })}
      </select>
    </label>
    {s.lostGame && <p role="status">전에 고른 게임을 찾을 수 없거나 시점이 바뀌어 {d.game ? '만든 게임' : '공용 보관함'}으로 돌아왔습니다.</p>}
    {game && height !== undefined && <label>{d.turn ? '한 컷 높이' : '보낼 높이'}
      <input type="number" min={1} max={maxHeight(d,game)} disabled={s.sending}
        key={game.gameId+':'+height} defaultValue={height}
        onKeyDown={e => {if(e.key === 'Enter') e.currentTarget.blur()}}
        onBlur={e => {
          const value = e.currentTarget.valueAsNumber
          if (e.currentTarget.validity.valid && value > 0) s.chooseGame(game, value)
          else e.currentTarget.value = String(height)
        }}/> px
      <button disabled={s.sending || height === suggested(d,game)} title="게임에 맞춘 높이 쓰기"
        onClick={()=>s.chooseGame(game,suggested(d,game))}>추천 {suggested(d,game)}</button>
    </label>}
  </div>
}
