export const guidedTopics = [
  { id: 'TRAIN', title: '火车探险', names: /^(?:小?火车(?:的?(?:探险|故事))?|苹果坐上小火车)$/ },
  { id: 'TURTLE', title: '海龟探险', names: /^(?:大海|小?海龟(?:的?(?:探险|故事)|回家)?)$/ },
  { id: 'FOREST', title: '森林邮局', names: /^(?:雨天)?森林邮局(?:的故事)?$/ }
]

export function matchGuidedTopic(text) {
  const name = text
    .replace(/^(?:豆豆)?(?:我想要?|想|我要|可以|我们|一起|请)?(?:带我)?(?:看|听|学|了解|去看|去学|找|讲|探索|开始|继续)?(?:一下|一看|一听|关于)?/, '')
    .replace(/(?:吗|吧|呀|啦)$/, '')
  return guidedTopics.find(topic => topic.names.test(name))?.id
}
