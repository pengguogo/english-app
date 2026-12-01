<!--
  CompanionPanel.vue - 全站漫游学习伙伴（自由移动的迷你豆豆 + 智能锚定对话面板）
  豆豆可漫游、被拖动和贴边停靠，点击后展开对话面板。
  课程答题、通关和绘本到站通过无声动作和气泡反馈。
-->
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../AppButton.vue'
import CompanionMouse from './CompanionMouse.vue'
import CompanionSprite from './CompanionSprite.vue'
import CompanionCandidateCard from './CompanionCandidateCard.vue'
import CompanionExplainCard from './CompanionExplainCard.vue'
import { useAuthStore } from '../../stores/auth'
import { companionReaction } from '../../stores/learningContext'
import { useCompanion, MAX_TEXT } from '../../composables/useCompanion'
import { usePetRoaming } from '../../composables/usePetRoaming'

const auth = useAuthStore()
const route = useRoute()
const c = useCompanion({ auth, router: useRouter() })
const { open, phase, result, topics, error, canReplay, mouseState, quiz } = c
const draft = ref('')
const entry = ref(null)
const panel = ref(null)
const keyboardFocused = ref(false)
const patReaction = ref(false)
const customWelcome = ref('')
let patTimer = null
let patIndex = 0

const STATUS = { openingMic: '正在打开麦克风…', recording: '我在听…', recognizing: '我在听清楚…', thinking: '我想一想…' }
const PET_PAT_REPLIES = ['嘿嘿，摸摸头！', '豆豆准备好了！', '今天想学什么呀？']
const REACTION_TEXT = {
  cheer: '答对啦，真厉害！',
  celebrate: '通关啦，太棒了！',
  encourage: '没关系，再试试看~'
}
const busyPhases = ['openingMic', 'recognizing', 'thinking']
const inputBusy = computed(() => busyPhases.includes(phase.value))
const inputLocked = computed(() => inputBusy.value || phase.value === 'recording')
const routeName = computed(() => String(route.name || ''))

async function toggle(meta = {}) {
  if (open.value) return close()
  clearTimeout(patTimer)
  patReaction.value = true
  patTimer = setTimeout(() => { patReaction.value = false }, 820)
  customWelcome.value = meta.wokeFrom === 'sleeping'
    ? '唔，我醒啦！想聊点什么？'
    : meta.wokeFrom === 'docked'
      ? '我来啦！需要豆豆帮忙吗？'
      : ''
  auth.ensureLoaded()
  void c.openPanel()
  await nextTick()
  panel.value?.focus({ preventScroll: true })
}

const roam = usePetRoaming({
  isOpen: open,
  keyboardFocused,
  routeName,
  onTap: toggle
})

const petVisualState = computed(() => {
  if (open.value) return mouseState.value === 'idle' && patReaction.value ? 'cheer' : mouseState.value
  return roam.feedbackPose.value
})

const bubbleClass = computed(() => [
  'pet-bubble',
  `pet-bubble--h-${roam.bubbleAlign.value.horizontal}`,
  `pet-bubble--v-${roam.bubbleAlign.value.vertical}`
])

const greetingText = computed(() => {
  if (patReaction.value && !customWelcome.value && !result.value?.speech && !error.value && !STATUS[phase.value]) {
    return PET_PAT_REPLIES[patIndex % PET_PAT_REPLIES.length]
  }
  return customWelcome.value || '想学什么？点我说话或打字吧'
})

function send() {
  if (inputLocked.value || !draft.value.trim()) return
  const text = draft.value
  draft.value = ''
  customWelcome.value = ''
  c.submitText(text)
}

function handlePetHead() {
  if (mouseState.value !== 'idle') return
  clearTimeout(patTimer)
  customWelcome.value = ''
  patReaction.value = true
  patIndex++
  patTimer = setTimeout(() => { patReaction.value = false }, 900)
}

function close(restoreFocus = true) {
  if (!open.value) return
  clearTimeout(patTimer)
  patReaction.value = false
  customWelcome.value = ''
  c.closePanel()
  if (restoreFocus) entry.value?.focus({ preventScroll: true })
}

function dismissOnOutsideClick(event) {
  if (panel.value?.contains(event.target) || entry.value?.contains(event.target)) return
  close(false)
}

function onEscape(event) {
  if (!open.value) return
  event.preventDefault()
  event.stopPropagation()
  close()
}

