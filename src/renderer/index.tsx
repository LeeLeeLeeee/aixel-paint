import { gameLabel } from '../core/receiver'
import { Recipient } from './Recipient'
import { confirmHeights } from './heightCheck'
import { BackgroundNotice } from './BackgroundNotice'
import { Turn } from './Turn'
import { newTurn } from './turnSheet'
import { UiKit, newUi } from './UiKit'
import { pixels } from './uiScene'
import { matchTail, tailGap, tailOverlap, tailShowsThrough } from '../core/ui'
import { piece } from '../shared/ui'
import { NewStage, Stage } from './Stage'
import { Background, landscape } from './Background'
import { Motion } from './Motion'
import { clearDraftHaze } from '../core/pixels'
import { characterHeight, initialPropHeight } from '../core/resize'
import { Start } from './Start'
import { useState, useEffect, useRef, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { appName, motionKey, readyMotions, motionNames, isStageEffect, stageNames, type StageKind, type Book } from '../shared/model'
import { Session, decode, message, canvas, png } from './session'
import { Check } from './Check'
import { ToolIcon as Icon } from './common/ToolIcon'
import { Draw, Picture } from './Draw'
import './common/theme.css'
import './style.css'
import './editor.css'

const api = window.studio
const logo = new URL('./icon.png', import.meta.url).href
function Brand() {
  return (
    <strong className="brand">
      <img src={logo} alt="" width={22} height={22} />
      {appName}
    </strong>
  )
}
function Home({ open }: { open: (s: Session, works: Book['works']) => void }) {
  useEffect(() => api.onClose(() => api.close()), [])
  const [book, set] = useState<Book | null>(null),
    [error, fail] = useState(''),
    [game, choose] = useState('')
  const gallery = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(true)
  const [customHeight, resize] = useState<number>()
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
        const draft = [...b.games.map(g => g.gameId), ''].find(id =>
          sessionStorage.getItem(JSON.stringify([b.libraryId, id, '캐릭터']))?.trim())
        expand(!b.works.length || draft !== undefined)
        resize(undefined)
        kind(draft !== undefined)
        pick(undefined)
        choose(draft ?? b.games[0]?.gameId ?? '')
      }
    })
  }
  useEffect(() => library('current'), [])
  const [stage, pick] = useState<StageKind>()
  const [character, kind] = useState(false)
  const target = book?.games.find((p) => p.gameId === game)
  const top = character && (target?.camera === 'top-down' || target?.camera === 'quarter')
  const maxHeight = Math.min(top ? 900 : 4096, target?.screenHeight ?? 1080)
  const height = customHeight ?? (character
    ? characterHeight(target?.referenceHeight, top, maxHeight)
    : initialPropHeight(target?.referenceHeight, maxHeight))
  const label = stage ? (isStageEffect(stage) ? '이펙트' : stageNames[stage]) : character ? '캐릭터' : '소품'
  const draftKey = JSON.stringify([book?.libraryId, game, stage ?? label])
  useEffect(() => {
    if (sessionStorage.getItem(draftKey)?.trim()) expand(true)
  }, [book, draftKey])
  useEffect(() => {
    if (!book || busy || drawing) return
    let active = true
    const refresh = async () => {
      try {
        const games = await api.games()
        if (!active || JSON.stringify(book.games) === JSON.stringify(games)) return
        set({ ...book, games })
        // Changing the game remounts the request form. Leave drafts and explicit choices alone.
        if (!book.games.length && games.length === 1 && !stage && customHeight === undefined &&
            !sessionStorage.getItem(draftKey)) choose(games[0].gameId)
        else if (game && !games.some(g => g.gameId === game)) {
          const text = sessionStorage.getItem(draftKey)
          const next = JSON.stringify([book.libraryId, '', stage ?? label])
          if (text && !sessionStorage.getItem(next)) sessionStorage.setItem(next, text)
          choose('')
        }
      } catch (e) {
        if (active) fail(message(e))
      }
    }
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [book, busy, drawing, draftKey, stage, label, game, customHeight])
  const works = book?.works.filter(w => w.kind && w.kind !== 'ui' && w.gameId === target?.gameId) ?? []
  function selectKind(isCharacter: boolean, next?: StageKind) {
    if (character !== isCharacter || stage !== next) resize(undefined)
    pick(next)
    kind(isCharacter)
    expand(true)
    gallery.current?.scrollTo(0, 0)
  }
  const start = (s: Session) => open(s, book?.works ?? [])
  function create(name: string, c: HTMLCanvasElement, bytes?: Uint8Array, draftHeight?: number) {
    if (top && target) {
      try {
        const turn = newTurn(name, c, target, height)
        sessionStorage.removeItem(draftKey)
        start(turn)
        turn.changed()
      } catch (e) {
        fail(message(e))
      }
      return
    }
    const s = Session.create(name, c, target, bytes)
    if (character) s.doc.kind = 'character'
    if (character || customHeight !== undefined || draftHeight !== undefined) {
      const outputHeight = draftHeight ?? height
      const width = Math.max(1, Math.round((c.width * outputHeight) / c.height))
      if (width > 4096) return fail('가로가 4096px을 넘습니다. 보낼 높이를 줄여 주세요.')
      s.doc.outputHeight = outputHeight
      s.doc.outputWidth = width
    }
    if (draftHeight !== undefined) {
      sessionStorage.removeItem(draftKey)
      const copy = canvas(c.width, c.height, c)
      const ctx = copy.getContext('2d')!
      const image = ctx.getImageData(0, 0, c.width, c.height)
      if (clearDraftHaze(image.data, c.width)) {
        ctx.putImageData(image, 0, 0)
        s.edit(copy)
      }
    }
    start(s)
    if (bytes) s.changed()
  }
  const libraries = (
    <>
      <button disabled={drawing} onClick={() => library('open')}>보관함 열기</button>
      <button disabled={drawing} onClick={() => library('create')}>새 보관함</button>
    </>
  )
  return (
    <main>
      <header>
        <Brand />
        <span>{book?.name}</span>
        <i />
        {book && libraries}
        <button onClick={() => api.newWindow()}>새 창</button>
      </header>
      <fieldset disabled={busy} className={book ? 'library' : 'welcome'}>
        {error && <p role="alert">{error}</p>}
        <div className={book ? 'rail' : undefined}>
          {book ? (
            <>
              <button
                disabled={drawing}
                className={!stage && !character ? 'active' : ''}
                onClick={() => selectKind(false)}
              >
                <Icon name="blocks" />
                소품
              </button>
              <button
                disabled={
                  drawing || (target?.view === 'top' && target.camera !== 'top-down' && target.camera !== 'quarter')
                }
                title="옆모습, 탑다운, 쿼터뷰 게임에서 쓸 수 있습니다"
                className={character ? 'active' : ''}
                onClick={() => selectKind(true)}
              >
                <Icon name="person" />
                캐릭터
              </button>
              <button
                disabled={drawing || target?.view === 'top'}
                onClick={() => run(async () => start(landscape(target)))}
              >
                <Icon name="image" />
                배경
              </button>
              {(['platform', 'item', 'spark'] as const).map((k) => (
                <button
                  key={k}
                  disabled={drawing || (k === 'platform' && target?.view === 'top')}
                  className={stage === k || (k === 'spark' && stage && isStageEffect(stage)) ? 'active' : ''}
                  onClick={() => selectKind(false, k)}
                >
                  <Icon name={k === 'spark' ? 'wand' : k === 'platform' ? 'base' : 'shape'} />
                  {k === 'spark' ? '이펙트' : stageNames[k]}
                </button>
              ))}
              <button disabled={drawing} onClick={() => run(async () => start(newUi(target)))}>
                <Icon name="grid" />
                게임 UI 한 벌
              </button>
            </>
          ) : (
            <>
              <h1>그림을 둘 보관함을 골라 주세요</h1>
              <div className="row">{libraries}</div>
              <small>빈 폴더에 새 보관함을 만들거나 기존 2D 그림 보관함을 엽니다.</small>
            </>
          )}
        </div>
        <div className="gallery" ref={gallery}>
          <div className="row">
            {book && <button className={expanded ? 'fold' : 'fold primary'} disabled={drawing} aria-label={'새 ' + label + (expanded ? ' 접기' : ' 만들기')} aria-expanded={expanded} onClick={() => expand(!expanded)}>
              {expanded ? '▾' : <Icon name="plus" size={16} />} 새 {label} {expanded ? '접기' : '만들기'}
            </button>}
            <i />
            {book && (
              <>
                {!stage && !(character && (target?.camera === 'top-down' || target?.camera === 'quarter')) && (
                  <>
                    <label className="file" inert={drawing}>
                      <Icon name="image" />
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
                              create(file.name.replace(/\.png$/i, '').trim() || '새 그림', await decode(bytes), bytes)
                            })
                        }}
                      />
                    </label>
                    <button disabled={drawing} onClick={() => create('새 그림', canvas(1152, 1152))}>
                      <Icon name="plus" />빈 그림
                    </button>
                  </>
                )}
                <select
                  disabled={drawing}
                  value={game}
                  onChange={(e) => {
                    resize(undefined)
                    choose(e.target.value)
                    if (book.games.find((g) => g.gameId === e.target.value)?.view === 'top') {
                      kind(false)
                      if (stage === 'platform') pick(undefined)
                    }
                  }}
                >
                  <option value="">기본 1920 × 1080</option>
                  {book.games.map((g) => (
                    <option value={g.gameId} key={g.gameId}>
                      {gameLabel(g, book.games)}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
          {book && (
            <>
              <div hidden={!expanded}>
                {stage ? (
                  <NewStage
                    key={draftKey}
                    draftKey={draftKey}
                    kind={stage}
                    pick={pick}
                    game={target}
                    works={works}
                    start={start}
                    busy={drawing}
                    wait={mark}
                  />
                ) : (
                  <Start
                    key={draftKey}
                    draftKey={draftKey}
                    works={works}
                    height={height}
                    autoHeight={customHeight === undefined}
                    resize={resize}
                    maxHeight={maxHeight}
                    character={character}
                    create={create}
                    game={target}
                    busy={drawing}
                    wait={mark}
                  />
                )}
              </div>
              {!!book.works.length && <h2>내 그림 <small>{book.works.length}</small></h2>}
              <div className="cards" inert={drawing}>
                {book.works.map((w) => (
                  <button title={w.name} key={w.id} onClick={() => run(async () => start(await Session.open(w.id)))}>
                    <Thumb work={w} />
                    <span>{w.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </fieldset>
    </main>
  )
}
const workIcons = { prop: 'blocks', character: 'person', background: 'image', stage: 'base', ui: 'grid' } as const
function Thumb({ work }: { work: Book['works'][number] }) {
  const [image, set] = useState<HTMLCanvasElement>()
  useEffect(() => {
    if (!work.thumbnail) return
    void decode(work.thumbnail)
      .then((c) => {
        const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        if (pixels.some((v, i) => i % 4 === 3 && v)) set(c)
      })
      .catch(() => set(undefined))
  }, [work.thumbnail])
  return image ? <Picture source={image} /> : <Icon name={workIcons[work.kind ?? 'prop']} size={40} />
}
function Editor({ s, back, works }: { works: Book['works']; s: Session; back: () => void }) {
  useSyncExternalStore(s.subscribe, s.get)
  const [busy, set] = useState(false)
  const [sendSlot, setSendSlot] = useState<HTMLDivElement | null>(null)
  const [eraseAt, focus] = useState<[number, number]>()
  const [page, tab] = useState(s.doc.turn ? 'turn' : s.doc.ui ? 'ui' : s.doc.stage ? 'stage' : 'draw'),
    [pending, hold] = useState(false)
  useEffect(() => {
    let active = true
    const refresh = () => api.games().then(games => {
      if (active) s.setGames(games)
    }).catch(e => { if (active) { s.error = message(e); s.notify() } })
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [s])
  const doc = s.doc
  const check = page === 'check'
  const sent = s.sent?.revision === doc.revision && s.status === '저장됨'
  function confirmParts() {
    const { bubble, 'bubble-tail': tail } = doc.ui!.parts
    if (!bubble || !tail) return false
    const body = pixels(s.image(bubble.image)!)
    const tip = pixels(s.image(tail.image)!)
    const overlap = tailOverlap(body)
    const warning =
      tailGap(body, tip, overlap) > 0
        ? '말풍선 꼬리가 몸통에서 떨어져 있습니다.'
        : tailShowsThrough(body, tip, overlap)
          ? '말풍선과 꼬리가 만나는 곳에 선이나 빈틈이 보일 수 있습니다.'
          : ''
    const help =
      warning && tailShowsThrough(body, matchTail(body, tip, overlap), overlap)
        ? ' 꼬리나 말풍선을 다시 부탁해 주세요.'
        : ' 「꼬리 색과 이음 맞추기」로 고칠 수 있습니다.'
    return !warning || confirm(warning + help + ' 그대로 보낼까요?')
  }
  async function send(only?: string) {
    if (doc.turn) {
      const { names, omitted, ready } = readyMotions(doc.turn, a => a.frames.every(f => {
        const c = s.image(f.image)!
        return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 2)
      }))
      const missing = [...omitted].filter(([key]) => !only || only === key)
        .map(([key, n]) => names.get(key) + ' ' + n + '/4').join(', ')
      if (!ready || (only && omitted.has(only))) return alert('빈 컷이나 빠진 방향을 채워 주세요. ' + missing)
      if (missing && !confirm('이번에 빠지는 동작 · ' + missing + '\n‘게임에서도 빼기’를 고른 공격 외에는 이전 판의 공격을 남깁니다. 그대로 보낼까요?')) return
      const turn = doc.turn.map(v => ({
        ...v,
        motions: v.motions.filter(m => (!only || motionKey(m) === only) && !omitted.has(motionKey(m)))
      }))
      if (!confirmHeights(s, doc.motions, turn)) return
    }
    if (doc.ui && !confirmParts()) return
    set(true)
    try {
      await s.flush()
      await s.send(only)
      s.notify()
    } catch (e) {
      alert(message(e))
    } finally {
      set(false)
    }
  }
  async function leave(close = false) {
    if (s.unapplied && !confirm('옮기거나 붙인 부분을 아직 적용하지 않았습니다. 버리고 닫을까요?')) return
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
  function preview() {
    if (doc.kind === 'character' && !s.motion) {
      const first = doc.motions.find(m => m.frames.length)
      if (!first) return tab('motion')
      s.choose(first.kind, first.kind === 'attack' ? first.id : undefined)
    }
    tab('check')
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
      // Opacity sliders and check boxes keep the focus, but only text fields have their own undo.
      if (!(e.metaKey || e.ctrlKey) || (e.target instanceof HTMLElement && e.target.matches('textarea,input:not([type=range],[type=checkbox])')))
        return
      if (!pending && e.key.toLowerCase() === 'z') {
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
  }, [s, pending])
  return (
    <main inert={busy}>
      <header className="editorHead" inert={(!!doc.stage || !!doc.ui || !!doc.turn) && pending}>
        <Brand />
        <button disabled={pending} title="내 그림" onClick={() => leave()}>
          <Icon name="back" />
          보관함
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
        <div className="tabs">
          {doc.ui ? (
            <>
              <button
                disabled={!s.selectedPiece}
                className={page === 'draw' ? 'active' : ''}
                onClick={() => tab('draw')}
              >
                그리기
              </button>
              <button className={page === 'ui' ? 'active' : ''} onClick={() => tab('ui')}>
                한 벌 맞추기
              </button>
              <button className={page === 'preview' ? 'active' : ''} onClick={() => tab('preview')}>
                게임 보기
              </button>
            </>
          ) : doc.turn ? (
            <>
              <button
                disabled={s.view?.flip}
                className={page === 'draw' ? 'active' : ''}
                onClick={() => {
                  focus(undefined)
                  tab('draw')
                }}
              >
                그리기
              </button>
              <button
                className={page === 'turn' ? 'active' : ''}
                onClick={() => {
                  s.select(-1)
                  tab('turn')
                }}
              >
                서기
              </button>
              {(['walk', 'attack', 'hit', 'defeat'] as const)
                .filter((kind) => doc.game?.camera !== 'quarter' || kind === 'walk' || kind === 'attack')
                .map((kind) => (
                  <button
                    key={kind}
                    className={page === 'move' && s.active === kind ? 'active' : ''}
                    onClick={() => {
                      if (s.active !== kind || s.selected < 0) {
                        s.choose(kind)
                        if (s.motion?.kind === 'attack') s.select(s.motion.strike)
                      }
                      tab('move')
                    }}
                  >
                    {motionNames[kind]}
                  </button>
                ))}
            </>
          ) : doc.stage ? (
            <>
              <strong>{isStageEffect(doc.stage.kind) ? '이펙트' : stageNames[doc.stage.kind]}</strong>
              {page === 'draw' && (
                <button className="open-settings" onClick={() => tab('stage')}>
                  게임 보기
                </button>
              )}
            </>
          ) : doc.scene ? (
            <strong>배경 그리기</strong>
          ) : (
            <>
              <button
                disabled={pending}
                className={page === 'draw' ? 'active' : ''}
                onClick={() => {
                  s.select(-1)
                  tab('draw')
                }}
              >
                그리기
              </button>
              {doc.kind === 'character' && (
                <button
                  disabled={pending}
                  className={page === 'motion' ? 'active' : ''}
                  onClick={() => {
                    if (s.selected < 0 && s.motion) s.select(s.active === 'jump' ? 2 : 0)
                    tab('motion')
                  }}
                >
                  동작
                </button>
              )}
              <button
                className={check ? 'active' : ''}
                disabled={pending || (doc.kind === 'character' && !doc.motions.some(m => m.frames.length))}
                onClick={() => preview()}
              >
                게임 보기
              </button>
            </>
          )}
        </div>
        <i />
        <span>{s.doc.revision || s.status !== '저장됨' ? s.status : '수정 전'}</span>
        <button title="되돌리기" disabled={pending || !s.past.length} onClick={() => s.undo()}>
          <Icon name="undo" />
        </button>
        <button title="다시 하기" disabled={pending || !s.future.length} onClick={() => s.undo(true)}>
          <Icon name="redo" />
        </button>
        {doc.ui && <Recipient s={s} />}
        <div ref={setSendSlot} />
        {(doc.ui || doc.turn) && (
          <button
            className="primary"
            disabled={
              pending ||
              sent ||
              (doc.turn ? !readyMotions(doc.turn).ready : piece.options.some((k) => !doc.ui?.parts[k]))
            }
            title={doc.turn && !readyMotions(doc.turn).ready ? '네 방향을 모두 그린 동작이 필요합니다' : undefined}
            onClick={() => send()}
          >
            {sent ? s.sent?.version + '판 보냄' : s.sent ? '다시 보내기' : '게임에 보내기'}
          </button>
        )}
        {!doc.turn && !doc.ui && !doc.stage && !doc.scene && !check && (
          <button className="open-settings" disabled={pending} onClick={() => preview()}>
            {doc.kind === 'character' && !doc.motions.some(m => m.frames.length) ? '동작 만들기' : <><Icon name="gear" />보내기 설정</>}
          </button>
        )}
      </header>
      {doc.kind === 'character' && (
        <BackgroundNotice s={s} pending={pending} open={() => { focus(undefined); tab('draw') }} />
      )}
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
      {doc.ui ? (
        <>
          <div style={{ display: page === 'draw' && s.selectedPiece ? 'none' : 'contents' }}>
            <UiKit s={s} works={works} preview={page === 'preview'} edit={() => tab('draw')} hold={hold} />
          </div>
          {page === 'draw' && s.selectedPiece && <Draw key={s.cut} s={s} onBusy={hold} />}
        </>
      ) : doc.turn && page !== 'draw' ? (
        <Turn send={send} key={page + s.active} s={s} moving={page === 'move'} hold={hold} tab={tab} focus={focus} />
      ) : doc.stage && page !== 'draw' ? (
        <Stage
          slot={sendSlot}
          works={works.filter((w) => w.kind && w.kind !== 'ui' && w.gameId === doc.game?.gameId && w.id !== doc.id)}
          s={s}
          edit={() => tab('draw')}
          hold={hold}
        />
      ) : doc.scene ? (
        <Background actions={sendSlot} s={s} hold={hold} heroes={works.filter((w) => w.hero)} />
      ) : page === 'draw' ? (
        <Draw key={s.cut} s={s} onBusy={hold} eraseAt={eraseAt} />
      ) : doc.kind === 'character' ? (
        <Motion slot={sendSlot} s={s} check={check} hold={hold} />
      ) : (
        <Check slot={sendSlot} s={s} onBusy={set} />
      )}
    </main>
  )
}
function App() {
  const [s, set] = useState<Session>()
  const [works, show] = useState<Book['works']>([])
  return s ? (
    <Editor key={s.doc.id} works={works} s={s} back={() => set(undefined)} />
  ) : (
    <Home
      open={(s, works) => {
        show(works)
        set(s)
      }}
    />
  )
}
createRoot(document.getElementById('root')!).render(<App />)
