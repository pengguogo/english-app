/**
 * @file usePetRoaming.js - 桌面宠物漫游、拖拽、贴边安静停靠、光标轻跟跑、待机彩蛋与打盹管理
 * @description 封装浏览器事件(RAF、Pointer、Resize、Visibility、ReducedMotion)，
 *              坐标与规则委托给 petRoaming.js / petPanelAnchor.js。
 */

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  CURSOR_FOLLOW_SPEED_PX_PER_SEC,
  PET_SIZE,
  ROAM_MAX_DELAY_MS,
  ROAM_MIN_DELAY_MS,
  ROAM_SPEED_PX_PER_SEC,
  SLEEP_IDLE_MS,
  clampPetPos,
  computeBubbleAlign,
  computeCursorFollowTarget,
  computeFacing,
  detectEdgeDock,
  getDockedTransform,
  getRoamBounds,
  isDragGesture,
  loadSavedPetState,
  pickRoamTarget,
  pickSceneBubble,
  savePetPos,
  stepTowards
} from '../utils/petRoaming'
import { computePanelAnchor } from '../utils/petPanelAnchor'

const IDLE_GREETINGS = ['换个地方歇会儿~', '这里风景不错！']

export function usePetRoaming({ isOpen, keyboardFocused, routeName, onTap }) {
  const viewport = ref({ width: 390, height: 844 })
  const visualViewport = ref({ width: 390, height: 844, left: 0, top: 0 })
  const pos = ref({ x: 300, y: 740 })
  const facing = ref(1)
  // mode: idle | roaming | chasing | dragging | docked | sleeping | chatting
  const mode = ref('idle')
  const dockedSide = ref(null)
  const bubble = ref('')
  const feedbackPose = ref('idle')
  const reducedMotion = ref(false)
  const pageHidden = ref(false)

  let rafId = 0
  let roamTimer = null
  let sleepTimer = null
  let bubbleTimer = null
  let feedbackTimer = null
  let target = null
  let lastFrameTime = 0
  let dragStart = null
  let dragOffset = { x: 0, y: 0 }
  let dragged = false
  let suppressPointerClick = false
  let moveSpeed = ROAM_SPEED_PX_PER_SEC
  let lastCursorTime = 0
  let dropIndex = 0
  let roamCount = 0
  let mediaQuery = null
  let storage = null

  const still = computed(() => reducedMotion.value || pageHidden.value)
  const motionPaused = computed(() =>
    still.value || isOpen.value || keyboardFocused.value || dockedSide.value !== null
  )
  const panelAnchor = computed(() => {
    const view = visualViewport.value
    return computePanelAnchor({ x: pos.value.x - view.left, y: pos.value.y - view.top }, view)
  })
  const panelStyle = computed(() => {
    const view = visualViewport.value
    const anchor = panelAnchor.value
    return {
      left: `${view.left + anchor.left}px`,
      width: `${anchor.width}px`,
      maxHeight: `${anchor.maxHeight}px`,
      top: anchor.top === null ? undefined : `${view.top + anchor.top}px`,
      bottom: anchor.bottom === null ? undefined : `${viewport.value.height - view.top - view.height + anchor.bottom}px`
    }
  })
  const displayPos = computed(() => {
    if (!isOpen.value) return pos.value
    const { x, y } = panelAnchor.value.petDockPos
    return { x: x + visualViewport.value.left, y: y + visualViewport.value.top }
  })
  const bubbleAlign = computed(() => computeBubbleAlign(displayPos.value, viewport.value, PET_SIZE))
  const petStyle = computed(() => ({
    transform: `translate3d(${Math.round(displayPos.value.x)}px, ${Math.round(displayPos.value.y)}px, 0)`,
    width: `${PET_SIZE}px`,
    height: `${PET_SIZE}px`
  }))

  function showBubble(text, ms = 2000) {
    clearTimeout(bubbleTimer)
    bubble.value = text
    if (!text) return
    bubbleTimer = setTimeout(() => { bubble.value = '' }, ms)
  }

  function clearFeedback() {
    clearTimeout(feedbackTimer)
    const wasReacting = feedbackPose.value !== 'idle'
    feedbackPose.value = 'idle'
    showBubble('')
    if (wasReacting) scheduleNextRoam()
  }

  function stopMove() {
    cancelAnimationFrame(rafId)
    rafId = 0
    target = null
    if (mode.value === 'roaming' || mode.value === 'chasing') {
      mode.value = isOpen.value ? 'chatting' : dockedSide.value ? 'docked' : 'idle'
    }
  }

  function clearTimers() {
    clearTimeout(roamTimer)
    clearTimeout(sleepTimer)
    roamTimer = sleepTimer = null
  }

  function resetSleepTimer() {
    clearTimeout(sleepTimer)
    if (motionPaused.value || dragStart) return
    sleepTimer = setTimeout(() => {
      if (motionPaused.value || dragStart) return
      stopMove()
      clearTimeout(roamTimer)
      mode.value = 'sleeping'
    }, SLEEP_IDLE_MS)
  }

  function scheduleNextRoam() {
    clearTimeout(roamTimer)
    if (motionPaused.value || dragStart || mode.value === 'sleeping' || feedbackPose.value !== 'idle') return
    const delay = ROAM_MIN_DELAY_MS + Math.random() * (ROAM_MAX_DELAY_MS - ROAM_MIN_DELAY_MS)
    roamTimer = setTimeout(() => {
      if (motionPaused.value || mode.value !== 'idle') return
      roamCount++
      // 每隔两三次偶尔在原地做一个无声小彩蛋（张望/轻蹦/场景短气泡），减少机械感
      if (roamCount % 3 === 0 && Math.random() < 0.55) {
        facing.value = facing.value === 1 ? -1 : 1
        react(pickSceneBubble(routeName.value), 'cheer', { wake: false })
        return
      }
      const bounds = getRoamBounds(viewport.value, PET_SIZE)
      startMoveTo(pickRoamTarget(pos.value, bounds), ROAM_SPEED_PX_PER_SEC, 'roaming')
    }, delay)
  }

  function stepFrame(now) {
    if (!target || mode.value === 'dragging' || motionPaused.value) {
      stopMove()
      return
    }
    const dt = lastFrameTime ? (now - lastFrameTime) / 1000 : 0.016
    lastFrameTime = now
    const next = stepTowards(pos.value, target, moveSpeed, dt, facing.value)
    pos.value = { x: next.x, y: next.y }
    facing.value = next.facing
    if (next.arrived) {
      savePetPos(storage, pos.value, null)
      stopMove()
      scheduleNextRoam()
      return
    }
    rafId = requestAnimationFrame(stepFrame)
  }

  function startMoveTo(nextTarget, speed, nextMode) {
    target = nextTarget
    moveSpeed = speed
    mode.value = nextMode
    facing.value = computeFacing(nextTarget.x - pos.value.x, facing.value)
    if (!rafId) {
      lastFrameTime = performance.now()
      rafId = requestAnimationFrame(stepFrame)
    }
  }

  /** 响应学习进度情绪事件（答对/通关/鼓励），完全无声 */
  function react(text, pose, { wake = true } = {}) {
    if (isOpen.value || pageHidden.value || dragStart) return
    stopMove()
    clearTimeout(roamTimer)
    if (wake && mode.value === 'sleeping') mode.value = 'idle'
    feedbackPose.value = pose
    showBubble(text, 2200)
    clearTimeout(feedbackTimer)
    feedbackTimer = setTimeout(() => {
      feedbackPose.value = 'idle'
      scheduleNextRoam()
    }, 900)
    if (wake) resetSleepTimer()
  }

  function onPointerDown(event) {
    if (event.button !== 0 || !event.isPrimary || dragStart) return
    suppressPointerClick = false
    if (isOpen.value) return
    stopMove()
    clearTimers()
    dragStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
    dragOffset = { x: event.clientX - pos.value.x, y: event.clientY - pos.value.y }
    dragged = false
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event) {
    if (event.pointerId !== dragStart?.pointerId) return
    if (!dragged && isDragGesture(dragStart, { x: event.clientX, y: event.clientY })) {
      dragged = true
      dockedSide.value = null
      mode.value = 'dragging'
      clearFeedback()
    }
    if (!dragged) return
    // 允许拖到最边缘触发贴边停靠，因此拖拽期水平放宽到 [0, vw - size]
    const bounds = getRoamBounds(viewport.value, PET_SIZE, { left: 0, right: 0 })
    const nextX = event.clientX - dragOffset.x
    const nextY = event.clientY - dragOffset.y
    facing.value = computeFacing(nextX - pos.value.x, facing.value)
    pos.value = clampPetPos({ x: nextX, y: nextY }, bounds)
  }

  function onPointerUp(event) {
    if (event.pointerId !== dragStart?.pointerId) return
    const wasDragged = dragged
    dragStart = null
    dragged = false
    if (wasDragged) {
      suppressPointerClick = true
      const edge = detectEdgeDock(pos.value, viewport.value, PET_SIZE)
      if (edge) {
        const docked = getDockedTransform(edge, pos.value.y, viewport.value, PET_SIZE)
        dockedSide.value = edge
        pos.value = { x: docked.x, y: docked.y }
        facing.value = docked.facing
        mode.value = 'docked'
        savePetPos(storage, pos.value, edge)
        showBubble('我躲边上啦，点我就出来~', 2000)
        return
      }
      const bounds = getRoamBounds(viewport.value, PET_SIZE)
      pos.value = clampPetPos(pos.value, bounds)
      dockedSide.value = null
      savePetPos(storage, pos.value, null)
      mode.value = 'idle'
      showBubble(IDLE_GREETINGS[dropIndex++ % IDLE_GREETINGS.length], 1500)
    }
    scheduleNextRoam()
    resetSleepTimer()
  }

  function onClick(event) {
    if (event.detail > 0 && suppressPointerClick) return

    // 轻点宠物：把“是否刚从打盹/贴边唤醒”传给回调，由面板连贯展示欢迎语
    const wokeFrom = mode.value === 'sleeping' ? 'sleeping' : dockedSide.value ? 'docked' : null
    if (dockedSide.value) {
      dockedSide.value = null
      const bounds = getRoamBounds(viewport.value, PET_SIZE)
      pos.value = clampPetPos(pos.value, bounds)
      savePetPos(storage, pos.value, null)
    }
    if (mode.value === 'sleeping' || mode.value === 'docked') {
      mode.value = 'idle'
    }
    onTap({ wokeFrom })
  }

  function onPointerCancel(event) {
    if (event.pointerId !== dragStart?.pointerId) return
    dragStart = null
    if (dragged) {
      pos.value = clampPetPos(pos.value, getRoamBounds(viewport.value))
      mode.value = 'idle'
    }
    dragged = false
    scheduleNextRoam()
    resetSleepTimer()
  }

  /** 鼠标在可操作元素外靠近时，豆豆停在光标旁。 */
  function onWindowPointerMove(event) {
    if (event.pointerType !== 'mouse' || motionPaused.value || dragStart || feedbackPose.value !== 'idle') return
    if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return
    const now = performance.now()
    if (now - lastCursorTime < 160) return
    lastCursorTime = now
    const bounds = getRoamBounds(viewport.value, PET_SIZE)
    const follow = computeCursorFollowTarget(pos.value, { x: event.clientX, y: event.clientY }, bounds, PET_SIZE)
    if (!follow) return
    clearTimeout(roamTimer)
    startMoveTo(follow, CURSOR_FOLLOW_SPEED_PX_PER_SEC, 'chasing')
    resetSleepTimer()
  }

  function syncVisualViewport() {
    const view = window.visualViewport
    visualViewport.value = view ? {
      width: view.width,
      height: view.height,
      left: view.offsetLeft,
      top: view.offsetTop
    } : { ...viewport.value, left: 0, top: 0 }
  }

  function syncViewport() {
    viewport.value = { width: window.innerWidth, height: window.innerHeight }
    syncVisualViewport()
    if (target) target = clampPetPos(target, getRoamBounds(viewport.value))
    if (dockedSide.value) {
      const docked = getDockedTransform(dockedSide.value, pos.value.y, viewport.value, PET_SIZE)
      pos.value = { x: docked.x, y: docked.y }
      facing.value = docked.facing
      return
    }
    const bounds = getRoamBounds(viewport.value, PET_SIZE)
    pos.value = clampPetPos(pos.value, bounds)
  }

  function syncMotionPrefs() {
    pageHidden.value = document.hidden
    reducedMotion.value = Boolean(mediaQuery?.matches)
    if (pageHidden.value) clearFeedback()
  }

  watch(isOpen, (opened) => {
    if (opened) {
      stopMove()
      clearTimers()
      clearFeedback()
      mode.value = 'chatting'
    } else {
      mode.value = dockedSide.value ? 'docked' : 'idle'
      scheduleNextRoam()
      resetSleepTimer()
    }
  })

  watch(motionPaused, (paused) => {
    if (paused) {
      stopMove()
      clearTimers()
    } else if (!isOpen.value && mode.value !== 'dragging') {
      scheduleNextRoam()
      resetSleepTimer()
    }
  })

  onMounted(() => {
    syncViewport()
    try { storage = window.sessionStorage } catch { /* 存储不可用时仅保留当前页位置。 */ }
    const saved = loadSavedPetState(storage, viewport.value, PET_SIZE)
    pos.value = saved.pos
    dockedSide.value = saved.dockedSide
    if (saved.dockedSide) {
      mode.value = 'docked'
      facing.value = saved.dockedSide === 'left' ? -1 : 1
    }
    mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') || null
    syncMotionPrefs()
    window.addEventListener('resize', syncViewport)
    window.visualViewport?.addEventListener('resize', syncVisualViewport)
    window.visualViewport?.addEventListener('scroll', syncVisualViewport)
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true })
    document.addEventListener('visibilitychange', syncMotionPrefs)
    mediaQuery?.addEventListener?.('change', syncMotionPrefs)
    scheduleNextRoam()
    resetSleepTimer()
  })

  onBeforeUnmount(() => {
    stopMove()
    clearTimers()
    clearTimeout(bubbleTimer)
    clearTimeout(feedbackTimer)
    window.removeEventListener('resize', syncViewport)
    window.visualViewport?.removeEventListener('resize', syncVisualViewport)
    window.visualViewport?.removeEventListener('scroll', syncVisualViewport)
    window.removeEventListener('pointermove', onWindowPointerMove)
    document.removeEventListener('visibilitychange', syncMotionPrefs)
    mediaQuery?.removeEventListener?.('change', syncMotionPrefs)
  })

  return {
    facing,
    mode,
    bubble,
    bubbleAlign,
    feedbackPose,
    still,
    panelStyle,
    petStyle,
    react,
    clearFeedback,
    onClick,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel
  }
}