// 响应课程答题/通关/绘本到站的无声情绪联动
watch(companionReaction, (signal) => {
  if (!signal) return
  const text = signal.text || REACTION_TEXT[signal.mood] || ''
  roam.react(text, signal.mood === 'encourage' ? 'hint' : 'cheer')
})

// 切页:停录音和播报、丢弃在途响应,下次开始新会话
watch(() => route.fullPath, () => {
  draft.value = ''
  close(false)
  roam.clearFeedback()
})

onMounted(() => document.addEventListener('click', dismissOnOutsideClick, true))
onBeforeUnmount(() => {
  clearTimeout(patTimer)
  document.removeEventListener('click', dismissOnOutsideClick, true)
  c.cancel()
})
</script>

<template>
  <div class="companion-layer" @keydown.esc="onEscape">
    <section v-if="open" id="companion-panel" ref="panel" class="panel"
      :style="roam.panelStyle.value" role="dialog" aria-label="学习伙伴" tabindex="-1">
      <header class="panel-head">
        <button type="button" class="panel-avatar" aria-label="摸摸豆豆的头"
          :disabled="mouseState !== 'idle'" @click="handlePetHead">
          <CompanionSprite :state="petVisualState" mode="chatting"
            :still="roam.still.value" flat>
            <CompanionMouse :state="petVisualState" :size="56" />
          </CompanionSprite>
        </button>
        <p class="bubble" aria-live="polite">
          <template v-if="error">{{ error.message }}</template>
          <template v-else-if="STATUS[phase]">{{ STATUS[phase] }}</template>
          <template v-else-if="result?.speech">{{ result.speech }}</template>
          <template v-else>{{ greetingText }}</template>
        </p>
        <AppButton variant="ghost" aria-label="关闭学习伙伴" @click="close()">✕</AppButton>
      </header>

      <AppButton v-if="canReplay" variant="primary" size="lg" block @click="c.replay()">
        ▶ 听一听
      </AppButton>

      <div v-if="!inputLocked && result?.candidates?.length" class="cands">
        <CompanionCandidateCard v-for="cand in result.candidates" :key="cand.lessonId ?? cand.route"
          :candidate="cand" @go="c.go" />
      </div>

      <CompanionExplainCard v-if="!inputLocked && result?.explain" :explain="result.explain" :quiz="result.quiz"
        :state="quiz" :learn-more="result.learnMore" @answer="c.answer" @go="c.go" />

      <div v-if="!inputLocked && !result?.explain && (!result?.candidates?.length || result?.type === 'NO_MATCH')" class="topics">
        <button v-for="t in (result?.topics?.length ? result.topics : topics)" :key="t.themeId ?? t.name"
          type="button" class="topic" @click="c.go(t)">
          <img v-if="t.image" :src="t.image" alt="" loading="lazy" />
          <span>{{ t.name }}</span>
        </button>
      </div>

      <AppButton class="mic" size="lg" block
        :variant="phase === 'recording' ? 'warning' : 'primary'"
        :aria-pressed="phase === 'recording'"
        :disabled="inputBusy"
        @click="phase === 'recording' ? c.stopRecording() : c.startRecording()">
        🎤 {{ phase === 'recording' ? '说完了' : error?.kind === 'retry' ? '再说一次' : '说话' }}
      </AppButton>

      <form class="typing" @submit.prevent="send">
        <input v-model="draft" class="typing-input" :maxlength="MAX_TEXT" :disabled="inputLocked"
          placeholder="打字也行" aria-label="想学什么" />
        <AppButton variant="success" :disabled="inputLocked || !draft.trim()" type="submit">发送</AppButton>
      </form>
    </section>

    <!-- 可自由漫游、贴边安静停靠与拖拽的豆豆宠物本体 -->
    <div class="pet-anchor"
      :class="{
        'pet-anchor--dragging': roam.mode.value === 'dragging',
        'pet-anchor--docked': roam.mode.value === 'docked',
        'pet-anchor--chatting': open
      }"
      :style="roam.petStyle.value">
      <span v-if="roam.bubble.value && !open" :class="bubbleClass" aria-hidden="true">
        {{ roam.bubble.value }}
      </span>
      <button ref="entry" type="button" class="pet-entry"
        :aria-expanded="open" :aria-controls="open ? 'companion-panel' : undefined" aria-haspopup="dialog"
        aria-label="学习伙伴豆豆"
        @pointerdown="roam.onPointerDown"
        @pointermove="roam.onPointerMove"
        @pointerup="roam.onPointerUp"
        @lostpointercapture="roam.onPointerCancel"
        @click="roam.onClick"
        @focus="keyboardFocused = $event.currentTarget.matches(':focus-visible')"
        @blur="keyboardFocused = false">
        <CompanionSprite :state="petVisualState" :mode="roam.mode.value"
          :facing="roam.facing.value" :still="roam.still.value">
          <CompanionMouse :state="petVisualState" :size="58" />
        </CompanionSprite>
      </button>
    </div>
  </div>
