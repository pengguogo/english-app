import test from 'node:test'
import assert from 'node:assert/strict'
import { createStudyClock } from '../src/utils/studyClock.js'
import { createStudyQueue, createStudyStorage } from '../src/utils/studyQueue.js'

const wall = Date.parse('2026-12-01T05:00:00Z')
const time = seconds => [{ studyDate: '2026-12-01', seconds }]

test('隐藏页面不计时，离页结算不足15秒的尾段', () => {
  const clock = createStudyClock(0, wall)
  clock.setActive(true, 0, wall)
  clock.setActive(false, 8500, wall + 8500)
  assert.deepEqual(clock.take(30000, wall + 30000), time(8))
  clock.setActive(true, 30000, wall + 30000)
  assert.deepEqual(clock.take(30500, wall + 30500), time(1))
})

test('可见的学习页连续五分钟无操作也照常计时', () => {
  const clock = createStudyClock(0, wall)
  clock.setActive(true, 0, wall)
  let total = 0
  for (let elapsed = 15000; elapsed <= 300000; elapsed += 15000) {
    total += clock.take(elapsed, wall + elapsed)[0].seconds
  }
  assert.equal(total, 300)
})

test('休眠期间不计时，唤醒后恢复计时', () => {
  const clock = createStudyClock(0, wall)
  clock.setActive(true, 0, wall)
  assert.deepEqual(clock.take(15000, wall + 15000), time(15))
  assert.deepEqual(clock.take(17000, wall + 100000), [])
  assert.deepEqual(clock.take(20000, wall + 103000), time(3))
})

test('北京时间零点前后的时长各自入账', () => {
  const boundary = Date.parse('2026-12-01T16:00:00Z')
  const clock = createStudyClock(0, boundary - 3000)
  clock.setActive(true, 0, boundary - 3000)
  assert.deepEqual(clock.take(8000, boundary + 5000), [
    { studyDate: '2026-12-01', seconds: 3 },
    { studyDate: '2026-12-02', seconds: 5 }
  ])
})

test('断网刷新后重试原事件，多条时长顺序发送且每条不超过30秒', async () => {
  let id = 0
  const requests = []
  const storage = {
    getItem(key) { return this[key] },
    setItem(key, value) { this[key] = value },
    removeItem(key) { delete this[key] }
  }
  const durable = createStudyStorage(() => storage, 'study.1.')
  const otherChild = createStudyStorage(() => storage, 'study.2.')
  const queueBeforeReload = createStudyQueue(async event => {
    requests.push(event)
    throw Error('断网')
  }, () => String(++id), durable)
  queueBeforeReload.add(7, '2026-12-01', 45)
  await queueBeforeReload.drain()
  assert.equal(otherChild.read().length, 0)
  const queueAfterReload = createStudyQueue(async event => { requests.push(event) }, () => String(++id), durable)
  queueAfterReload.add(8, '2026-12-02', 8)
  await queueAfterReload.drain()
  assert.deepEqual(requests.map(r => r.eventId), ['1', '1', '2', '3'])
  assert.deepEqual(requests.map(r => r.seconds), [30, 30, 15, 8])
  assert.deepEqual(requests.map(r => r.lessonId), [7, 7, 7, 8])
  assert.deepEqual(requests.map(r => r.studyDate), ['2026-12-01', '2026-12-01', '2026-12-01', '2026-12-02'])
  assert.equal(durable.read().length, 0)
})
