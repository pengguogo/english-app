const DAY_MS = 24 * 60 * 60 * 1000
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
export const STUDY_HEARTBEAT_MS = 15000
const MAX_SAMPLE_GAP_MS = STUDY_HEARTBEAT_MS + 5000

const studyDay = time => Math.floor((time + BEIJING_OFFSET_MS) / DAY_MS)
const dateString = day => new Date(day * DAY_MS).toISOString().slice(0, 10)

export function millisecondsUntilStudyDayEnds(time) {
  return (studyDay(time) + 1) * DAY_MS - BEIJING_OFFSET_MS - time
}

/** 用单调时间统计可见学习，按北京时间零点分账。长时间停表时跳过休眠间隔。 */
export function createStudyClock(monotonic, wall) {
  let lastMonotonic = monotonic
  let lastWall = wall
  let active = false
  const milliseconds = new Map()

  function add(day, duration) {
    if (duration > 0) milliseconds.set(day, (milliseconds.get(day) ?? 0) + duration)
  }

  function sample(time, wallTime) {
    const elapsed = time - lastMonotonic
    const wallElapsed = wallTime - lastWall
    if (active && elapsed > 0 && elapsed <= MAX_SAMPLE_GAP_MS
        && wallElapsed >= 0 && wallElapsed <= MAX_SAMPLE_GAP_MS) {
      const previousDay = studyDay(lastWall)
      const currentDay = studyDay(wallTime)
      const previousElapsed = previousDay === currentDay
        ? elapsed : Math.round(elapsed * millisecondsUntilStudyDayEnds(lastWall) / wallElapsed)
      add(previousDay, previousElapsed)
      add(currentDay, elapsed - previousElapsed)
    }
    lastMonotonic = time
    lastWall = wallTime
  }

  return {
    setActive(value, time, wallTime) {
      sample(time, wallTime)
      active = value
    },
    take(time, wallTime) {
      sample(time, wallTime)
      const entries = []
      for (const [day, total] of milliseconds) {
        const seconds = Math.floor(total / 1000)
        if (seconds) entries.push({ studyDate: dateString(day), seconds })
        if (day === studyDay(wallTime)) milliseconds.set(day, total % 1000)
        else milliseconds.delete(day)
      }
      return entries
    }
  }
}
