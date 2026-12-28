import { motionNames } from '../shared/model'
import { labels } from '../shared/ui'
import { useEffect, useState } from 'react'
import type { ArtKind, Entry, ArtResult } from '../shared/model'
import { message } from './session'

export function History({
  kind,
  dir,
  cells,
  quarter = false,
  repair,
  motion,
  part,
  cut,
  busy,
  load,
  fail
}: {
  kind: ArtKind
  cells?: number
  quarter?: boolean
  dir?: Entry["dir"]
  repair?: string
  part?: Entry['part']
  motion?: Entry['motion']
  cut?: string
  busy: boolean
  load: (entry: Entry, result: ArtResult) => Promise<void>
  fail: (msg: string) => void
}) {
  const [items, set] = useState<Entry[]>([])
  useEffect(() => {
    let current = true
    if (!busy)
      void window.studio
        .list(kind, cut)
        .then((entries) => {
          const data = entries.filter((d) => (cells === undefined || (d.cells ?? (kind === 'turn' ? 6 : cells)) === cells) && d.repair === repair && d.dir === dir && (kind !== "turn" || (!!d.quarter === quarter && d.motion === motion)))
          if (current)
            set(
              part
                ? data.filter((d) => d.part === part)
                : motion
                  ? data.filter((d) => (d.motion ?? 'jump') === motion)
                  : data
            )
        })
        .catch((e) => fail(message(e)))
    return () => {
      current = false
    }
  }, [kind, dir, cells, quarter, repair, motion, part, cut, busy, fail])
  if (!items.length) return null
  return (
    <select
      style={{ maxWidth: '100%', width: 'fit-content', fieldSizing: 'content' }}
      aria-label="받은 그림"
      disabled={busy}
      value=""
      onChange={async (e) => {
        const item = items[e.target.selectedIndex - 1]
        if (!item) return
        try {
          await load(item, await window.studio.recall(item.id))
        } catch (err) {
          fail(message(err))
        }
      }}
    >
      <option value="">
        받은 {kind === 'edit' ? '제안' : kind === 'sheet' ? motionNames[motion ?? 'jump'] : '시안'} 다시 보기
        · {items.length}
      </option>
      {items.map((m) => (
        <option value={m.id} key={m.id}>
          {new Date(m.at).toLocaleString()} · {m.ui && (m.ui === 'all' ? '한 벌 · ' : labels[m.ui] + ' · ')}
          {m.joined ? '이음' : m.text.slice(0, 38)}
        </option>
      ))}
    </select>
  )
}
