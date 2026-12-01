<!--
  CompanionSprite.vue - 通用迷你豆豆精灵渲染器
  用途: 复用 miniPetSprites 精灵图，渲染静止/跑步/说话/加油/打盹/贴边/被拎起姿态，
        加载失败时通过默认 slot 自动降级到 SVG 豆豆。
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadMiniPet, loadMiniPetRun, paintMiniPet } from './miniPetSprites'

const props = defineProps({
  /** 语义状态: idle | listening | thinking | speaking | cheer | wave | hint | safety */
  state: { type: String, default: 'idle' },
  /** 运动形态: idle | roaming | chasing | dragging | docked | sleeping | chatting */
  mode: { type: String, default: 'idle' },
  /** 朝向: 1 朝左, -1 镜像朝右 */
  facing: { type: Number, default: 1 },
  /** 是否静止（减弱动态效果时） */
  still: Boolean,
  /** 是否隐藏脚底阴影（如作为面板内嵌头像时） */
  flat: Boolean
})

const canvas = ref(null)
const ready = ref(false)
let poses = []
let runFrames = []
let ctx = null
let rafId = 0
let startTime = 0

const isRunning = computed(() => props.mode === 'roaming' || props.mode === 'chasing')
const effectivePose = computed(() => {
  if (isRunning.value) return 'running'
  if (props.mode === 'dragging') return 'wave'
  if (props.mode === 'sleeping') return 'idle'
  return props.state
})

function paint(time = startTime) {
  if (!ctx || !poses.length) return
  const stride = Math.floor(Math.max(0, time - startTime) / 88)
  paintMiniPet(ctx, poses, runFrames, effectivePose.value, stride)
}

function tick(now) {
  if (!isRunning.value || props.still) {
    rafId = 0
    paint()
    return
  }
  paint(now)
  rafId = requestAnimationFrame(tick)
}

function syncLoop() {
  cancelAnimationFrame(rafId)
  rafId = 0
  if (!ready.value) return
  if (isRunning.value && !props.still) {
    startTime = performance.now()
    rafId = requestAnimationFrame(tick)
  } else {
    paint()
  }
}

watch([effectivePose, () => props.still], syncLoop)

onMounted(async () => {
  try {
    poses = await loadMiniPet()
    ctx = canvas.value?.getContext('2d') || null
    if (!ctx) return
    ready.value = true
    syncLoop()
  } catch {
    // 精灵图不可用时显示默认插槽中的 SVG 豆豆
  }
})

watch(isRunning, async (running) => {
  if (!running || runFrames.length) return
  try {
    runFrames = await loadMiniPetRun()
    if (isRunning.value && !props.still) paint(performance.now())
  } catch {
    // 跑步序列不可用时用姿势图中的跑步帧。
  }
}, { immediate: true })

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  ctx = null
})
</script>

<template>
  <span v-show="ready" class="pet-sprite" :data-pose="effectivePose" :data-mode="mode"
    :class="{ still, flat }" :style="{ '--pet-facing': facing }" aria-hidden="true">
    <canvas ref="canvas" width="256" height="256" />
    <span v-if="mode === 'sleeping'" class="zzz">Zzz</span>
  </span>
  <slot v-if="!ready" />
</template>

<style scoped>
.pet-sprite {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.pet-sprite:not(.flat)::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 64%;
  height: 10px;
  transform: translateX(-50%);
  border-radius: var(--radius-pill);
  background: var(--overlay-dark);
  opacity: 0.16;
  filter: blur(3px);
}
.pet-sprite[data-mode='dragging']::after {
  transform: translateX(-50%) scale(0.72);
  opacity: 0.1;
}
.pet-sprite[data-mode='docked']::after {
  opacity: 0.08;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
  transform-origin: center 88%;
  scale: var(--pet-facing) 1;
}
.zzz {
  position: absolute;
  top: -4px;
  right: -2px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--brand-surface-strong);
  color: var(--color-primary);
  font-size: var(--text-xs);
  font-weight: var(--font-bold);
  box-shadow: var(--shadow-soft);
}
@media (prefers-reduced-motion: no-preference) {
  .pet-sprite:not(.still):not(.flat)::after {
    transition: transform var(--duration-fast) var(--ease-smooth), opacity var(--duration-fast) var(--ease-smooth);
  }
  .pet-sprite:not(.still)[data-mode='idle'] canvas,
  .pet-sprite:not(.still)[data-mode='docked'] canvas {
    animation: pet-breathe 3.2s ease-in-out infinite;
  }
  .pet-sprite:not(.still)[data-mode='sleeping'] canvas {
    animation: pet-nap 4s ease-in-out infinite;
  }
  .pet-sprite:not(.still)[data-mode='dragging'] canvas {
    animation: pet-dangle 0.5s ease-in-out infinite alternate;
  }
  .pet-sprite:not(.still)[data-pose='speaking'] canvas {
    animation: pet-speak 1.1s ease-in-out infinite;
  }
  .pet-sprite:not(.still):is([data-pose='cheer'], [data-pose='wave']):not([data-mode='dragging']) canvas {
    animation: pet-hop 0.72s var(--ease-bounce);
  }
  .pet-sprite:not(.still) .zzz {
    animation: pet-zzz 2.4s ease-in-out infinite;
  }
}
@keyframes pet-breathe { 50% { transform: scaleY(1.045); } }
@keyframes pet-nap { 0%, 100% { transform: translateY(3px) scale(1.03, 0.94); } 50% { transform: translateY(4px) scale(1.06, 0.91); } }
@keyframes pet-dangle { from { transform: translateY(-4px) rotate(-6deg); } to { transform: translateY(-4px) rotate(6deg); } }
@keyframes pet-speak { 35% { transform: rotate(-4deg) scaleY(0.98); } 70% { transform: rotate(3deg) scaleY(1.02); } }
@keyframes pet-hop {
  20% { transform: scale(1.06, 0.93); }
  50% { transform: translateY(-14%) rotate(-5deg); }
  80% { transform: scale(1.03, 0.97); }
}
@keyframes pet-zzz {
  0%, 100% { opacity: 0.55; transform: translate(0, 0) scale(0.92); }
  50% { opacity: 1; transform: translate(3px, -5px) scale(1.04); }
}
</style>
