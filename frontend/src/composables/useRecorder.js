/**
 * @file useRecorder.js - 录音组合式函数
 * @description 封装浏览器 MediaRecorder API,将录音采集后转换编码为 WAV 格式
 *              (16kHz、16-bit、单声道),以适配后端百度语音评测 API 对音频
 *              格式的硬性要求。对外暴露响应式录音状态与启停方法。
 * @author english-app
 * @since 2026-07-20
 */
import { onScopeDispose, ref } from 'vue'

// ===== WAV 编码常量(百度语音评测要求:16kHz / 16bit / mono)=====
const WAV_SAMPLE_RATE = 16000
const WAV_NUM_CHANNELS = 1
const WAV_BIT_DEPTH = 16
const WAV_HEADER_SIZE = 44

/**
 * 录音组合式函数。
 * 通过 MediaRecorder 采集麦克风音频(webm),再经 AudioContext 解码、
 * 手动编码为符合后端要求的 WAV Blob。
 * @return {{isRecording: import('vue').Ref<boolean>,
 *           start: () => Promise<void>,
 *           stop: () => Promise<Blob|null>,
 *           cancel: () => void}}
 */
export function useRecorder() {
  // 录音状态(响应式),供组件绑定按钮样式与文案
  const isRecording = ref(false)
  let current = null

  /**
   * 启动录音:申请麦克风权限并开始采集。
   * 同一轮授权只发起一次，新一轮录音拥有独立的音轨和解码上下文。
   */
  function start() {
    if (current) return current.started
    const session = { chunks: [] }
    current = session
    session.started = openRecording(session)
    return session.started
  }

  async function openRecording(session) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: WAV_SAMPLE_RATE, channelCount: WAV_NUM_CHANNELS, echoCancellation: true }
      })
      if (current !== session) {
        stopTracks(stream)
        return
      }

      session.stream = stream
      // 浏览器采样可能与请求不同，解码时按 16 kHz 重采样。
      session.context = new AudioContext({ sampleRate: WAV_SAMPLE_RATE })
      session.recorder = new MediaRecorder(stream)
      session.recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) session.chunks.push(data)
      }
      session.recorder.start()
      isRecording.value = true
    } catch (error) {
      if (current !== session) return
      release(session)
      throw error
    }
  }

  /**
   * 结束当前采集，等最后一段数据到齐后编码。
   * @return {Promise<Blob|null>} 编码成功返回 WAV Blob,失败或未录音返回 null
   */
  function stop() {
    const session = current
    const recorder = session?.recorder
    if (!recorder || session.resolveStop) return Promise.resolve(null)
    return new Promise((resolve) => {
      session.resolveStop = resolve
      recorder.onstop = () => finishRecording(session)
      try {
        recorder.stop()
      } catch (error) {
        console.error('结束录音失败:', error)
        resolve(null)
        release(session)
      }
    })
  }

  async function finishRecording(session) {
    const { context, chunks, resolveStop } = session
    stopTracks(session.stream)
    session.stream = null
    try {
      const blob = new Blob(chunks, { type: 'audio/webm' })
      const audioBuffer = await context.decodeAudioData(await blob.arrayBuffer())
      resolveStop(encodeWav(audioBuffer))
    } catch (error) {
      if (current === session) console.error('录音编码失败:', error)
      resolveStop(null)
    } finally {
      release(session)
    }
  }

  /** 取消时丢弃音频，授权请求仍在途时等设备返回后释放音轨。 */
  function cancel() {
    const session = current
    if (!session) return
    session.resolveStop?.(null)
    release(session)
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop())
  }

  function release(session) {
    stopTracks(session.stream)
    session.stream = null
    if (session.recorder) {
      session.recorder.onstop = null
      session.recorder.ondataavailable = null
      session.recorder = null
    }
    if (session.context) {
      void session.context.close().catch(() => {})
      session.context = null
    }
    if (current === session) {
      current = null
      isRecording.value = false
    }
  }

  onScopeDispose(cancel)

  /**
   * 将 AudioBuffer 编码为 WAV(16-bit PCM)Blob。
   * 采样率取自 audioBuffer 实际值(经 AudioContext 重采样后应为 16kHz),
   * 而非硬编码,以提升对浏览器差异的健壮性。
   * @param {AudioBuffer} audioBuffer 解码后的音频缓冲
   * @return {Blob} WAV 格式 Blob
   */
  function encodeWav(audioBuffer) {
    const samples = audioBuffer.getChannelData(0)
    const sampleRate = audioBuffer.sampleRate
    const dataLength = samples.length * 2
    const buffer = new ArrayBuffer(WAV_HEADER_SIZE + dataLength)
    const view = new DataView(buffer)
    writeWavHeader(view, dataLength, sampleRate)
    writePcmSamples(view, samples)
    return new Blob([buffer], { type: 'audio/wav' })
  }

  /**
   * 写入 44 字节 WAV 文件头(RIFF / WAVE / fmt / data)。
   * @param {DataView} view 待写入的数据视图
   * @param {number} dataLength PCM 数据字节数
   * @param {number} sampleRate 实际采样率
   */
  function writeWavHeader(view, dataLength, sampleRate) {
    writeString(view, 0, 'RIFF')
    view.setUint32(4, 36 + dataLength, true)
    writeString(view, 8, 'WAVE')
    writeString(view, 12, 'fmt ')
    view.setUint32(16, 16, true) // fmt 块长度固定 16
    view.setUint16(20, 1, true) // 编码格式:1 = PCM
    view.setUint16(22, WAV_NUM_CHANNELS, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * WAV_NUM_CHANNELS * 2, true) // 字节率
    view.setUint16(32, WAV_NUM_CHANNELS * 2, true) // 块对齐
    view.setUint16(34, WAV_BIT_DEPTH, true)
    writeString(view, 36, 'data')
    view.setUint32(40, dataLength, true)
  }

  /**
   * 将浮点样本(-1~1)写入为 16-bit 有符号整数 PCM 数据。
   * @param {DataView} view 待写入的数据视图
   * @param {Float32Array} samples 单声道浮点样本
   */
  function writePcmSamples(view, samples) {
    let offset = WAV_HEADER_SIZE
    for (let i = 0; i < samples.length; i++) {
      // 先限幅到 [-1,1] 防止溢出,再分别映射负/正区间到 int16
      const s = Math.max(-1, Math.min(1, samples[i]))
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      offset += 2
    }
  }

  /**
   * 向 DataView 写入 ASCII 字符串(用于 WAV 头中的 chunk 标识)。
   * @param {DataView} view 待写入的数据视图
   * @param {number} offset 起始偏移
   * @param {string} str 待写入的字符串
   */
  function writeString(view, offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  return { isRecording, start, stop, cancel }
}
