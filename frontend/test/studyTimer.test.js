import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ref, watch, effectScope, reactive } from 'vue'
import { createStudyClock, STUDY_HEARTBEAT_MS } from '../src/utils/studyClock.js'

const source = readFileSync(new URL('../src/composables/useStudyTimer.js', import.meta.url), 'utf8')
  .replace(/^import .*\n/gm, '').replace('export function', 'function')
const wall = Date.parse('2026-12-01T05:00:00Z')

function mountTimer(getTime, requests, lessonId, locks) {
  let mount, unmount
  const documentEvents = new Map(), windowEvents = new Map()
  const auth = reactive({ me: { currentChildId: 1 } })
  const document = {
    visibilityState: 'visible', hasFocus: () => true,
    addEventListener: (name, listener) => documentEvents.set(name, listener),
    removeEventListener: name => documentEvents.delete(name)
  }
  const factory = runInNewContext(`${source}\nuseStudyTimer`, {
    watch, onMounted: fn => { mount = fn }, onBeforeUnmount: fn => { unmount = fn },
    performance: { now: getTime }, Date: { now: () => wall + getTime() },
    navigator: { locks }, AbortController,
    useAuthStore: () => auth, studyQueueFor: childId => ({
      add: (lessonId, studyDate, seconds) => requests.push({ childId, lessonId, studyDate, seconds }),
      drain: async () => {}
    }),
    createStudyClock, STUDY_HEARTBEAT_MS, document, window: {
      addEventListener: (name, listener) => windowEvents.set(name, listener),
      removeEventListener: name => windowEvents.delete(name)
    }, setInterval: () => 1, clearInterval() {}
  })
  const scope = effectScope()
  const timer = scope.run(() => factory(ref(true), lessonId))
  mount()
  return {
    auth, documentEvents, windowEvents, timer,
    hide() {
      document.visibilityState = 'hidden'
      documentEvents.get('visibilitychange')()
    },
    show() {
      document.visibilityState = 'visible'
      documentEvents.get('visibilitychange')()
    },
    unmount() {
      unmount()
      scope.stop()
    }
  }
}

const event = (lessonId, seconds, childId = 1) => ({ childId, lessonId, seconds, studyDate: '2026-12-01' })

test('切课归属正确，隐藏及卸载结算尾段，不把隐藏时间算到新课', async () => {
  let time = 0
  const requests = [], lessonId = ref(7)
  const tab = mountTimer(() => time, requests, lessonId)
  time = 8000
  lessonId.value = 8
  time = 13000
  tab.hide()
  time = 40000
  tab.show()
  time = 45000
  tab.unmount()
  assert.deepEqual(requests, [event(7, 8), event(8, 5), event(8, 5)])
  assert.equal(tab.documentEvents.size, 0)
  assert.equal(tab.windowEvents.size, 0)
})

test('两个可见标签不会重复计时，隐藏后交给下一页', async () => {
  const signalQueue = []
  const locks = {
    async request(name, { signal }, callback) {
      const previous = signalQueue.at(-1)
      const current = Promise.resolve(previous).then(async () => {
        if (!signal.aborted) await callback()
      })
      signalQueue.push(current)
      return current
    }
  }
  const nextTick = () => new Promise(resolve => setImmediate(resolve))
  let time = 0
  const requests = []
  const first = mountTimer(() => time, requests, ref(7), locks)
  const second = mountTimer(() => time, requests, ref(8), locks)
  await nextTick()
  time = 8000
  await second.timer.flush()
  assert.deepEqual(requests, [])
  first.hide()
  await nextTick()
  time = 13000
  second.unmount()
  first.unmount()
  assert.deepEqual(requests, [event(7, 8), event(8, 5)])
})

test('切换孩子时，尾段结算给原孩子，游客不计时', () => {
  let time = 0
  const requests = []
  const tab = mountTimer(() => time, requests, ref(7))
  time = 8000
  tab.auth.me.currentChildId = 2
  time = 13000
  tab.auth.me = null
  time = 18000
  tab.unmount()
  assert.deepEqual(requests, [event(7, 8), event(7, 5, 2)])
})

test('从浏览器缓存返回后恢复计时', () => {
  let time = 0
  const requests = []
  const tab = mountTimer(() => time, requests, ref(7))
  time = 4000
  tab.windowEvents.get('pagehide')()
  time = 12000
  tab.windowEvents.get('pageshow')()
  time = 15000
  tab.unmount()
  assert.deepEqual(requests, [event(7, 4), event(7, 3)])
})
