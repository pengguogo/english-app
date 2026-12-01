<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackBar from '../components/BackBar.vue'
import AppButton from '../components/AppButton.vue'
import MimiMascot from '../components/MimiMascot.vue'
import PicturebookActivity from '../components/picturebooks/PicturebookActivity.vue'
import LessonReview from '../components/lesson-templates/LessonReview.vue'
import { useStudyTimer } from '../composables/useStudyTimer'
import TrainTrack from '../components/picturebooks/TrainTrack.vue'
import { usePicturebookJourney } from '../composables/usePicturebookJourney'
import { advanceJourney } from '../api/agent'
const route = useRoute()
const router = useRouter()
const interactive = ref(true)
const calm = ref(false)
const autoRead = ref(false)
const { lessons, completedIds, active, index, lesson, item, loading, error, saving, saveError, needLogin, bookmarkError,
  arrival, reviewing, allComplete, load, start, resume, move, answer, finish, timetable } = usePicturebookJourney(route)
useStudyTimer(computed(() => active.value >= 0 && !!lesson.value && !loading.value && !arrival.value),
  computed(() => lesson.value?.id))
const guided = computed(() => typeof route.query.guide === 'string' && typeof route.query.lesson === 'string')
const sendingReturn = ref(false)
const returnError = ref('')
const returned = ref(false)

async function reportArrival() {
  if (!guided.value || !arrival.value || Number(route.query.lesson) !== lesson.value?.id || sendingReturn.value || returned.value) return
  sendingReturn.value = true
  returnError.value = ''
  try {
    const topic = typeof route.query.topic === 'string' ? route.query.topic : undefined
    const screen = await advanceJourney('RETURN', route.query.guide, undefined, topic)
    returned.value = screen?.step === 'RECAP' || screen?.step === 'DONE'
    if (!returned.value && screen?.step === 'BOOK') returnError.value = '还没把到站结果交给豆豆，再试一次。'
  } catch {
    returnError.value = '暂时连不上豆豆，再试一次。'
  } finally {
    sendingReturn.value = false
  }
}

async function backToGuide() {
  await reportArrival()
  if (!returnError.value) router.push({
    name: 'home',
    query: { from: returned.value ? 'picturebook' : undefined, 'pet-preview': route.query['pet-preview'] }
  })
}

function next() { index.value < lesson.value.content.items.length - 1 ? move(1) : finish() }
const bookTitle = computed(() => lessons.value[0]?.content.bookTitle || '绘本小火车')
const bookCover = computed(() => lessons.value[0]?.content.items.find((entry) => !entry.image?.includes('train-station'))?.image || '/images/picturebooks/train-station.jpg')
function begin(position = null) {
  autoRead.value = true
  position === null ? resume() : start(position)
}
</script>

<template>
  <main class="book-journey">
    <BackBar title-tag="span" :title="active < 0 ? '绘本出发站' : '绘本小火车'" @back="guided ? router.push({ name: 'home' }) : active < 0 ? router.push('/picturebooks') : timetable()" />
    <p v-if="loading" role="status">车票准备中…</p>
    <section v-else-if="error" role="alert"><p>{{ error }}</p><AppButton @click="load">重新加载</AppButton></section>
    <template v-else>
      <header class="journey-heading"><span class="eyebrow">看图 · 听故事 · 跟着说</span><h1>{{ bookTitle }}</h1></header>
      <section v-if="active < 0" class="departure">
        <img class="hero-train" :src="bookCover" :alt="`${bookTitle}封面`" />
        <div class="departure-copy"><h2>{{ allComplete ? '整本车票已集齐！再开一趟吧。' : '你好，小司机。列车等你发车！' }}</h2>
          <p>点图片听故事，听问题选图片，再跟着说一句英语。</p>
          <AppButton size="lg" variant="success" @click="begin()"><span aria-hidden="true">🔊</span>{{ allComplete ? '再听一遍' : '开始讲故事' }}</AppButton>
        </div>
        <div class="station-list"><AppButton v-for="(entry, position) in lessons" :key="entry.id" class="station" variant="ghost" @click="begin(position)">
          <span class="station-number" aria-hidden="true">{{ completedIds.includes(entry.id) ? '✓' : ['📖','👀','🎤'][position] }}</span><span>{{ entry.name }}<small>{{ completedIds.includes(entry.id) ? '已经完成 · 可以重玩' : '点这里开始' }}</small></span>
        </AppButton></div>
      </section>
      <section v-else-if="arrival" class="arrival">
        <MimiMascot variant="celebrate" size="md" />
        <p class="eyebrow">故事车票</p><h2>{{ allComplete ? '整本故事都听完啦！' : '叮咚！这一站完成啦！' }}</h2>
        <div class="souvenir"><img :src="bookCover" :alt="`${bookTitle}纪念车票`" /><div><strong>{{ bookTitle }}</strong><p>{{ completedIds.length }} / {{ lessons.length }} 枚到站印章</p><span v-for="(entry, position) in lessons" :key="entry.id" class="stamp">{{ completedIds.includes(entry.id) ? '✓' : '○' }} {{ position + 1 }} 站</span></div></div>
        <p>会听、会观察，还愿意开口。谢谢小司机的努力！</p>
        <p v-if="needLogin" class="login-tip">家长登录后可以保存进度 <RouterLink :to="{ path: '/login', query: { redirect: route.fullPath } }">去登录</RouterLink></p>
        <p v-if="returnError" role="alert">{{ returnError }}</p>
        <AppButton v-if="guided" size="lg" :disabled="sendingReturn" @click="backToGuide">
          {{ sendingReturn ? '正在联系豆豆…' : '回到豆豆' }}
        </AppButton>
        <div v-else class="arrival-actions"><AppButton v-if="active + 1 < lessons.length" variant="success" @click="start(active + 1)">下一大站 →</AppButton><AppButton variant="ghost" @click="timetable">返回路线 / 再开一趟</AppButton></div>
      </section>
      <LessonReview v-else-if="reviewing && lesson" :key="lesson.id" :lesson-id="lesson.id" :saving="saving" :save-error="saveError" @passed="finish(true)" />
      <template v-else-if="lesson && item">
        <div class="journey-toolbar"><strong>{{ lesson.name }}</strong><details><summary>家长设置</summary><div><label><input v-model="autoRead" type="checkbox" /> 翻页自动带读</label><label><input v-model="interactive" type="checkbox" /> 故事途中提问</label><label><input v-model="calm" type="checkbox" /> 关闭火车动效</label></div></details></div>
        <TrainTrack :step="index" :total="lesson.content.items.length" :calm="calm" />
        <PicturebookActivity :key="`${lesson.id}:${index}`" :item="item" :quiz="lesson.type === 'QUIZ'" :interactive="interactive" :auto-read="autoRead" :first="index === 0" :last="index === lesson.content.items.length - 1" :saving="saving" @next="next" @prev="move(-1)" @answer="answer" />
        <div v-if="saveError" class="save-error" role="alert"><p>{{ saveError }}</p><AppButton :disabled="saving" @click="finish(true)">重试保存</AppButton></div>
      </template>
      <p v-if="bookmarkError" role="status">{{ bookmarkError }}</p>
    </template>
  </main>
