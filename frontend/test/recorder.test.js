import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { effectScope, onScopeDispose, ref } from 'vue'

const source = readFileSync(new URL('../src/composables/useRecorder.js', import.meta.url), 'utf8')
  .replace(/^import .*\n/gm, '').replace('export function', 'function')

function setup(failure) {
  const prompts = [], recorders = [], contexts = []
  function allow(index) {
    const track = { readyState: 'live', stop() { this.readyState = 'ended' } }
    prompts[index]({ getTracks: () => [track] })
    return track
  }

  class AudioContext {
    constructor() {
      if (failure === 'context') throw new Error('启动失败')
      this.closed = false
      contexts.push(this)
    }
    async close() { this.closed = true }
    async decodeAudioData() {
      return { sampleRate: 16000, getChannelData: () => new Float32Array([-0.5, 0.5]) }
    }
  }

  class MediaRecorder {
    constructor() {
      if (failure === 'recorder') throw new Error('启动失败')
      recorders.push(this)
    }
    start() {
      if (failure === 'start') throw new Error('启动失败')
    }
    stop() {}
    complete() {
      this.ondataavailable?.({ data: new Blob(['音频']) })
      this.onstop?.()
    }
  }

  const useRecorder = runInNewContext(`${source}\nuseRecorder`, {
    ref, onScopeDispose, Blob, AudioContext, MediaRecorder,
    navigator: { mediaDevices: { getUserMedia: () => new Promise(resolve => prompts.push(resolve)) } }
  })
  const scope = effectScope()
  return { recorder: scope.run(useRecorder), prompts, allow, contexts, recorders, scope }
}

for (const failure of ['context', 'recorder', 'start']) {
  test(`录音初始化失败时释放已授权的音轨（${failure}）`, async () => {
    const { recorder, allow, contexts } = setup(failure)
    const started = recorder.start()
    const track = allow(0)
    await assert.rejects(started, /启动失败/)
    assert.equal(track.readyState, 'ended')
    assert.ok(contexts.every(context => context.closed))
    assert.equal(recorder.isRecording.value, false)
  })
}

test('授权期间只申请一次，取消后迟到的旧音轨独立释放', async () => {
  const { recorder, prompts, allow, contexts, recorders } = setup()
  const first = recorder.start()
  assert.equal(recorder.start(), first)
  assert.equal(prompts.length, 1)
  recorder.cancel()

  const second = recorder.start()
  const activeTrack = allow(1)
  await second
  const abandonedTrack = allow(0)
  await first
  assert.equal(abandonedTrack.readyState, 'ended')
  assert.equal(activeTrack.readyState, 'live')
  assert.equal(recorders.length, 1)

  const wav = recorder.stop()
  assert.equal(await recorder.stop(), null)
  recorders[0].complete()
  const blob = await wav
  assert.equal(blob.type, 'audio/wav')
  assert.equal(new DataView(await blob.arrayBuffer()).getUint32(24, true), 16000)
  assert.equal(activeTrack.readyState, 'ended')
  assert.equal(contexts[0].closed, true)
})

test('组件离开时立即结束已开始的录音并丢弃待编码音频', async () => {
  const { recorder, allow, contexts, recorders, scope } = setup()
  const started = recorder.start()
  const track = allow(0)
  await started
  const encoded = recorder.stop()
  scope.stop()
  recorders[0].complete()
  assert.equal(track.readyState, 'ended')
  assert.equal(await encoded, null)
  assert.equal(contexts[0].closed, true)
  assert.equal(recorder.isRecording.value, false)
})

test('组件离开时尚未授权，设备返回后关闭音轨', async () => {
  const { recorder, allow, recorders, scope } = setup()
  const started = recorder.start()
  scope.stop()
  const track = allow(0)
  await started
  assert.equal(track.readyState, 'ended')
  assert.equal(recorders.length, 0)
})
