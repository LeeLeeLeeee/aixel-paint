import { propHeight } from '../core/resize'
import { NewArt, useRequestText } from './NewArt'
import { History } from './History'
import { useState, useRef } from 'react'
import { decode, message } from './session'
import { Picture } from './Draw'
import { firstSentence, type Book, type Profile } from '../shared/model'
import { Running } from './Running'
type Draft = { bytes: Uint8Array; picture: HTMLCanvasElement }
export function Start({
  character,
  draftKey,
  works,
  height,
  autoHeight,
  resize,
  maxHeight,
  create,
  game,
  busy,
  wait
}: {
  draftKey: string
  works: Book['works']
  height: number
  autoHeight: boolean
  maxHeight: number
  resize: (height: number) => void
  character: boolean
  busy: boolean
  wait: (v: boolean) => void
  create: (name: string, c: HTMLCanvasElement, bytes: Uint8Array, draftHeight: number) => void
  game?: Profile
}) {
  const [description, write] = useRequestText(draftKey, ''),
    [title, name] = useState('')
  const [drawings, set] = useState<Draft[]>([]),
    [active, pick] = useState(0)
  const results = useRef<HTMLDivElement>(null)
  const [error, fail] = useState('')
  const [validHeight, validate] = useState(true)
  const quarter = game?.camera === 'quarter'
  const top = character && (quarter || game?.camera === 'top-down')
  async function draw() {
    wait(true)
    requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'nearest' }))
    fail('')
    set([])
    pick(0)
    name(description.trim())
    const pending: Promise<Draft | null>[] = []
    function receive(bytes: Uint8Array) {
      pending.push(decode(bytes).then(picture => ({ bytes, picture }), () => null))
      void Promise.all(pending).then(items => set(items.filter(d => d !== null)))
    }
    try {
      const view = game?.camera || game?.view || 'side'
      const bytes = await window.studio.generate(
        top
          ? { turn: { quarter }, outputHeight: height, text: description.trim() }
          : { character, outputHeight: height, text: view + ' view. ' + description.trim() },
        top ? undefined : receive
      )
      bytes.slice(pending.length).forEach(receive)
      if (!(await Promise.all(pending)).some(Boolean)) throw Error('받은 그림을 열 수 없습니다.')
    } catch (e) {
      fail(message(e))
    } finally {
      await Promise.all(pending)
      wait(false)
    }
  }
  async function show(bytes: Uint8Array[], caption: string) {
    const drafts = await Promise.allSettled(
      bytes.map(async (bytes) => ({ bytes, picture: await decode(bytes) }))
    )
    const valid = drafts.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : []))
    if (!valid.length) throw Error('받은 그림을 열 수 없습니다.')
    name(caption)
    pick(0)
    set(valid)
    requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'nearest' }))
  }
  const current = drawings[active]
  const fit = current && !character ? propHeight(current.picture, height, game?.tileSize?.width ?? 64) : height
  const outputHeight = autoHeight ? fit : height
  return (
    <>
      <NewArt game={game} works={works} label={character ? '캐릭터' : '소품'} busy={busy}
        height={height} maxHeight={maxHeight} resize={resize} validate={validate} top={top}>
        <div className="row">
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
          <textarea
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
            <>
              <Running />
              <button onClick={() => window.studio.newWindow()}>새 창에서 다른 그림 그리기</button>
            </>
          ) : (
            <button className="primary" disabled={!validHeight || !description.trim()} onClick={draw}>
              {error ? '다시 그리기' : top ? '네 방향 서기 그리기' : '시안 세 장 그리기'}
            </button>
          )}
        </div>
      </NewArt>
      {error && <p role="alert">{error}</p>}
      {busy && !top && <div className="draftStatus" role="status">시안 {drawings.length} / 3장 도착{current && ' · 멈춰도 받은 그림은 고를 수 있습니다.'}</div>}
      {(busy || current) && (
        <div ref={results} className="drafts">
          {(top ? [0] : [0, 1, 2]).map((i) => {
            const d = drawings[i]
            return (
              <button
                key={i}
                disabled={!d}
                aria-pressed={!!d && active === i}
                onClick={() => pick(i)}
              >
                <strong>{String.fromCharCode(65 + i)}</strong>
                {d ? (
                  <Picture
                    source={d.picture}
                    height={Math.min(640, (640 * d.picture.height) / d.picture.width)}
                  />
                ) : (
                  busy ? '그리는 중…' : '도착하지 않음'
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
          {fit < height && (autoHeight
            ? <span>폭 8칸에 맞춰 높이 {fit}px로 보냅니다.</span>
            : <button disabled={!validHeight} onClick={() => resize(fit)}>폭 8칸에 맞추기 · 높이 {fit}px</button>)}
          {!top && drawings.length < 3 && <span>세 장 중 {drawings.length}장만 도착했습니다.</span>}
          <i />
          <button className="primary" disabled={!validHeight} onClick={() => create(firstSentence(title), current.picture, current.bytes, outputHeight)}>
            {top ? '네 방향으로 나누기' : '기준 그림으로 고르기'} →
          </button>
        </div>
      )}
    </>
  )
}
