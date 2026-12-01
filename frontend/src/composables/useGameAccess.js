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

  async function readAccess(drain) {
    const version = ++refreshVersion
    if (drain) isLoading.value = true
    errorMsg.value = ''
    try {
      const childId = selectedChild()
      if (drain && childId) await studyQueueFor(childId).drain()
      if (version !== refreshVersion) return
      const result = await getGameAccess()
      if (version === refreshVersion) access.value = result
    } catch (error) {
      if (version !== refreshVersion) return
      errorMsg.value = '暂时无法验证学习时长，请稍后重试'
      console.error('读取游戏解锁状态失败:', error)
    } finally {
      if (version === refreshVersion) isLoading.value = false
    }
  }

  const refreshAccess = () => readAccess(true)
  function refreshOnVisible() {
    if (document.visibilityState === 'visible') void refreshAccess()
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
    storageTimer = setTimeout(() => { if (!isLoading.value) void readAccess(false) }, 100)
  }

  onMounted(() => {
    void refreshAccess()
    refreshNextDay()
    document.addEventListener('visibilitychange', refreshOnVisible)
    window.addEventListener('storage', refreshAfterStudy)
    window.addEventListener('online', refreshAccess)
  })
  watch(selectedChild, refreshAccess)
  onBeforeUnmount(() => {
    refreshVersion++
    clearTimeout(dayTimer)
    clearTimeout(storageTimer)
    document.removeEventListener('visibilitychange', refreshOnVisible)
    window.removeEventListener('storage', refreshAfterStudy)
    window.removeEventListener('online', refreshAccess)
  })
  return { access, isLoading, errorMsg, progressPercent, refreshAccess }
}