</template>

<style scoped>
.companion-layer {
  position: fixed;
  inset: 0;
  z-index: 900;
  pointer-events: none;
}
.pet-anchor {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 902;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  will-change: transform;
}
.pet-anchor--dragging {
  z-index: 903;
  transition: none;
}
.pet-anchor--docked {
  opacity: 0.92;
}
.pet-anchor--docked:hover {
  opacity: 1;
}
.pet-entry {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  padding: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  cursor: grab;
}
.pet-anchor--chatting .pet-entry { cursor: pointer; }
.pet-anchor--dragging .pet-entry {
  cursor: grabbing;
}
.pet-entry:focus-visible {
  outline: 3px solid var(--focus-ring);
  outline-offset: 2px;
}
.pet-bubble {
  position: absolute;
  white-space: nowrap;
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  color: var(--text-primary);
  font-size: var(--text-xs);
  font-weight: var(--font-medium);
  box-shadow: var(--shadow-card);
  pointer-events: none;
}
.pet-bubble--v-top { bottom: calc(100% + var(--space-1)); }
.pet-bubble--v-bottom { top: calc(100% + var(--space-1)); }
.pet-bubble--h-center { left: 50%; transform: translateX(-50%); }
.pet-bubble--h-left { left: 0; }
.pet-bubble--h-right { right: 0; }
.pet-anchor--docked .pet-bubble--h-left { left: 20px; }
.pet-anchor--docked .pet-bubble--h-right { right: 20px; }
.panel {
  position: fixed;
  z-index: 901;
  pointer-events: auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  background: var(--bg-page);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-hover);
}
.panel:focus { outline: none; }
.panel > * { flex-shrink: 0; }
.panel-head { display: flex; align-items: center; gap: var(--space-2); }
.panel-head > :last-child { flex: none; }
.panel-avatar {
  flex: none;
  width: 56px;
  height: 56px;
  padding: 0;
  border-radius: var(--radius-pill);
  line-height: 0;
}
.bubble {
  flex: 1;
  overflow-wrap: anywhere;
  margin: 0;
  padding: var(--space-2) var(--space-3);
  background: var(--bg-card);
  border-radius: var(--radius-md);
  font-size: var(--text-base);
  font-weight: var(--font-medium);
  color: var(--text-primary);
}
.cands { display: flex; flex-direction: column; gap: var(--space-2); }
.topics { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-2); }
.topic {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 64px;
  padding: var(--space-2);
  background: var(--bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-card);
  font-size: var(--text-base);
  font-weight: var(--font-bold);
  color: var(--text-primary);
}
.topic img { width: 48px; height: 48px; object-fit: cover; border-radius: var(--radius-sm); }
.typing { display: flex; gap: var(--space-2); }
.typing-input {
  flex: 1;
  min-width: 0;
  min-height: var(--touch-target);
  padding: 0 var(--space-3);
  border: 2px solid var(--border-light);
  border-radius: var(--radius-pill);
  background: var(--bg-card);
  font-size: var(--text-base);
  color: var(--text-primary);
}
@media (prefers-reduced-motion: no-preference) {
  .pet-entry { transition: transform var(--duration-fast) var(--ease-bounce); }
  .pet-entry:hover { transform: scale(1.05); }
  .pet-anchor--dragging .pet-entry { transform: scale(1.06); }
  .pet-anchor--docked { transition: opacity var(--duration-fast) var(--ease-smooth); }
  .panel { animation: panel-in var(--duration-normal) var(--ease-smooth); }
  .pet-bubble { animation: bubble-pop var(--duration-fast) var(--ease-bounce); }
  @keyframes panel-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } }
  @keyframes bubble-pop { from { opacity: 0; scale: 0.92; } }
}
</style>
