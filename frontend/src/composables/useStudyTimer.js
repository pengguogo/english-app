import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useAuthStore } from '../stores/auth'
import { createStudyClock, STUDY_HEARTBEAT_MS } from '../utils/studyClock'
import { studyQueueFor } from './studyTimeQueue'

/** 计时只归属当前可见的学习页，多个标签通过浏览器锁交接。 */
export function useStudyTimer(enabled, lessonId) {
  const auth = useAuthStore()
  const selectedChild = () => auth.me?.currentChildId
  const now = () => performance.now()
  const newClock = () => createStudyClock(now(), Date.now())
  let clock = newClock()
  let currentLesson
  let currentChild
  let mounted = false
  let pageShown = true
  let hasLock = false
  let releaseLock
  let canLock = Boolean(navigator.locks)
  let timer

  function flush() {
    const entries = clock.take(now(), Date.now())
    if (!currentChild) return
    const queue = studyQueueFor(currentChild)
    for (const { studyDate, seconds } of entries) queue.add(currentLesson, studyDate, seconds)
    if (currentChild === selectedChild()) return queue.drain()
  }

  function acquireLock() {
    const controller = new AbortController()
    let release
    releaseLock = () => { controller.abort(); release?.() }
    navigator.locks.request('english-app.study-time', { signal: controller.signal }, () => {
      hasLock = true
      clock.setActive(true, now(), Date.now())
      return new Promise(resolve => { release = resolve })
    }).catch(() => {
      if (controller.signal.aborted) return
      canLock = false
      releaseLock = null
      sync()
    })
  }

  function sync() {
    if (!mounted) return
    flush()
    if (currentLesson !== lessonId.value || currentChild !== selectedChild()) {
      if (currentChild !== selectedChild()) clock = newClock()
      currentLesson = lessonId.value
      currentChild = selectedChild()
    }
    const eligible = enabled.value && !!currentLesson && !!currentChild
      && pageShown && document.visibilityState === 'visible'
    if (!eligible && releaseLock) {
      releaseLock()
      releaseLock = null
      hasLock = false
    }
    if (eligible && canLock && !releaseLock) acquireLock()
    clock.setActive(eligible && (canLock ? hasLock : document.hasFocus()), now(), Date.now())
  }

  function hide() { pageShown = false; sync() }
  function show() { pageShown = true; sync() }

  onMounted(() => {
    mounted = true
    sync()
    timer = setInterval(flush, STUDY_HEARTBEAT_MS)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    window.addEventListener('focus', sync)
    window.addEventListener('blur', sync)
    window.addEventListener('online', flush)
  })
  watch([enabled, lessonId, selectedChild], sync, { flush: 'sync' })
  onBeforeUnmount(() => {
    hide()
    mounted = false
    clearInterval(timer)
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', show)
    window.removeEventListener('focus', sync)
    window.removeEventListener('blur', sync)
    window.removeEventListener('online', flush)
  })
  return { flush }
}
