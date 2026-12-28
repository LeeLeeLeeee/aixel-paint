import { ToolIcon } from './common/ToolIcon'
import { History } from './History'
import { useState } from 'react'
import { decode, message } from './session'
import { Picture } from './Draw'
import type { Profile } from '../shared/model'
import { Running } from './Running'
type Draft = { bytes: Uint8Array; picture: HTMLCanvasElement }
export function Start({
  character,
  create,
  game,
  busy,
  wait
}: {
  character: boolean
  busy: boolean
  wait: (v: boolean) => void
  create: (name: string, c: HTMLCanvasElement, bytes: Uint8Array, draft: boolean) => void
  game?: Profile
}) {
  const [description, write] = useState(''),
    [title, name] = useState('')
  const [drawings, set] = useState<Draft[]>([]),
    [active, pick] = useState(0)
  const [error, fail] = useState('')
  const quarter = game?.camera === 'quarter'
  const top = character && (quarter || game?.camera === 'top-down')
  async function draw() {
    wait(true)
    fail('')
    try {
      const view = game?.camera || game?.view || 'side'
      const bytes = await window.studio.generate(top ? {turn:{quarter},text:description.trim()} : { character, text: view + ' view. ' + description.trim() })
      await show(bytes, description.trim())
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  async function show(bytes: Uint8Array[], caption: string) {
    const drafts = await Promise.allSettled(
      bytes.map(async (bytes) => ({ bytes, picture: await decode(bytes) }))
    )
    const valid = drafts.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []))
    if (!valid.length) throw Error('받은 그림을 열 수 없습니다.')
    name(caption.slice(0, 80))
    pick(0)
    set(valid)
  }
  const current = drawings[active]
  return (
    <>
      <div className="row" style={{ margin: '12px 0 16px', height: 36 }}>
        <h3>{character ? '캐릭터' : '소품'} 부탁</h3>
        <i />
        <History
          quarter={quarter && top}
          kind={top ? 'turn' : character ? 'character' : 'prop'}
          busy={busy}
          fail={fail}
          load={async (m, data) => {
            const title = m.text.replace(/^.*? view[.] /, '')
            write(title)
            fail('')
            await show(data.pictures, title)
          }}
        />
      </div>
      <div className="prompt">
        <ToolIcon name="wand" />
        <input
          placeholder={
            character
              ? '예) 빨간 베레모를 쓴 다람쥐 우편배달부'
              : '예) 참나무 잎과 빨간 지붕이 달린 도토리 우체통'
          }
          aria-label={character ? '그릴 캐릭터' : '그릴 소품'}
          maxLength={1100}
          value={description}
          disabled={busy}
          onChange={(e) => write(e.target.value)}
        />
        {busy ? (
          <Running />
        ) : (
          <button className="primary" disabled={!description.trim()} onClick={draw}>
            {error ? '다시 그리기' : top ? '네 방향 서기 그리기' : '시안 세 장 그리기'}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {(busy || current) && (
        <div className="drafts">
          {(top ? [0] : [0, 1, 2]).map((i) => {
            const d = drawings[i]
            return (
              <button
                key={i}
                disabled={busy || !d}
                aria-pressed={!busy && !!d && active === i}
                onClick={() => pick(i)}
              >
                <strong>{String.fromCharCode(65 + i)}</strong>
                {busy ? (
                  '그리는 중…'
                ) : d ? (
                  <Picture
                    source={d.picture}
                    height={Math.min(640, (640 * d.picture.height) / d.picture.width)}
                  />
                ) : (
                  '도착하지 않음'
                )}
              </button>
            )
          })}
        </div>
      )}
      {current && !busy && (
        <div className="row decision">
          <b>{top ? '네 방향 서기' : String.fromCharCode(65 + active)+' 선택'}</b>
          {current.picture.width} × {current.picture.height} px
          {!top && drawings.length < 3 && <span>세 장 중 {drawings.length}장만 도착했습니다.</span>}
          <i />
          <button className="primary" onClick={() => create(title, current.picture, current.bytes, true)}>
            {top ? '네 방향으로 나누기' : '기준 그림으로 고르기'} →
          </button>
        </div>
      )}
    </>
  )
}
