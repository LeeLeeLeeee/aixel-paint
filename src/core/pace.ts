export const paces = ['fast', 'normal', 'heavy'] as const
export type Pace = (typeof paces)[number]
const timings = {
  fast: [40, 80, 20, 60, 40, 60],
  normal: [60, 140, 30, 100, 60, 70],
  heavy: [60, 320, 30, 240, 60, 70]
}

function split(ms: number, count: number, original: number[]) {
  if (count === original.length && ms === original.reduce((a, b) => a + b)) return original
  return Array.from({ length: count }, (_, i) => Math.floor((ms * (i + 1)) / count) - Math.floor((ms * i) / count))
}

export function attackTimes(count: number, strike: number, pace: Pace = 'normal') {
  const [a, b, c, hit, d, e] = timings[pace]
  const tail = count - strike - 1
  const rest = a + b + c + d + e
  // 첫 컷이나 마지막 컷이 타격이면 남은 구간에 몰아 준다. 각 컷은 최소 20ms.
  const prep = !strike ? 0 : !tail ? rest : Math.min(a + b + c, rest - 20 * tail)
  return [...split(prep, strike, [a, b, c]), hit, ...split(rest - prep, tail, [d, e])]
}

export function paceOf(times: number[], strike: number) {
  return paces.find((key) => attackTimes(times.length, strike, key).every((t, i) => times[i] === t))
}
