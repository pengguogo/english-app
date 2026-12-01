import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { computed, effectScope, reactive, ref, watch } from 'vue'
import { millisecondsUntilStudyDayEnds } from '../src/utils/studyClock.js'

const source = readFileSync(new URL('../src/composables/useGameAccess.js', import.meta.url), 'utf8')
  .replace(/^import .*\n/gm, '').replace('export function', 'function')
const dayEnd = Date.parse('2026-12-01T16:00:00Z')
const unlocked = { studiedSeconds: 300, requiredSeconds: 300, unlocked: true }
const locked = { studiedSeconds: 0, requiredSeconds: 300, unlocked: false }
const tick = () => new Promise(resolve => setImmediate(resolve))

function mountAccess() {
  let mounted, unmounted
  const requests = []
  const listeners = new Map()
  const auth = reactive({ me: { currentChildId: 7 } })
  let now = dayEnd - 60000
  const events = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: name => listeners.delete(name)
  }
  const create = runInNewContext(`${source}\nuseGameAccess`, {
    computed, ref, watch, Date: { now: () => now },
    setTimeout: () => 1, clearTimeout() {}, console: { error() {} },
    onMounted: fn => { mounted = fn }, onBeforeUnmount: fn => { unmounted = fn },
    document: { ...events, visibilityState: 'visible' }, window: events,
    millisecondsUntilStudyDayEnds, studyQueueFor: () => ({ drain: async () => {} }),
    useAuthStore: () => auth,
    getGameAccess: () => new Promise((resolve, reject) => requests.push({ resolve, reject }))
  })
  const scope = effectScope()
  const state = scope.run(create)
  mounted()
  return {
    state, auth, requests,
    dispatch: name => listeners.get(name)(),
    close: () => { unmounted(); scope.stop() },
    afterMidnight: () => { now = dayEnd + 1 }
  }
}

async function confirmAccess(page) {
  assert.equal(page.state.isLoading.value, true)
  await tick()
  page.requests[0].resolve(unlocked)
  await tick()
  assert.equal(page.state.access.value.unlocked, true)
  assert.equal(page.state.isLoading.value, false)
}

test('当天同一孩子切回标签或恢复网络时保留游戏，服务端重新锁定时关闭', async t => {
  const page = mountAccess()
  t.after(page.close)
  await confirmAccess(page)

  page.dispatch('visibilitychange')
  assert.equal(page.state.isLoading.value, false)
  assert.equal(page.state.access.value.unlocked, true)
  await tick()
  page.requests[1].resolve(unlocked)
  await tick()

  page.dispatch('online')
  assert.equal(page.state.isLoading.value, false)
  assert.equal(page.state.access.value.unlocked, true)
  await tick()
  page.requests[2].resolve(locked)
  await tick()
  assert.equal(page.state.access.value.unlocked, false)
})

test('同日短暂断网保留已解锁游戏，认证被拒绝时清除状态', async t => {
  const page = mountAccess()
  t.after(page.close)
  await confirmAccess(page)

  page.dispatch('visibilitychange')
  await tick()
  page.requests[1].reject(new Error('断网'))
  await tick()
  assert.equal(page.state.access.value.unlocked, true)
  assert.equal(page.state.errorMsg.value, '')

  page.dispatch('online')
  await tick()
  page.requests[2].reject(Object.assign(new Error('身份过期'), { response: { status: 401 } }))
  await tick()
  assert.equal(page.state.access.value, null)
  assert.match(page.state.errorMsg.value, /暂时无法验证/)
})

test('切换孩子后立即取消旧解锁，在途响应不能恢复它', async t => {
  const page = mountAccess()
  t.after(page.close)
  await confirmAccess(page)

  page.dispatch('visibilitychange')
  await tick()
  page.auth.me.currentChildId = 8
  await tick()
  assert.equal(page.state.access.value, null)
  assert.equal(page.state.isLoading.value, true)
  page.requests[2].resolve(locked)
  page.requests[1].resolve(unlocked)
  await tick()
  assert.equal(page.state.access.value.unlocked, false)
})

test('跨过北京时间零点时清除旧解锁，后台请求也不能重新显示旧游戏', async t => {
  const page = mountAccess()
  t.after(page.close)
  await confirmAccess(page)

  page.dispatch('visibilitychange')
  await tick()
  page.afterMidnight()
  page.requests[1].resolve(unlocked)
  await tick()
  assert.equal(page.state.access.value, null)
  assert.equal(page.state.isLoading.value, true)
  page.requests[2].resolve(locked)
  await tick()
  assert.equal(page.state.access.value.unlocked, false)
})