</template>

<style scoped>
.book-journey { max-width: 1060px; margin: auto; padding: var(--space-4); color: var(--text-primary); }
.journey-heading { margin-bottom: var(--space-5); }.eyebrow { color: var(--text-secondary); font-size: var(--text-xs); letter-spacing: .1em; }h1 { font-size: var(--text-lg); margin-top: var(--space-2); } h2 { font-size: var(--text-lg); line-height: 1.5; }
.departure { background: var(--bg-card); border: 1px solid var(--border-light); border-radius: var(--radius-lg); overflow: hidden; }
.hero-train { width: 100%; max-height: 340px; object-fit: cover; object-position: center 65%; display: block; }
.departure-copy { padding: var(--space-6); }.departure-copy p { margin: var(--space-3) 0 var(--space-5); color: var(--text-secondary); line-height: 1.7; }
.station-list { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); padding: 0 var(--space-6) var(--space-6); gap: var(--space-3); }
.station-list .station { justify-content: start; white-space: normal; border: 1px solid var(--border-light); border-radius: var(--radius-md); text-align: left; padding: var(--space-4); }
.station-number { font-size: var(--text-lg); color: var(--subject-math); }.station small { display: block; color: var(--text-secondary); font-size: var(--text-xs); margin-top: var(--space-2); }
.journey-toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--space-3); font-size: var(--text-sm); }.journey-toolbar summary { min-height: var(--touch-target); cursor: pointer; color: var(--color-primary); }.journey-toolbar details > div { display: flex; flex-wrap: wrap; gap: var(--space-3); }.journey-toolbar label { display: flex; gap: var(--space-1); align-items: center; min-height: var(--touch-target); color: var(--text-secondary); }
.login-tip { color: var(--text-secondary); font-size: var(--text-sm); } .login-tip a { color: var(--color-primary); font-weight: var(--font-medium); }
.arrival { text-align: center; padding: var(--space-6); border: 2px dashed var(--color-warning); border-radius: var(--radius-lg); background: var(--gradient-warm); }.arrival > p { margin: var(--space-4) 0; }
.souvenir { display: flex; max-width: 640px; margin: var(--space-5) auto; text-align: left; border-radius: var(--radius-md); overflow: hidden; background: var(--bg-card); box-shadow: var(--shadow-card); }.souvenir img { width: 40%; object-fit: cover; }.souvenir > div { padding: var(--space-5); }.souvenir p { margin: var(--space-3) 0; }.stamp { display: inline-block; border: 1px dashed var(--subject-math); padding: var(--space-2); margin: var(--space-1); border-radius: var(--radius-sm); color: var(--text-primary); }
.arrival-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-3); }.save-error { margin: var(--space-5) 0; color: var(--text-primary); }
@media(max-width: 650px) { .station-list { grid-template-columns: 1fr; }.hero-train { height: 220px; }.departure-copy { padding: var(--space-4); }.souvenir { flex-direction: column; }.souvenir img { width: 100%; max-height: 170px; }.arrival { padding: var(--space-4); } }
</style>
