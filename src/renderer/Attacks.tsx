import { useEffect, useRef, useState, type ReactNode } from 'react'
import { attackName, drawnView, viewMotion, motionName, type Attack } from '../shared/model'
import { attackTimes, paceOf, paces, type Pace } from '../core/pace'
import { Picture } from './Draw'
import type { Session } from './session'

export function addAttack(s: Session) {
  let n = 1
  while (s.attacks.some((m) => motionName(m) === '공격 ' + n)) n++
  const id = crypto.randomUUID()
  s.remember()
  const draft: Attack = { kind: 'attack', id, name: '공격 ' + n, scale: 100, planned: 6, strike: 3, frames: [] }
  if (s.doc.turn) {
    for (const v of s.doc.turn) v.motions.push({ ...draft, group: id, id: crypto.randomUUID() })
  } else s.doc.motions.push(draft)
  s.choose('attack', id)
  s.changed()
}

function discard(s: Session, ids: string[]) {
  for (const id of ids) {
    if (s.doc.stacks) delete s.doc.stacks[id]
    delete s.picked[id]
  }
  for (const m of s.allAttacks) if (m.start && ids.includes(m.start.cut)) delete m.start
}

const paceNames = { fast: '빠르게', normal: '보통', heavy: '묵직하게' }
function Rhythm({ times, strike, compare = false }: { times: number[]; strike: number; compare?: boolean }) {
  const total = times.reduce((a, b) => a + b)
  const prep = times.slice(0, strike).reduce((a, b) => a + b, 0)
  const hit = times[strike]
  const tail = total - prep - hit
  const detail = '준비 ' + prep + ' · 타격 ' + hit + ' · 거두기 ' + tail + ' ms'
  return (
    <span className="rhythm" title={detail} aria-label={detail}>
      <span style={{ width: compare ? (total / 780) * 100 + '%' : '100%' }}>
        <span style={{ flex: prep }} />
        <span style={{ flex: hit }} />
        <span style={{ flex: tail }} />
      </span>
      {total} ms
    </span>
  )
}

