<!--
  App.vue - 应用根组件
  用途: 提供全局页面容器,限制最大宽度适配移动端与桌面端。
  作者: english-app
  创建日期: 2026-07-20
-->
<script setup>
import ParentVerifyModal from './components/ParentVerifyModal.vue'
import CompanionPanel from './components/companion/CompanionPanel.vue'
import { shouldShowRoamingPet } from './utils/petRoaming'
</script>

<template>
  <div class="app-container" :class="{ 'app-container--wide': $route.meta.agentHome }">
    <router-view />
    <!-- 家长二次验证弹窗,由 http 拦截器触发 -->
    <ParentVerifyModal />
    <!-- 全站漫游学习伙伴，默认安静、不出声；首页太空舱及家长页隐藏 -->
    <CompanionPanel v-if="shouldShowRoamingPet($route)" />
  </div>
</template>

<style>
.app-container {
  max-width: var(--content-max);
  margin: 0 auto;
  min-height: 100dvh;
  background: var(--bg-page);
  position: relative;
}
.app-container--wide {
  max-width: none;
}
</style>
