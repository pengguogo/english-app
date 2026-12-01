import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PET_SIZE,
  getRoamBounds,
  clampPetPos,
  getDefaultPetPos,
  detectEdgeDock,
  getDockedTransform,
  computeBubbleAlign,
  pickRoamTarget,
  pickSceneBubble,
  computeFacing,
  stepTowards,
  isDragGesture,
  computeCursorFollowTarget,
  loadSavedPetState,
  savePetPos,
  shouldShowRoamingPet
} from '../src/utils/petRoaming.js'
import { computePanelAnchor } from '../src/utils/petPanelAnchor.js'
import { companionReaction, triggerCompanionReaction } from '../src/stores/learningContext.js'

test('安全边界与钳制保证宠物始终留在视口内', () => {
  const bounds = getRoamBounds({ width: 390, height: 844 })
  assert.equal(bounds.minX, 12)
  assert.equal(bounds.maxX, 390 - PET_SIZE - 12)
  assert.equal(bounds.minY, 64)
  assert.equal(bounds.maxY, 844 - PET_SIZE - 16)

  assert.deepEqual(clampPetPos({ x: -100, y: 9999 }, bounds), { x: bounds.minX, y: bounds.maxY })
  assert.deepEqual(clampPetPos({ x: 9999, y: 0 }, bounds), { x: bounds.maxX, y: bounds.minY })
  assert.deepEqual(getDefaultPetPos({ width: 390, height: 844 }), { x: bounds.maxX, y: bounds.maxY })
})

test('随机漫游落点落在边界内且有实际位移', () => {
  const bounds = getRoamBounds({ width: 1024, height: 768 })
  const current = { x: bounds.maxX, y: bounds.maxY }
  let seed = 0.13
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280
    return seed / 233280
  }
  for (let i = 0; i < 20; i++) {
    const target = pickRoamTarget(current, bounds, rand)
    assert.ok(target.x >= bounds.minX && target.x <= bounds.maxX)
    assert.ok(target.y >= bounds.minY && target.y <= bounds.maxY)
    assert.ok(Math.hypot(target.x - current.x, target.y - current.y) > 0)
  }
})

test('移动步进正确更新坐标、朝向与到达判定', () => {
  assert.equal(computeFacing(-20, -1), 1)
  assert.equal(computeFacing(20, 1), -1)
  assert.equal(computeFacing(1, -1), -1)

  const mid = stepTowards({ x: 100, y: 100 }, { x: 200, y: 100 }, 100, 0.05, 1)
  assert.equal(mid.arrived, false)
  assert.equal(mid.facing, -1)
  assert.equal(mid.x, 105)
  assert.equal(mid.y, 100)

  const end = stepTowards({ x: 198, y: 100 }, { x: 200, y: 100 }, 100, 0.05, -1)
  assert.equal(end.arrived, true)
  assert.equal(end.x, 200)
})

test('拖拽阈值区分轻点与拖拽', () => {
  assert.equal(isDragGesture({ x: 100, y: 100 }, { x: 104, y: 103 }), false)
  assert.equal(isDragGesture({ x: 100, y: 100 }, { x: 110, y: 100 }), true)
})

test('光标跟跑仅在近距离范围内触发且停在光标旁不踩住目标', () => {
  const bounds = getRoamBounds({ width: 1200, height: 800 })
  const petPos = { x: 500, y: 500 }

  assert.equal(computeCursorFollowTarget(petPos, { x: 100, y: 100 }, bounds), null)
  assert.equal(computeCursorFollowTarget(petPos, { x: 560, y: 536 }, bounds), null)

  const target = computeCursorFollowTarget(petPos, { x: 660, y: 536 }, bounds)
  assert.ok(target !== null)
  assert.ok(target.x > petPos.x)
  assert.ok(target.x + PET_SIZE / 2 < 660)
})

test('拖到左右边缘触发贴边探头停靠，且朝向屏幕内侧', () => {
  const viewport = { width: 1000, height: 700 }
  assert.equal(detectEdgeDock({ x: 8, y: 300 }, viewport), 'left')
  assert.equal(detectEdgeDock({ x: 920, y: 300 }, viewport), 'right')
  assert.equal(detectEdgeDock({ x: 400, y: 300 }, viewport), null)

  const leftDock = getDockedTransform('left', 300, viewport)
  assert.ok(leftDock.x < 0)
  assert.equal(leftDock.facing, -1)

  const rightDock = getDockedTransform('right', 300, viewport)
  assert.ok(rightDock.x + PET_SIZE > viewport.width)
  assert.equal(rightDock.facing, 1)
})

