import http, { xsrfHeaders } from './http'

export const getGameAccess = () => http.get('/games/access')

// keepalive 允许离页时仍发送不足15秒的尾段；事件ID用于服务端去重。
export async function recordStudyTime(event) {
  const response = await fetch('/api/v1/games/study-time', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...xsrfHeaders() }, keepalive: true,
    signal: AbortSignal.timeout?.(5000), body: JSON.stringify(event)
  })
  const result = await response.json()
  if (!response.ok || result.code !== 200) {
    const error = new Error(result.message || '记录学习时长失败')
    error.status = response.status
    throw error
  }
  return result.data
}

// 密码错误 403/4032、锁定 401/4012,由调用方按 code 提示,不走全局 401 跳转
export const unlockGames = (password) =>
  http.post('/games/unlock', { password }, { skipAuthRedirect: true })
