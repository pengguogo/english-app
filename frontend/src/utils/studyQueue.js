/** 写入后再发送，收到响应才删除，断网及离页时可以用原事件 ID 重试。 */
export function createStudyQueue(send, uuid, storage) {
  const queue = new Map(storage.read().map(event => [event.eventId, event]))
  let pending = null

  function drain() {
    if (pending) return pending
    for (const event of storage.read()) queue.set(event.eventId, event)
    if (!queue.size) return Promise.resolve()

    pending = Promise.resolve().then(async () => {
      for (const [id, event] of queue) {
        try {
          await send(event)
        } catch (error) {
          // 无效参数不会随网络恢复而修复，保留其余事件继续发送。
          if (error.status !== 400) return false
          console.warn('学习时长事件被拒绝:', error.message)
        }
        storage.remove(id)
        queue.delete(id)
      }
      return true
    }).then(complete => {
      pending = null
      if (complete && queue.size) return drain()
    })
    return pending
  }

  return {
    add(lessonId, studyDate, seconds) {
      while (seconds > 0) {
        const chunk = Math.min(seconds, 30)
        const event = { lessonId, studyDate, seconds: chunk, eventId: uuid() }
        queue.set(event.eventId, event)
        storage.write(event)
        seconds -= chunk
      }
    },
    drain
  }
}

// 独立存每个事件，避免两个标签用同一个数组时相互覆盖。
export function createStudyStorage(getStorage, prefix) {
  return {
    read() {
      try {
        const storage = getStorage()
        return Object.keys(storage).filter(key => key.startsWith(prefix))
          .flatMap(key => {
            try {
              const event = JSON.parse(storage.getItem(key))
              return event?.eventId ? [event] : []
            } catch { return [] }
          })
      } catch { return [] }
    },
    write(event) {
      try { getStorage().setItem(prefix + event.eventId, JSON.stringify(event)) }
      catch { /* 浏览器禁用存储时仍可在当前页内重试。 */ }
    },
    remove(id) {
      try { getStorage().removeItem(prefix + id) } catch { /* 可能已经由其他标签移除。 */ }
    }
  }
}
