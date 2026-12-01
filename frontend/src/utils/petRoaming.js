/**
 * @file petRoaming.js - 桌面宠物自由漫游纯逻辑工具
 * @description 负责视口安全边界、落点选取、移动步进、朝向判定、拖拽与贴边停靠识别、
 *              气泡不越界对齐、打盹/光标靠近判定、场景待机短语及位置持久化。
 */

export const PET_SIZE = 72
export const DRAG_THRESHOLD_PX = 8
export const EDGE_DOCK_THRESHOLD_PX = 20
export const SLEEP_IDLE_MS = 28000
export const ROAM_MIN_DELAY_MS = 4500
export const ROAM_MAX_DELAY_MS = 9500
export const ROAM_SPEED_PX_PER_SEC = 108
export const CURSOR_FOLLOW_SPEED_PX_PER_SEC = 148
export const CURSOR_WAKE_DIST = 180
export const CURSOR_STOP_DIST = 56
export const PET_POSITION_STORAGE_KEY = 'companion-pet-pos-v1'

/**
 * 计算视口内宠物左上角允许活动的边界矩形。
 * @param {{width: number, height: number}} viewport 视口宽高
 * @param {number} [size=PET_SIZE] 宠物尺寸
 * @param {{top?: number, right?: number, bottom?: number, left?: number}} [margin] 安全留白
 */
export function getRoamBounds(viewport, size = PET_SIZE, margin = {}) {
  const rightPad = Math.max(0, margin.right ?? 12)
  const bottomPad = Math.max(0, margin.bottom ?? 16)
  const maxX = Math.max(0, viewport.width - size - rightPad)
  const maxY = Math.max(0, viewport.height - size - bottomPad)
  const left = Math.min(maxX, Math.max(0, margin.left ?? 12))
  const top = Math.min(maxY, Math.max(0, margin.top ?? 64))
  return { minX: left, maxX, minY: top, maxY }
}

/** 将坐标钳制到安全活动区内 */
export function clampPetPos(pos, bounds) {
  const x = Number.isFinite(pos?.x) ? pos.x : bounds.maxX
  const y = Number.isFinite(pos?.y) ? pos.y : bounds.maxY
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, x)),
    y: Math.min(bounds.maxY, Math.max(bounds.minY, y))
  }
}

/** 初始停靠位置：默认右下角安全区 */
export function getDefaultPetPos(viewport, size = PET_SIZE, margin = {}) {
  const bounds = getRoamBounds(viewport, size, margin)
  return { x: bounds.maxX, y: bounds.maxY }
}

/**
 * 判断拖动松手时是否贴近左右屏幕边缘（触发「贴边探头安静停靠」）。
 * @param {{x: number, y: number}} pos 宠物当前左上角位置
 * @param {{width: number, height: number}} viewport 视口宽高
 * @param {number} [size=PET_SIZE] 宠物尺寸
 * @returns {'left'|'right'|null}
 */
export function detectEdgeDock(pos, viewport, size = PET_SIZE) {
  const vw = viewport.width
  if (pos.x <= EDGE_DOCK_THRESHOLD_PX) return 'left'
  if (pos.x + size >= vw - EDGE_DOCK_THRESHOLD_PX) return 'right'
  return null
}

/**
 * 计算贴边停靠时的坐标与朝向（露出一大半身子探头，面向屏幕内侧）。
 * @param {'left'|'right'} side 停靠侧
 * @param {number} y 当前纵坐标
 * @param {{width: number, height: number}} viewport 视口宽高
 * @param {number} [size=PET_SIZE] 宠物尺寸
 */
export function getDockedTransform(side, y, viewport, size = PET_SIZE) {
  const bounds = getRoamBounds(viewport, size)
  const clampedY = Math.min(bounds.maxY, Math.max(bounds.minY, y))
  const vw = viewport.width
  const peekOffset = Math.round(size * 0.28)
  if (side === 'left') {
    return { x: -peekOffset, y: clampedY, facing: -1 }
  }
  return { x: vw - size + peekOffset, y: clampedY, facing: 1 }
}

