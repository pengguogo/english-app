import test from 'node:test'
import assert from 'node:assert/strict'
import { matchGuidedTopic } from '../src/utils/guidedTopics.js'

test('带学口令识别主题并让开放式问题走正常对话', () => {
  assert.equal(matchGuidedTopic('豆豆我想看火车的故事'), 'TRAIN')
  assert.equal(matchGuidedTopic('请带我去看小海龟回家吧'), 'TURTLE')
  assert.equal(matchGuidedTopic('我要听雨天森林邮局的故事'), 'FOREST')
  assert.equal(matchGuidedTopic('海龟为什么要回家'), undefined)
  assert.equal(matchGuidedTopic('森林里的动物'), undefined)
})
