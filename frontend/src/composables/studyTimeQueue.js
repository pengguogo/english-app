import { recordStudyTime } from '../api/games'
import { createStudyQueue, createStudyStorage } from '../utils/studyQueue'

const queues = new Map()
export const studyQueuePrefix = childId => `english-app.study-time.${childId}.`

export function studyQueueFor(childId) {
  if (!queues.has(childId)) {
    queues.set(childId, createStudyQueue(event => recordStudyTime({ ...event, childId }),
      () => crypto.randomUUID(), createStudyStorage(() => localStorage, studyQueuePrefix(childId))))
  }
  return queues.get(childId)
}
