import { useEffect, useState } from 'react'
export function Running({ onStop }: { onStop?: () => void }) {
  const [seconds, set] = useState(0)
  useEffect(() => {
    const start = Date.now(),
      id = setInterval(() => set(Math.floor((Date.now() - start) / 1000)), 500)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="row">
      <b>그리는 중 · {seconds}초</b>
      <button
        className="hot"
        onClick={() => {
          onStop?.()
          window.studio.stop()
        }}
      >
        멈추기
      </button>
    </div>
  )
}