test('宠物气泡在左右与顶部边缘自动切换对齐方向避免裁切', () => {
  const viewport = { width: 1000, height: 700 }
  assert.deepEqual(computeBubbleAlign({ x: 12, y: 70 }, viewport), { horizontal: 'left', vertical: 'bottom' })
  assert.deepEqual(computeBubbleAlign({ x: 910, y: 300 }, viewport), { horizontal: 'right', vertical: 'top' })
  assert.deepEqual(computeBubbleAlign({ x: 480, y: 300 }, viewport), { horizontal: 'center', vertical: 'top' })
})

test('位置持久化支持普通坐标与贴边停靠态恢复及损坏容错', () => {
  const store = new Map()
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v)
  }
  const viewport = { width: 800, height: 600 }
  savePetPos(storage, { x: 200.4, y: 300.6 })
  assert.deepEqual(loadSavedPetState(storage, viewport).pos, { x: 200, y: 301 })

  savePetPos(storage, { x: 760, y: 240 }, 'right')
  const restoredDock = loadSavedPetState(storage, viewport)
  assert.equal(restoredDock.dockedSide, 'right')
  assert.ok(restoredDock.pos.x + PET_SIZE > viewport.width)

  storage.setItem('companion-pet-pos-v1', '{broken')
  assert.deepEqual(loadSavedPetState(storage, viewport).pos, getDefaultPetPos(viewport))
})

test('路由显示规则：首页太空舱、引导绘本与家长页隐藏，其余儿童页显示', () => {
  assert.equal(shouldShowRoamingPet({ name: 'home', meta: { agentHome: true }, query: {} }), false)
  assert.equal(shouldShowRoamingPet({ name: 'parent-center', meta: {}, query: {} }), false)
  assert.equal(shouldShowRoamingPet({ name: 'login', meta: {}, query: {} }), false)
  assert.equal(shouldShowRoamingPet({ name: 'agent-records', meta: {}, query: {} }), false)
  assert.equal(shouldShowRoamingPet({ name: 'picturebook', meta: {}, query: { guide: '1' } }), false)

  assert.equal(shouldShowRoamingPet({ name: 'library', meta: {}, query: {} }), true)
  assert.equal(shouldShowRoamingPet({ name: 'lesson', meta: {}, query: {} }), true)
  assert.equal(shouldShowRoamingPet({ name: 'picturebook', meta: {}, query: {} }), true)
  assert.equal(shouldShowRoamingPet({ name: 'games', meta: {}, query: {} }), true)
})

test('对话面板锚定：桌面跟随宠物上下展开、贴边宠物拉回可视区，窄屏宠物自动让位不遮挡底部面板', () => {
  const bottomRight = computePanelAnchor({ x: 1100, y: 680 }, { width: 1280, height: 800 })
  assert.equal(bottomRight.mode, 'popover')
  assert.equal(bottomRight.placement, 'top')
  assert.ok(bottomRight.bottom > 0)
  assert.ok(bottomRight.left >= 12 && bottomRight.left + bottomRight.width <= 1280 - 12)

  // 贴右边探头的宠物点开时自动拉回安全区内
  const dockedRight = computePanelAnchor({ x: 1230, y: 650 }, { width: 1280, height: 800 })
  assert.ok(dockedRight.petDockPos.x + PET_SIZE <= 1280 - 12)

  // 手机窄屏即使宠物停在底部，展开面板时也自动上移避开底部面板
  const mobile = computePanelAnchor({ x: 300, y: 740 }, { width: 390, height: 844 })
  assert.equal(mobile.mode, 'sheet')
  assert.equal(mobile.placement, 'bottom')
  assert.ok(mobile.petDockPos.y < 80)
})

test('键盘、横屏和窄窗改变可视区域后，面板留在屏内并避开豆豆', () => {
  for (const viewport of [
    { width: 280, height: 265 },
    { width: 760, height: 305 },
    { width: 1024, height: 421 }
  ]) {
    for (const y of [20, 144, 325]) {
      const anchor = computePanelAnchor({ x: 235, y }, viewport)
      const top = anchor.top ?? viewport.height - anchor.bottom - anchor.maxHeight
      assert.ok(anchor.left >= 12 && anchor.left + anchor.width <= viewport.width - 12)
      assert.ok(top >= 12 && top + anchor.maxHeight <= viewport.height - 12)
      assert.ok(anchor.petDockPos.y >= 12)
      assert.ok(anchor.petDockPos.y + PET_SIZE <= top || anchor.petDockPos.y >= top + anchor.maxHeight)
    }
  }
})

test('场景待机气泡与无声情绪联动信号正常工作', () => {
  assert.ok(pickSceneBubble('picturebook', () => 0).includes('故事'))
  assert.ok(pickSceneBubble('gomoku', () => 0).length > 0)

  triggerCompanionReaction('cheer', '答对啦！')
  assert.equal(companionReaction.value.mood, 'cheer')
  assert.equal(companionReaction.value.text, '答对啦！')
  const firstId = companionReaction.value.id
  triggerCompanionReaction('celebrate', '通关啦！')
  assert.ok(companionReaction.value.id > firstId)
})
