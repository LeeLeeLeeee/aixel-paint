import { useEffect, useState } from 'react'
import type { ArtKind, Entry, ArtResult } from '../shared/model'
import { message } from './session'

export function History({
  kind,
  cut,
  busy,
  load,
  fail
}: {
  kind: ArtKind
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
        .then((data) => {
          if (current) set(data)
        })
        .catch((e) => fail(message(e)))
    return () => {
      current = false
    }
  }, [kind, cut, busy, fail])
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
        받은 {kind === 'edit' ? '제안' : kind === 'sheet' ? '점프' : '시안'} 다시 보기 · {items.length}
      </option>
      {items.map((m) => (
        <option value={m.id} key={m.id}>
          {new Date(m.at).toLocaleString()} · {m.text.slice(0, 38)}
        </option>
      ))}
    </select>
  )
}
