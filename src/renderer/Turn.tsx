import { useEffect, useState } from 'react'
import type { View } from '../shared/model'
import { Picture } from './Draw'
import { History } from './History'
import { Running } from './Running'
import { Session, decode, message } from './session'
import { applyTurn, requestView } from './turnSheet'
import './turn.css'

const labels = { s: '↓ 앞', e: '→ 오른쪽', n: '↑ 뒤', w: '← 왼쪽' }
const beats = ['디딤', '낮춤', '모음', '들기', '반대 디딤', '낮춤', '모음', '들기']

export function Turn({
  s,
  walk,
  hold,
  tab,
  focus
}: {
  s: Session
  walk: boolean
  hold: (value: boolean) => void
  tab: (page: string) => void
  focus: (point?: [number, number]) => void
}) {
  const [error, fail] = useState(''),
    [job, running] = useState('')
  const [play, animate] = useState(false),
    [compare, show] = useState(false)
  const [dark, shade] = useState(false),
    [text, write] = useState('')
  const { doc } = s,
    views = doc.turn!,
    view = s.view!
  const other = views[view.dir === 'e' ? 3 : 1]
  const side = view.dir === 'w' || view.dir === 'e'
  const mirror = !!view.flip,
    source = mirror ? other : view
  const frames = walk ? source.walk?.frames : undefined
  const index = Math.max(0, s.selected)
  const item = frames?.[index] ?? source
  const image = s.image(item.image)!
  const missing = views.filter((v) => !v.flip && !v.walk)
  const screen = doc.game?.screenHeight ?? 1080
  const sent = s.sent?.revision === doc.revision && s.status === '저장됨'
  const split = !walk && side && compare
  const height = Math.round((doc.outputHeight * 2) / 3)
  const busy = !!job
  useEffect(() => {
    if (!play || !frames || busy) return
    const timer = window.setInterval(() => s.select((s.selected + 1) % 8), 120)
    return () => clearInterval(timer)
  }, [s, play, frames, busy])
  function choose(v: View) {
    s.dir = v.dir
    s.selected = walk && (v.walk || v.flip) ? index : -1
    animate(false)
    fail('')
    s.notify()
  }
  function flip(value: boolean) {
    s.remember()
    view.flip = value
    s.changed()
  }
  async function run(list: View[], answer?: Uint8Array) {
    animate(false)
    fail('')
    hold(true)
    try {
      for (const target of list) {
        running(labels[target.dir])
        const data = answer ?? (await requestView(s, target, walk, text))[0]
        applyTurn(s, target, await decode(data), walk)
        await s.flush()
      }
      write('')
    } catch (e) {
      fail(message(e))
    } finally {
      hold(false)
      running('')
    }
  }
  async function send() {
    hold(true)
    running('보내는 중')
    try {
      await s.flush()
      s.sent = await window.studio.send(doc.revision)
      s.notify()
    } catch (e) {
      fail(message(e))
    } finally {
      running('')
      hold(false)
    }
  }
  function figure(v: typeof item, flipped: boolean, label?: string) {
    const [x, y] = v.foot
    return (
      <div className="turnArt">
        {label && <span>{label}</span>}
        <div className="turnCell" style={{ transform: flipped ? 'scaleX(-1)' : undefined }}>
          <Picture source={s.image(v.image)!} />
          {!play &&
            !flipped &&
            !split &&
            v.spots?.map(([a, b], i) => (
              <button
                className="cut-mark"
                key={i}
                title="이곳을 지우개로 확대"
                onClick={() => edit([a, b])}
                style={{ left: (a / doc.width) * 100 + '%', top: (b / doc.height) * 100 + '%' }}
              />
            ))}
          {!play && (
            <button
              className="toe"
              title="발 위치"
              disabled={busy || flipped || split}
              style={{ left: (x / doc.outputWidth) * 100 + '%', top: (y / doc.outputHeight) * 100 + '%' }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                s.remember()
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const box = e.currentTarget.parentElement!.getBoundingClientRect()
                const clamp = (p: number) =>
                  Math.max(0, Math.min(doc.outputHeight - 1, Math.round(p * doc.outputHeight)))
                v.foot = [
                  clamp((e.clientX - box.left) / box.width),
                  clamp((e.clientY - box.top) / box.height)
                ]
                if (v === views[0]) doc.ground = v.foot
                s.changed()
              }}
            >
              ＋
            </button>
          )}
        </div>
      </div>
    )
  }
  function edit(point?: [number, number]) {
    focus(point)
    animate(false)
    s.select(frames ? index : -1)
    tab('draw')
  }
  return (
    <>
      <div className="layout turn">
        <aside>
          <h3>
            기준 그림
            <i />
            <small>탑다운</small>
          </h3>
          <div className="reference" style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
            <Picture source={s.image(source.image)!} height={320} />
          </div>
          <hr />
          <h3>
            게임 화면
            <i />
            <small>{screen} px 높이</small>
          </h3>
          <div className="forest topFloor">
            <div
              style={{ scale: mirror ? '-1 1' : undefined, height: (doc.outputHeight / screen) * 100 + '%' }}
            >
              <Picture source={image} height={Math.round((doc.outputHeight / screen) * 216)} />
            </div>
          </div>
          <p>
            키 약 {height} px
            <i />
            <small>화면의 {Math.round((height / screen) * 100)}%</small>
          </p>
          <hr />
          {busy ? (
            <>
              <b>{job}</b>
              {job !== '보내는 중' && <Running />}
            </>
          ) : (
            !mirror && (
              <>
                <input
                  value={text}
                  placeholder="바꿀 점을 적어 주세요"
                  maxLength={1000}
                  onChange={(e) => write(e.target.value)}
                />
                <button className="hot" onClick={() => run([view])}>
                  {labels[view.dir]} {walk ? '걷기' : '서기'} {walk && !frames ? '' : '다시 '}그리기
                </button>
                <History
                  kind="turn"
                  dir={view.dir}
                  motion={walk ? 'walk' : undefined}
                  fail={fail}
                  busy={busy}
                  load={async (_, result) => run([view], result.pictures[0])}
                />
              </>
            )
          )}
          {error && <p role="alert">{error}</p>}
        </aside>
        <section className={'turnBoard' + (dark ? ' night' : '')} inert={busy}>
          <div className="row">
            <h3>{walk ? '걷기' : '서기'}</h3>
            {walk &&
              views.map((v) => (
                <button key={v.dir} className={v === view ? 'green' : ''} onClick={() => choose(v)}>
                  {labels[v.dir]}
                </button>
              ))}
            <i />
            {!walk && side && (
              <button className={split ? 'green' : ''} onClick={() => show(!compare)}>
                뒤집은 그림과 비교
              </button>
            )}
            <button onClick={() => shade(!dark)}>{dark ? '밝게' : '어둡게'}</button>
          </div>
          <div className="turnStage">
            {split ? (
              <>
                {figure(view, false, '직접 그린 그림')}
                {figure(other, true, labels[other.dir] + ' 뒤집기')}
              </>
            ) : (
              figure(item, mirror)
            )}
          </div>
          <div className="row">
            {frames ? (
              <button className="soft" onClick={() => animate(!play)}>
                {play ? 'Ⅱ 멈추기' : '▶ 걸어 보기'}
              </button>
            ) : (
              <small>{walk ? '걸음을 그리기 전 서기 모습입니다.' : '발 표시를 끌어 옮길 수 있습니다.'}</small>
            )}
            <i />
            {mirror ? '뒤집어 사용 중' : '발 위치　' + item.foot.join(' , ')}
          </div>
        </section>
        <aside inert={busy}>
          <h3>
            {labels[view.dir]} {walk ? '걷기' : '서기'}
            <i />
            <small>{walk ? 4 - missing.length : 4} / 4</small>
          </h3>
          {frames && (
            <>
              <div className={mirror ? 'beats mirror' : 'beats'}>
                {[0, 4].map((i) => (
                  <button
                    key={i}
                    onClick={() => {
                      animate(false)
                      s.select(i)
                    }}
                  >
                    <Picture source={s.image(frames[i].image)!} height={200} />
                    {i + 1}컷
                  </button>
                ))}
              </div>
              <small>앞에 나온 발이 서로 다른지 보세요.</small>
              <hr />
            </>
          )}
          {!walk && side && (
            <>
              <p>뒤집으면 물건을 든 손도 바뀝니다. 서기와 걷기에 함께 적용됩니다.</p>
              <button className={!mirror ? 'green' : 'soft'} disabled={!mirror} onClick={() => flip(false)}>
                직접 그린 {labels[view.dir].slice(2)} 쓰기
              </button>
              <button
                className={mirror ? 'green' : 'soft'}
                disabled={!!other.flip || mirror}
                onClick={() => (split ? flip(true) : show(true))}
              >
                {split ? labels[other.dir] + ' 뒤집어 쓰기' : '뒤집은 그림과 비교'}
              </button>
              <hr />
            </>
          )}
          {mirror && walk && <p>{labels[other.dir]} 걷기를 뒤집어 씁니다. 방향에서 바꿀 수 있습니다.</p>}
          {!mirror && (!walk || frames) && (
            <>
              {!!item.spots?.length && (
                <button className="turnHint" onClick={() => edit(item.spots?.[0])}>
                  원 안은 바탕인지 모호해 남겼습니다.<strong>지우개로 확대 →</strong>
                </button>
              )}
              <button className="soft" onClick={() => edit()}>
                {frames ? index + 1 + '컷' : '이 방향'} 일부만 고치기
              </button>
            </>
          )}
          <i />
          <small>{doc.game?.name ?? doc.game?.folderName}</small>
          {!walk ? (
            <button
              className="primary"
              onClick={() => {
                s.select(view.walk ? 0 : -1)
                tab('walk')
              }}
            >
              걷기 {missing.length ? '그리기' : '보기'} →
            </button>
          ) : missing.length ? (
            <button className="primary" onClick={() => run(missing)}>
              {missing.length === 4 ? '네 방향' : '남은 ' + missing.length + '방향'} 걷기 그리기
            </button>
          ) : (
            <button className="primary" disabled={sent} onClick={send}>
              {sent ? s.sent?.version + '판 보냄' : s.sent ? '다시 보내기' : '게임으로 보내기'}
            </button>
          )}
        </aside>
      </div>
      <div className={walk && mirror ? 'turnStrip mirror' : 'turnStrip'} inert={busy}>
        {walk
          ? (frames?.map((f, i) => (
              <button
                key={f.id}
                className={index === i ? 'green' : ''}
                onClick={() => {
                  animate(false)
                  s.select(i)
                }}
              >
                <Picture source={s.image(f.image)!} height={180} />
                {i + 1}　{beats[i]}
              </button>
            )) ?? (
              <small>
                방향마다 여덟 컷을 그립니다. 앞 방향을 먼저 그리면 나머지 걸음의 박자 기준이 됩니다.
              </small>
            ))
          : views.map((v) => (
              <button
                key={v.dir}
                className={(v.flip ? 'mirror ' : '') + (v === view ? 'green' : '')}
                onClick={() => choose(v)}
              >
                <Picture
                  source={s.image(v.flip ? views[v.dir === 'e' ? 3 : 1].image : v.image)!}
                  height={200}
                />
                {labels[v.dir]}
                {v.flip ? ' · 뒤집기' : ''}
              </button>
            ))}
      </div>
    </>
  )
}