export function Attacks({ s, children, request, check = false }: { s: Session; children?: ReactNode; request?: ReactNode; check?: boolean }) {
  const [deleting, askDelete] = useState(false)
  const [removeFromGame, setRemoveFromGame] = useState(false)
  const [remove, setRemove] = useState<number[]>([])
  const [size, resize] = useState(0)
  const [replacement, replace] = useState('')
  const [error, fail] = useState('')
  const a = s.attack!
  const list = s.attacks
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' })
  }, [a.id])
  const count = a.planned ?? a.frames.length
  const [timing, toggleTiming] = useState(false)
  const times = a.planned ? attackTimes(count, a.strike, a.pace) : a.frames.map((f) => f.ms)
  const pace = paceOf(times, a.strike)
  function applyPace(key: Pace) {
    if (!pace && !confirm('직접 조절한 컷 길이를 ‘' + paceNames[key] + '’ 박자로 덮어쓸까요?')) return
    if (key !== pace)
      change(() => {
        if (a.planned) {
          a.pace = key
          return
        }
        const next = attackTimes(count, a.strike, key)
        a.frames.forEach((f, i) => {
          f.ms = next[i]
        })
      })
    toggleTiming(false)
  }
  const views = s.doc.turn
  const frameAt = (m: Attack, i: number) =>
    views && s.view ? viewMotion(drawnView(views, s.view), s.attackKey(m))?.frames[i] : m.frames[i]
  const progress = (m: Attack) => views?.filter(v => viewMotion(drawnView(views, v), s.attackKey(m))).length
  const choices = list.filter((m) => m !== a && m.frames.length && (!views || progress(m) === 4))
  const source = choices.find((m) => m.id === a.start?.motion)
  const group = s.attackSet(a)
  function change(run: () => void) {
    s.remember()
    run()
    if (a.start || a.frames.length !== 6) a.name ??= motionName(a)
    for (const m of group) {
      if (m === a) continue
      Object.assign(m, { name: a.name, strike: a.strike, pace: a.pace, start: a.start })
      if (m.planned) m.planned = a.planned ?? a.frames.length
      else m.frames.forEach((f, i) => { f.ms = a.frames[i].ms })
    }
    s.changed()
    fail('')
  }
  // A beat chosen as a whole follows the strike. Lengths set by hand stay on their cuts.
  function retime(run: () => void) {
    change(() => {
      run()
      if (a.planned || !pace) return
      const next = attackTimes(a.frames.length, a.strike, pace)
      a.frames.forEach((f, i) => {
        f.ms = next[i]
      })
    })
  }
  function resizeTo(n: number) {
    if (a.planned)
      return change(() => {
        a.planned = n
        a.strike = Math.min(a.strike, n - 1)
      })
    if (n < count) {
      setRemove([])
      replace('')
      resize(n)
      return
    }
    retime(() => {
      for (const m of group) {
        const last = m.frames[count - 1]
        if (!last) continue
        for (let i = count; i < n; i++) {
          const id = crypto.randomUUID()
          m.frames.push({ ...structuredClone(last), id })
          const layers = s.doc.stacks?.[last.id]
          if (layers && s.doc.stacks) s.doc.stacks[id] = layers.map((l) => ({ ...l, id: crypto.randomUUID() }))
        }
      }
      if (s.motion) s.selected = n - 1
    })
  }
  function shorten() {
    const target = remove.includes(a.strike) ? replacement : a.frames[a.strike].id
    retime(() => {
      for (const m of group) {
        if (m.planned) continue
        discard(s, remove.map((i) => m.frames[i].id))
        m.frames = m.frames.filter((_, i) => !remove.includes(i))
      }
      a.strike = a.frames.findIndex((f) => f.id === target)
      if (s.motion) s.selected = a.strike
      resize(0)
    })
  }
  function link(m?: Attack, cut = m?.frames.at(-1)) {
    change(() => {
      a.start = m && cut ? { motion: m.id, cut: cut.id } : undefined
      if (a.planned && m) a.scale = m.scale
    })
  }
  function deleteAttack() {
    s.remember()
    if (removeFromGame) s.doc.removedAttacks = [...(s.doc.removedAttacks ?? []), ...group.map(m => m.id)]
    discard(s, group.flatMap(m => m.frames.map(f => f.id)))
    for (const v of views ?? [s.doc]) v.motions = v.motions.filter(m => m.kind !== 'attack' || !group.includes(m))
    s.attackId = s.attacks.length ? s.attackKey(s.attacks[0]) : undefined
    s.selected = s.motion ? 0 : -1
    askDelete(false)
    s.changed()
  }
  const first = s.startingCut
  const thumb = (image?: string) => (image ? <Picture source={s.image(image)!} height={100} /> : <span>···</span>)
  return (
    <div className={s.view?.flip ? 'attacks mirror' : 'attacks'}>
      <h3>
        공격 {list.length}개<i />
        {!check && <button onClick={() => addAttack(s)}>＋ 공격 추가</button>}
      </h3>
      <div className="attackList">
        {list.map((m, i) => (
          <button
            key={m.id}
            ref={a === m ? current : null}
            aria-pressed={a === m}
            disabled={check && !m.frames.length}
            onClick={() => {
              s.choose('attack', s.attackKey(m))
              if (s.motion) s.select(m.strike)
            }}
          >
            <small>{views ? progress(m) + '/4' : String(i + 1).padStart(2, '0')}</small>
            {thumb(frameAt(m, m.strike)?.image)}
            <b>{motionName(m)}</b>
            <small>{m.planned ? '그리기 전' : m.frames.length + '컷 · ' + (m.strike + 1) + '번째 타격'}</small>
          </button>
        ))}
      </div>
      {children}
      {!check && (
        <>
          <div className="row attackFields">
            이름
            <input
              key={motionName(a)}
              aria-label="공격 이름"
              maxLength={24}
              defaultValue={motionName(a)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
              }}
              onBlur={(e) => {
                const name = e.target.value.trim().normalize('NFC')
                e.target.value = motionName(a)
                if (name === motionName(a)) return
                if (!attackName.safeParse(name).success)
                  return fail('한글, 영문, 숫자로 시작하는 다른 이름을 써 주세요.')
                if (list.some((m) => m !== a && motionName(m).toLowerCase() === name.toLowerCase()))
                  return fail('이미 쓴 이름입니다.')
                change(() => {
                  a.name = name
                })
              }}
            />
            <button title="공격 삭제" onClick={() => {
              setRemoveFromGame(false)
              askDelete(true)
            }}>삭제</button>
          </div>
          {deleting && (
            <dialog className="deleteAttack" ref={el => {
              if (el && !el.open) el.showModal()
            }} onCancel={() => askDelete(false)}>
              <h3>‘{motionName(a)}’{views && ' 네 방향'} 공격을 지울까요?</h3>
              {s.sent && <>
                <label className="row">
                  <input type="checkbox" checked={removeFromGame} onChange={e => setRemoveFromGame(e.target.checked)} />
                  다음에 보낼 때 게임에서도 빼기
                </label>
                <p>{removeFromGame
                  ? '다음 묶음에서 뺍니다. 게임에서 가져올 때 ‘게임에 남기기’와 ‘지우기’ 중 고릅니다. 지우면 이 공격을 쓰는 스킬의 그림이 없어질 수 있습니다.'
                  : '이미 보낸 공격은 묶음에 남습니다. 남긴 공격의 이름은 다시 쓸 수 없습니다.'}</p>
              </>}
              <div className="row">
                <i />
                <button onClick={() => askDelete(false)}>취소</button>
                <button className="primary" onClick={deleteAttack}>공격 삭제</button>
              </div>
            </dialog>
          )}
          {error && <small role="alert">{error}</small>}
          <div className="row attackFields">
            컷 수
            <select
              title="늘리면 마지막 컷을 복제합니다."
              aria-label="공격 컷 수"
              value={count}
              onChange={(e) => resizeTo(+e.target.value)}
            >
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}컷
                </option>
              ))}
            </select>
            타격 컷
            <select
              aria-label="타격 컷"
              value={a.strike}
              onChange={(e) =>
                retime(() => {
                  a.strike = +e.target.value
                  if (s.motion) s.selected = a.strike
                })
              }
            >
              {Array.from({ length: count }, (_, i) => (
                <option key={i} value={i}>
                  {i + 1}번째
                </option>
              ))}
            </select>
          </div>
          {!!size && (
            <dialog
              ref={(el) => {
                if (el && !el.open) el.showModal()
              }}
              onCancel={() => resize(0)}
            >
              <h3>{views && '모든 방향에서 '}뺄 컷 {count - size}개를 고르세요</h3>
              <div className="trimCuts">
                {a.frames.map((f, i) => (
                  <button
                    key={f.id}
                    aria-pressed={remove.includes(i)}
                    onClick={() => {
                      if (replacement === f.id) replace('')
                      setRemove(remove.includes(i) ? remove.filter((n) => n !== i) : [...remove, i])
                    }}
                  >
                    {thumb(frameAt(a, i)?.image)}
                    {i + 1} {i === a.strike ? '타격' : ''} {remove.includes(i) ? '제외' : ''}
                  </button>
                ))}
              </div>
              {remove.includes(a.strike) && (
                <label>
                  새 타격 컷{' '}
                  <select value={replacement} onChange={(e) => replace(e.target.value)}>
                    <option value="">선택</option>
                    {a.frames.map((f, i) =>
                      remove.includes(i) ? null : (
                        <option key={f.id} value={f.id}>
                          {i + 1}번째
                        </option>
                      )
                    )}
                  </select>
                </label>
              )}
              <div className="row">
                <i />
                <button onClick={() => resize(0)}>취소</button>
                <button
                  className="primary"
                  disabled={remove.length !== count - size || (remove.includes(a.strike) && !replacement)}
                  onClick={shorten}
                >
                  선택한 컷 빼기
                </button>
              </div>
            </dialog>
          )}
          {!a.planned && (
            <div className="row currentPace">
              {pace ? paceNames[pace] : '직접 조절'}
              <Rhythm times={times} strike={a.strike} />
              <button aria-expanded={timing} onClick={() => toggleTiming(!timing)}>
                {timing ? '닫기' : '박자 바꾸기'}
              </button>
            </div>
          )}
          {(timing || !!a.planned) && (
            <>
              <div className="paceOptions" role="group" aria-label="공격 박자">
                {paces.map((key) => (
                  <button
                    key={key}
                    aria-label={paceNames[key]}
                    aria-pressed={key === pace}
                    onClick={() => applyPace(key)}
                  >
                    {paceNames[key]}
                    <Rhythm times={attackTimes(count, a.strike, key)} strike={a.strike} compare />
                  </button>
                ))}
              </div>
              <small className="paceKey">
                준비 · <b>타격</b> · 거두기
              </small>
            </>
          )}
          {!!choices.length && (
            <div className="row attackFields">
              첫 자세
              <select
                aria-label="이어서 그릴 공격"
                value={source?.id ?? ''}
                onChange={(e) => link(choices.find((m) => m.id === e.target.value))}
              >
                <option value="">기준 그림</option>
                {choices.map((m) => (
                  <option key={m.id} value={m.id}>
                    {motionName(m)}에서 이어서
                  </option>
                ))}
              </select>
            </div>
          )}
          {source && first && (
            <div className="row linked">
              {thumb(first.image)}
              <select
                aria-label="이어 그릴 시작 컷"
                value={a.start?.cut}
                onChange={(e) =>
                  link(
                    source,
                    source.frames.find((f) => f.id === e.target.value)
                  )
                }
              >
                {source.frames.map((f, i) => (
                  <option key={f.id} value={f.id}>
                    {i + 1}컷 {i === source.strike ? '타격' : i === source.frames.length - 1 ? '마지막' : ''}
                  </option>
                ))}
              </select>
              → {thumb(frameAt(a, 0)?.image ?? first.image)}1컷
            </div>
          )}
          {request}
          {!list.some((m) => m.frames.length) && (
            <small>이름을 붙인 공격은 옛 앱에서 열 수 없습니다.</small>
          )}
        </>
      )}
    </div>
  )
}
