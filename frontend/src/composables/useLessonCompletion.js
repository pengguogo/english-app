import { completeLesson } from '../api/progress'
import { getLessonsByUnit } from '../api/lesson'
import { getUnitsByTheme } from '../api/unit'
import { findNextReadingLesson } from '../utils/continuousPlayback'
import { buildThemeDestination } from '../utils/lessonNav'
import { isUnauthorized } from '../utils/authError'
import { triggerCompanionReaction } from '../stores/learningContext'

export function useLessonCompletion(state) {
  const { route, router, safeBack, lesson, isSubmitting, isProgressSaved, showReview,
    isComplete, saveError, needLogin, totalStars, totalBestScore, showMascotFeedback } = state
  async function advanceContinuousPlayback(reviewPassed = false) {
    if (!reviewPassed) {
      showReview.value = true
      return
    }
    if (isSubmitting.value || !lesson.value) return
    const sourceLessonId = Number(lesson.value.id)
    const sourceUnitId = Number(lesson.value.unitId)
    isSubmitting.value = true
    saveError.value = ''

    try {
      await completeLesson(sourceLessonId, totalStars.value, totalBestScore.value)
      if (Number(route.params.lessonId) !== sourceLessonId) return
      isProgressSaved.value = true

      const themeId = Number(route.query.themeId || 0)
      const units = themeId
        ? await getUnitsByTheme(themeId)
        : [{ id: sourceUnitId }]
      const next = await findNextReadingLesson(
        sourceLessonId,
        sourceUnitId,
        units,
        getLessonsByUnit
      )
      if (Number(route.params.lessonId) !== sourceLessonId) return

      if (!next) {
        isComplete.value = true
        clearContinuousQuery()
        return
      }

      await router.replace({
        path: `/lesson/${next.lesson.id}`,
        query: {
          ...route.query,
          unitId: String(next.unitId),
          continuous: '1'
        }
      })
    } catch (error) {
      // 游客:不再连播,停在完成页提示登录
      if (isUnauthorized(error)) return showGuestComplete()
      console.error('自动进入下一节阅读课失败:', error)
      saveError.value = '保存或进入下一课失败，请点“重试保存”'
    } finally {
      isSubmitting.value = false
    }
  }

  async function handleReviewPassed() {
    if (isSubmitting.value || !lesson.value) return
    if (route.query.continuous === '1') {
      await advanceContinuousPlayback(true)
      return
    }
    isSubmitting.value = true
    saveError.value = ''
    try {
      await completeLesson(lesson.value.id, totalStars.value, totalBestScore.value)
      isProgressSaved.value = true
      showReview.value = false
      isComplete.value = true
      showMascotFeedback('celebrate', '复习全对，本课完成！')
      triggerCompanionReaction('celebrate', '本课通关啦，太棒了！')
    } catch (error) {
      if (isUnauthorized(error)) return showGuestComplete()
      saveError.value = '保存失败，请重新提交复习'
    } finally {
      isSubmitting.value = false
    }
  }

  /** 游客完成:照常庆祝,完成页显示一行登录提示 */
  function showGuestComplete() {
    needLogin.value = true
    showReview.value = false
    isComplete.value = true
    clearContinuousQuery()
  }

  function clearContinuousQuery() {
    if (!route.query.continuous) return
    const query = { ...route.query }
    delete query.continuous
    router.replace({ query })
  }

  function goBack() {
    safeBack(buildThemeDestination(route.query))
  }

  async function finishLesson() {
    if (isSubmitting.value) return
    isSubmitting.value = true
    saveError.value = ''
    try {
      if (!isProgressSaved.value && !needLogin.value) {
        await completeLesson(
          route.params.lessonId,
          totalStars.value,
          totalBestScore.value
        )
      }
      const destination = buildThemeDestination(route.query)
      router.replace(destination)
    } catch (error) {
      if (isUnauthorized(error)) return showGuestComplete()
      console.error('保存进度失败:', error)
      saveError.value = '保存失败，请检查网络后重试'
    } finally {
      isSubmitting.value = false
    }
  }

  return { advanceContinuousPlayback, handleReviewPassed, clearContinuousQuery, goBack, finishLesson }
}