/**
 * 计算宠物头顶气泡的水平与垂直对齐方式，避免在视口边缘被裁切。
 * @param {{x: number, y: number}} pos 宠物左上角位置
 * @param {{width: number, height: number}} viewport 视口宽高
 * @param {number} [size=PET_SIZE] 宠物尺寸
 * @returns {{horizontal: 'left'|'center'|'right', vertical: 'top'|'bottom'}}
 */
export function computeBubbleAlign(pos, viewport, size = PET_SIZE) {
  const vw = viewport.width
  const centerX = pos.x + size / 2
  const horizontal = centerX < 96 ? 'left' : centerX > vw - 96 ? 'right' : 'center'
  const vertical = pos.y < 104 ? 'bottom' : 'top'
  return { horizontal, vertical }
}

/**
 * 选取下一个漫游目标点：偏向四周留白带，且与当前位置距离适中，避免频繁挡住页面中央正文。
 * @param {{x: number, y: number}} current 当前左上角位置
 * @param {{minX: number, maxX: number, minY: number, maxY: number}} bounds 活动边界
 * @param {() => number} [rand=Math.random] 随机数函数
 */
export function pickRoamTarget(current, bounds, rand = Math.random) {
  const spanX = Math.max(0, bounds.maxX - bounds.minX)
  const spanY = Math.max(0, bounds.maxY - bounds.minY)
  if (spanX < 24 && spanY < 24) return clampPetPos(current, bounds)

  const bandX = Math.max(24, spanX * 0.24)
  const bandY = Math.max(24, spanY * 0.22)
  const minDist = Math.min(110, Math.hypot(spanX, spanY) * 0.35)
  const maxDist = Math.max(220, Math.min(460, Math.hypot(spanX, spanY) * 0.72))

  let fallback = { x: bounds.maxX, y: bounds.maxY }
  for (let i = 0; i < 8; i++) {
    const roll = rand()
    let x
    let y
    if (roll < 0.38) {
      x = bounds.minX + rand() * spanX
      y = bounds.maxY - rand() * Math.min(bandY, spanY)
    } else if (roll < 0.76) {
      const onLeft = rand() < 0.5
      x = onLeft
        ? bounds.minX + rand() * Math.min(bandX, spanX)
        : bounds.maxX - rand() * Math.min(bandX, spanX)
      y = bounds.minY + rand() * spanY
    } else {
      x = bounds.minX + rand() * spanX
      y = bounds.minY + rand() * spanY
    }
    const candidate = clampPetPos({ x, y }, bounds)
    const dist = Math.hypot(candidate.x - current.x, candidate.y - current.y)
    fallback = candidate
    if (dist >= minDist && dist <= maxDist) return candidate
  }
  return fallback
}

/**
 * 宠物朝向：沿用 miniPetSprites 约定（精灵默认朝左，facing=1 朝左，facing=-1 镜像朝右）。
 */
export function computeFacing(dx, previous = 1) {
  if (Math.abs(dx) < 2) return previous
  return dx < 0 ? 1 : -1
}

/**
 * 按帧推进宠物坐标，返回新坐标、朝向和是否抵达目标。
 */
export function stepTowards(current, target, speedPxPerSec, dtSec, previousFacing = 1) {
  const dx = target.x - current.x
  const dy = target.y - current.y
  const dist = Math.hypot(dx, dy)
  const facing = computeFacing(dx, previousFacing)
  const step = Math.max(0, speedPxPerSec) * Math.min(Math.max(dtSec, 0), 0.05)
  if (dist <= Math.max(2, step)) {
    return { x: target.x, y: target.y, facing, arrived: true }
  }
  const ratio = step / dist
  return {
    x: current.x + dx * ratio,
    y: current.y + dy * ratio,
    facing,
    arrived: false
  }
}

/** 判定本次指针按下-移动是否构成拖拽（超过阈值） */
export function isDragGesture(start, current, threshold = DRAG_THRESHOLD_PX) {
  return Math.hypot((current?.x ?? 0) - (start?.x ?? 0), (current?.y ?? 0) - (start?.y ?? 0)) >= threshold
}

