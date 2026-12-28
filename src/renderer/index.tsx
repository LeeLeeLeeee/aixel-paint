import { clearDraftHaze } from '../core/pixels'
import { Start } from './Start'
import { useState, useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { appName, type Book } from '../shared/model'
import { Session, decode, message, canvas, png } from './session'
import { Check } from './Check'
import { Draw, Icon, Picture } from './Draw'
import './style.css'

const api = window.studio
function Home({ start }: { start: (s: Session) => void }) {
  useEffect(() => api.onClose(() => api.close()), [])
  const [book, set] = useState<Book | null>(null),
    [error, fail] = useState(''),
    [game, choose] = useState('')
  const [busy, wait] = useState(false),
    [drawing, mark] = useState(false)
  async function run(action: () => Promise<void>) {
    wait(true)
    fail('')
    try {
      await action()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  function library(a: Parameters<typeof api.library>[0]) {
    void run(async () => {
      const b = await api.library(a)
      if (b) {
        set(b)
        choose(b.games[0]?.gameId ?? '')
      }
    })
  }
  useEffect(() => library('current'), [])
  const target = book?.games.find((p) => p.gameId === game)
  function create(name: string, c: HTMLCanvasElement, bytes?: Uint8Array, draft = false) {
    const s = Session.create(name, c, target, bytes)
    if (draft) {
      const copy = canvas(c.width, c.height, c)
      const ctx = copy.getContext('2d')!
      const image = ctx.getImageData(0, 0, c.width, c.height)
      if (clearDraftHaze(image.data, c.width)) {
        ctx.putImageData(image, 0, 0)
        s.edit(copy)
      }
    }
    start(s)
    s.changed()
  }
  return (
    <main>
      <header>
        <strong>{appName}</strong>
        <span>{book?.name}</span>
        <i />
        <button disabled={drawing} onClick={() => library('create')}>
          새 보관함
        </button>
        <button disabled={drawing} onClick={() => library('open')}>
          보관함 열기
        </button>
        <button onClick={() => api.newWindow()}>새 창</button>
      </header>
      <fieldset disabled={busy}>
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <h1>{book ? '어떤 소품을 그릴까요?' : '그림을 둘 보관함을 골라 주세요'}</h1>
          <i />
          {!book && <small>빈 폴더에 새 보관함을 만들거나 기존 2D 그림 보관함을 엽니다.</small>}
          {book && (
            <>
              <label className="file" inert={drawing}>
                PNG 열기
                <input
                  type="file"
                  accept="image/png"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file)
                      void run(async () => {
                        const bytes = new Uint8Array(await file.arrayBuffer())
                        if (new DataView(bytes.buffer).getUint32(0) !== 0x89504e47)
                          throw Error('PNG 파일을 골라 주세요.')
                        create(
                          file.name.replace(/\.png$/i, '').trim() || '새 그림',
                          await decode(bytes),
                          bytes
                        )
                      })
                  }}
                />
              </label>
              <button disabled={drawing} onClick={() => create('새 그림', canvas(1152, 1152))}>
                빈 그림
              </button>
              <select disabled={drawing} value={game} onChange={(e) => choose(e.target.value)}>
                <option value="">기본 1920 × 1080</option>
                {book.games.map((g) => (
                  <option value={g.gameId} key={g.gameId}>
                    {g.name || g.folderName || g.gameId}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        {book && (
          <>
            <Start key={book.name} create={create} game={target} busy={drawing} wait={mark} />
            {!!book.works.length && <h2>내 그림</h2>}
            <div className="cards" inert={drawing}>
              {book.works.map((w) => (
                <button key={w.id} onClick={() => run(async () => start(await Session.open(w.id)))}>
                  {w.thumbnail && <Thumb bytes={w.thumbnail} />}
                  {w.name}
                </button>
              ))}
            </div>
          </>
        )}
      </fieldset>
    </main>
  )
}
function Thumb({ bytes }: { bytes: Uint8Array }) {
  const [c, set] = useState<HTMLCanvasElement>()
  useEffect(() => {
    void decode(bytes)
      .then(set)
      .catch(() => set(undefined))
  }, [bytes])
  return c ? <Picture source={c} /> : null
}
function Editor({ s, back }: { s: Session; back: () => void }) {
  useSyncExternalStore(s.subscribe, s.get)
  const [busy, set] = useState(false)
  const [check, tab] = useState(false),
    [pending, hold] = useState(false)
  const doc = s.doc
  async function leave(close = false) {
    set(true)
    try {
      await s.flush()
      await api.leave()
      if (close) api.close()
      else back()
    } catch {
      set(false)
    }
  }
  async function takeOut() {
    const url = URL.createObjectURL(new Blob([new Uint8Array(await png(s.picture))], { type: 'image/png' }))
    const a = document.createElement('a')
    a.href = url
    a.download = (doc.name.trim() || '새 그림').replace(/[/:\\]/g, '_') + '.png'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
  useEffect(() => api.onClose(() => void leave(true)))
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !(e.metaKey || e.ctrlKey) ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault()
        s.undo(e.shiftKey)
      }
      if (e.key === 's') {
        e.preventDefault()
        void s.flush().catch(() => {})
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [s])
  return (
    <main inert={busy}>
      <header>
        <button disabled={pending} title="내 그림" onClick={() => leave()}>
          <Icon name="back" />
        </button>
        <Picture source={s.picture} />
        <input
          aria-label="그림 이름"
          value={doc.name}
          onBlur={() => {
            if (!doc.name.trim()) {
              doc.name = '새 그림'
              s.changed()
            }
          }}
          maxLength={80}
          onChange={(e) => {
            doc.name = e.target.value
            s.changed()
          }}
        />
        <i />
        <button className={!check ? 'active' : ''} onClick={() => tab(false)}>
          그리기
        </button>
        <button className={check ? 'active' : ''} disabled={pending} onClick={() => tab(true)}>
          게임에서 보기
        </button>
        <i />
        <button title="되돌리기" disabled={!s.past.length} onClick={() => s.undo()}>
          <Icon name="undo" />
        </button>
        <button title="다시 실행" disabled={!s.future.length} onClick={() => s.undo(true)}>
          <Icon name="redo" />
        </button>
        <span>{s.status}</span>
        {!check && (
          <button className="primary" disabled={pending} onClick={() => tab(true)}>
            확정 전 보기
          </button>
        )}
      </header>
      {s.error && (
        <div role="alert">
          {s.error} <button onClick={() => void s.flush().catch(() => {})}>다시 저장</button>{' '}
          <button onClick={() => void takeOut()}>PNG로 꺼내기</button>{' '}
          <button
            onClick={() => {
              if (!confirm('저장하지 못한 그림은 사라집니다. 나갈까요?')) return
              s.discard()
              void api.leave().then(back)
            }}
          >
            저장하지 않고 나가기
          </button>
        </div>
      )}
      {check ? <Check s={s} onBusy={set} /> : <Draw s={s} onBusy={hold} />}
    </main>
  )
}
function App() {
  const [s, set] = useState<Session>()
  return s ? <Editor s={s} back={() => set(undefined)} /> : <Home start={set} />
}
createRoot(document.getElementById('root')!).render(<App />)
