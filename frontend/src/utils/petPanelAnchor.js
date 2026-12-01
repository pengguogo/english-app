/**
 * @file petPanelAnchor.js - 对话面板相对宠物的锚定定位与防遮挡停靠计算
 * @description 根据可视区域计算对话面板和宠物的停靠位置。
 */

import { PET_SIZE } from './petRoaming.js'

export const MOBILE_BREAKPOINT = 540
export const PANEL_MAX_WIDTH = 380
export const PANEL_GAP = 12
export const VIEWPORT_PADDING = 12

/**
 * 计算对话面板的位置样式，以及展开期间宠物防遮挡停靠坐标（petDockPos）。
 * @param {{x: number, y: number}} petPos 宠物当前左上角坐标
 * @param {{width: number, height: number}} viewport 视口宽高
 * @param {number} [petSize=PET_SIZE] 宠物宽高
 */
export function computePanelAnchor(petPos, viewport, petSize = PET_SIZE) {
  const vw = viewport.width
  const vh = viewport.height
  const width = Math.min(PANEL_MAX_WIDTH, vw - VIEWPORT_PADDING * 2)

  if (vw <= MOBILE_BREAKPOINT || vh < 420) {
    const left = Math.round((vw - width) / 2)
    const dockY = VIEWPORT_PADDING
    const maxHeight = Math.floor(vh - dockY - petSize - PANEL_GAP - VIEWPORT_PADDING)
    const dockX = petPos.x + petSize / 2 < vw / 2
      ? left + 8
      : left + width - petSize - 8
    return {
      mode: 'sheet',
      placement: 'bottom',
      left,
      bottom: VIEWPORT_PADDING,
      top: null,
      width: Math.round(width),
      maxHeight: Math.max(0, maxHeight),
      petDockPos: {
        x: Math.round(Math.min(vw - petSize - VIEWPORT_PADDING, Math.max(VIEWPORT_PADDING, dockX))),
        y: Math.round(dockY)
      }
    }
  }

  // 若宠物处于贴边探头态（x 超出安全边界），展开面板时先拉回可视区边缘
  const safePetX = Math.min(vw - petSize - VIEWPORT_PADDING, Math.max(VIEWPORT_PADDING, petPos.x))
  const safePetY = Math.min(vh - petSize - VIEWPORT_PADDING, Math.max(VIEWPORT_PADDING, petPos.y))
  const petCenterX = safePetX + petSize / 2
  const petCenterY = safePetY + petSize / 2
  const placeAbove = petCenterY > vh * 0.45

  const preferLeft = petCenterX > vw / 2
    ? safePetX + petSize - width
    : safePetX
  const left = Math.round(
    Math.min(vw - width - VIEWPORT_PADDING, Math.max(VIEWPORT_PADDING, preferLeft))
  )

  if (placeAbove) {
    const bottom = Math.round(vh - safePetY + PANEL_GAP)
    const available = vh - bottom - VIEWPORT_PADDING
    if (available >= 300) {
      return {
        mode: 'popover',
        placement: 'top',
        left,
        top: null,
        bottom,
        width: Math.round(width),
        maxHeight: Math.min(560, Math.round(available)),
        petDockPos: { x: Math.round(safePetX), y: Math.round(safePetY) }
      }
    }
  }

  const top = Math.min(
    Math.floor(vh - 300 - VIEWPORT_PADDING),
    Math.round(safePetY + petSize + PANEL_GAP)
  )
  const availableBelow = vh - top - VIEWPORT_PADDING
  const dockY = Math.min(safePetY, top - petSize - PANEL_GAP)
  return {
    mode: 'popover',
    placement: 'bottom',
    left,
    top,
    bottom: null,
    width: Math.round(width),
    maxHeight: Math.min(560, Math.floor(availableBelow)),
    petDockPos: { x: Math.round(safePetX), y: Math.round(dockY) }
  }
}