/**
 * 当鼠标靠近宠物到一定范围时，给出一个停在光标附近但不踩住光标的跟跑落点。
 */
export function computeCursorFollowTarget(petPos, cursor, bounds, size = PET_SIZE) {
  const petCenterX = petPos.x + size / 2
  const petCenterY = petPos.y + size / 2
  const dx = cursor.x - petCenterX
  const dy = cursor.y - petCenterY
  const dist = Math.hypot(dx, dy)
  if (dist > CURSOR_WAKE_DIST || dist <= CURSOR_STOP_DIST) return null
  const ratio = (dist - CURSOR_STOP_DIST) / dist
  return clampPetPos({ x: petPos.x + dx * ratio, y: petPos.y + dy * ratio }, bounds)
}

/** 按当前路由挑选一句安静陪伴短气泡，绝不发声 */
const SCENE_BUBBLES = {
  picturebook: ['我也想听故事~', '这一页好好看！'],
  picturebooks: ['今天挑哪本绘本呀？', '坐上绘本小火车！'],
  lesson: ['专心学，我陪着你~', '有不懂可以点我哦'],
  games: ['加油呀，你一定行！', '我在旁边给你助威~'],
  models: ['哇，这个模型好酷！', '转一转看看细节~'],
  default: ['点我聊聊天呀~', '拖我到边上也能休息哦', '今天想探索什么？']
}

export function pickSceneBubble(routeName, rand = Math.random) {
  const key = routeName && Object.hasOwn(SCENE_BUBBLES, routeName)
    ? routeName
    : String(routeName || '').includes('game') || ['go', 'gomoku', 'flight-chess', 'adventure-chess', 'tic-tac-toe', 'memory-match', 'pattern-play', 'picture-puzzle', 'shape-puzzle'].includes(routeName)
      ? 'games'
      : 'default'
  const list = SCENE_BUBBLES[key]
  return list[Math.floor(rand() * list.length) % list.length]
}

/** 从 sessionStorage 恢复位置（含贴边停靠态），存储损坏或禁用时安全降级 */
export function loadSavedPetState(storage, viewport, size = PET_SIZE, margin = {}) {
  const bounds = getRoamBounds(viewport, size, margin)
  try {
    const raw = storage?.getItem?.(PET_POSITION_STORAGE_KEY)
    if (!raw) return { pos: getDefaultPetPos(viewport, size, margin), dockedSide: null }
    const parsed = JSON.parse(raw)
    if (!Number.isFinite(parsed?.x) || !Number.isFinite(parsed?.y)) {
      return { pos: getDefaultPetPos(viewport, size, margin), dockedSide: null }
    }
    const side = parsed.dockedSide === 'left' || parsed.dockedSide === 'right' ? parsed.dockedSide : null
    if (side) {
      const docked = getDockedTransform(side, parsed.y, viewport, size)
      return { pos: { x: docked.x, y: docked.y }, dockedSide: side }
    }
    return { pos: clampPetPos(parsed, bounds), dockedSide: null }
  } catch {
    return { pos: getDefaultPetPos(viewport, size, margin), dockedSide: null }
  }
}

/** 保存位置与贴边状态到 sessionStorage */
export function savePetPos(storage, pos, dockedSide = null) {
  try {
    if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.y)) return
    storage?.setItem?.(PET_POSITION_STORAGE_KEY, JSON.stringify({
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      dockedSide: dockedSide === 'left' || dockedSide === 'right' ? dockedSide : null
    }))
  } catch {
    // 隐私模式或存储受限时忽略即可
  }
}

export const HIDDEN_PET_ROUTES = new Set([
  'login',
  'register',
  'consent',
  'choose-child',
  'parent-center',
  'agent-records'
])

export function shouldShowRoamingPet(route) {
  if (!route) return false
  if (route.meta?.agentHome) return false
  if (HIDDEN_PET_ROUTES.has(route.name)) return false
  if (route.name === 'picturebook' && route.query?.guide) return false
  return true
}
