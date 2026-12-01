/**
 * @file learningContext.js - 当前课程学习上下文与无声情绪联动信号
 * @description 课程学习流程在切换学习项时写入 {lessonId, itemIndex}，离开课程页时清空；
 *              同时通过 companionReaction 为全站漫游豆豆提供无声鼓励/欢呼信号（绝不抢音频）。
 */
import { ref } from 'vue'

export const learningContext = ref(null)
/** @type {import('vue').Ref<{mood: string, text: string, id: number} | null>} */
export const companionReaction = ref(null)

let reactionSeq = 0

/**
 * 写入当前学习项;lessonId 无效时视为不在课程中。
 * @param {number|string} lessonId 课程 id
 * @param {number} itemIndex 学习项下标
 */
export function setLearningContext(lessonId, itemIndex) {
  const id = Number(lessonId)
  learningContext.value = Number.isInteger(id) && id > 0
    ? { lessonId: id, itemIndex: Number(itemIndex) || 0 }
    : null
}

/** 离开课程页时清空 */
export function clearLearningContext() {
  learningContext.value = null
}

/**
 * 触发学习伙伴无声情绪反应（如答对欢呼、错题鼓励、通关庆祝）。
 * @param {'cheer'|'encourage'|'celebrate'} mood 情绪类型
 * @param {string} [text] 可选短气泡文案
 */
export function triggerCompanionReaction(mood, text = '') {
  if (!mood) return
  companionReaction.value = { mood, text, id: ++reactionSeq }
}
