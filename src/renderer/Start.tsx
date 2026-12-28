import { useEffect, useState } from 'react'
import { decode, message } from './session'
import { Picture, Icon } from './Draw'
import type { Profile } from '../shared/model'
export function Running() {
  const [seconds, set] = useState(0)
  useEffect(() => {
    const start = Date.now(),
      id = setInterval(() => set(Math.floor((Date.now() - start) / 1000)), 500)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="row">
      <b>그리는 중 · {seconds}초</b>
      <button className="hot" onClick={() => window.studio.stop()}>
        멈추기
      </button>
    </div>
  )
}
type Draft = { bytes: Uint8Array; picture: HTMLCanvasElement }
export function Start({
  create,
  game,
  busy,
  wait
}: {
  busy: boolean
  wait: (v: boolean) => void
  create: (name: string, c: HTMLCanvasElement, bytes: Uint8Array) => void
  game?: Profile
}) {
  const [description, write] = useState(''),
    [title, name] = useState('')
  const [drawings, set] = useState<Draft[]>([]),
    [active, pick] = useState(0)
  const [error, fail] = useState('')
  async function draw() {
    wait(true)
    fail('')
    try {
      const view = game?.camera || game?.view || 'side'
      const bytes = await window.studio.generate({ text: view + ' view. ' + description.trim() })
      const drafts = await Promise.allSettled(
        bytes.map(async (bytes) => ({ bytes, picture: await decode(bytes) }))
      )
      const valid = drafts.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []))
      if (!valid.length) throw Error('받은 그림을 열 수 없습니다.')
      name(description.trim().slice(0, 80))
      pick(0)
      set(valid)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  const current = drawings[active]
  return (
    <>
      <div className="prompt">
        <Icon name="spark" />
        <input
          placeholder="예) 참나무 잎과 빨간 지붕이 달린 도토리 우체통"
          aria-label="그릴 소품"
          maxLength={1100}
          value={description}
          disabled={busy}
          onChange={(e) => write(e.target.value)}
        />
        {busy ? (
          <Running />
        ) : (
          <button className="primary" disabled={!description.trim()} onClick={draw}>
            {error ? '다시 그리기' : '시안 세 장 그리기'}
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {(busy || current) && (
        <div className="drafts">
          {[0, 1, 2].map((i) => {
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
          <b>{String.fromCharCode(65 + active)} 선택</b>
          {current.picture.width} × {current.picture.height} px
          {drawings.length < 3 && <span>세 장 중 {drawings.length}장만 도착했습니다.</span>}
          <i />
          <button className="primary" onClick={() => create(title, current.picture, current.bytes)}>
            기준 그림으로 고르기 →
          </button>
        </div>
      )}
    </>
  )
}
