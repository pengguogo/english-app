import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getGameAccess } from '../api/games'
import { useAuthStore } from '../stores/auth'
import { millisecondsUntilStudyDayEnds } from '../utils/studyClock'
import { studyQueueFor, studyQueuePrefix } from './studyTimeQueue'

export function useGameAccess() {
  const auth = useAuthStore()
  const selectedChild = () => auth.me?.currentChildId
  const access = ref(null)
  const isLoading = ref(true)
  const errorMsg = ref('')
  const progressPercent = computed(() => access.value
    ? Math.floor(access.value.studiedSeconds / access.value.requiredSeconds * 100)
    : 0)
  let refreshVersion = 0
  let dayTimer
  let storageTimer
  let accessChild
  let accessDayEnd

  function studyDayEnd() {
    const now = Date.now()
    return now + millisecondsUntilStudyDayEnds(now)
  }

  async function readAccess(drain, background = false) {
    const version = ++refreshVersion
    const childId = selectedChild()
    const dayEnd = studyDayEnd()
    const keepAccess = background && access.value && accessChild === childId && accessDayEnd === dayEnd
    if (!keepAccess) {
      isLoading.value = true
      access.value = null
    }
    errorMsg.value = ''
    try {
      if (drain && childId) await studyQueueFor(childId).drain()
      if (version !== refreshVersion) return
      const result = await getGameAccess()
      if (version !== refreshVersion) return
      if (studyDayEnd() !== dayEnd) return readAccess(drain)
      accessChild = childId
      accessDayEnd = dayEnd
      access.value = result
    } catch (error) {
      if (version !== refreshVersion) return
      const status = error.response?.status
      // 暂时断网时保留当天已确认的游戏，避免卸载棋盘。
      if (!keepAccess || studyDayEnd() !== dayEnd || (status && status < 500)) {
        access.value = null
        errorMsg.value = '暂时无法验证学习时长，请稍后重试'
      }
      console.error('读取游戏解锁状态失败:', error)
    } finally {
      if (version === refreshVersion) isLoading.value = false
    }
  }

  const refreshAccess = () => readAccess(true)
  const refreshInBackground = () => readAccess(true, true)
  function refreshOnVisible() {
    if (document.visibilityState === 'visible') void refreshInBackground()
  }
  function refreshNextDay() {
    dayTimer = setTimeout(() => {
      void refreshAccess()
      refreshNextDay()
    }, millisecondsUntilStudyDayEnds(Date.now()) + 100)
  }
  function refreshAfterStudy(event) {
    const childId = selectedChild()
    if (!childId || !event.key?.startsWith(studyQueuePrefix(childId)) || event.newValue !== null) return
    clearTimeout(storageTimer)
    storageTimer = setTimeout(() => { if (!isLoading.value) void readAccess(false, true) }, 100)
  }

  onMounted(() => {
    void refreshAccess()
    refreshNextDay()
    document.addEventListener('visibilitychange', refreshOnVisible)
    window.addEventListener('storage', refreshAfterStudy)
    window.addEventListener('online', refreshInBackground)
  })
  watch(selectedChild, refreshAccess)
  onBeforeUnmount(() => {
    refreshVersion++
    clearTimeout(dayTimer)
    clearTimeout(storageTimer)
    document.removeEventListener('visibilitychange', refreshOnVisible)
    window.removeEventListener('storage', refreshAfterStudy)
    window.removeEventListener('online', refreshInBackground)
  })
  return { access, isLoading, errorMsg, progressPercent, refreshAccess }
}
