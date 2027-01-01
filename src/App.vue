<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick, watch } from 'vue'
import type { Ref } from 'vue'
import {
  prefs,
  t,
  bi,
  ui,
  view,
  page,
  mobile,
  level,
  tiers,
  levelLabels,
  changeLanguage,
  dismiss,
  openModal,
  historyStep,
  restoreScroll,
  setLanguage,
} from './state.ts'
import type { Page } from './state.ts'
import { chapterNavigation } from './chapter-navigation.ts'
import Sidebar from './components/Sidebar.vue'
import ToolButton from './components/ToolButton.vue'
import Glyph from './components/Glyph.vue'
import MapStage from './components/MapStage.vue'
import BookPage from './components/BookPage.vue'
import Album from './components/Album.vue'
import Guide from './components/Guide.vue'
import GuideStart from './components/GuideStart.vue'
import Planner from './components/Planner.vue'
import Overlay from './components/Overlay.vue'
import Welcome from './components/Welcome.vue'
import Companion from './components/Companion.vue'
import { reading, chooseReading } from './reading.ts'
import { modes } from './domain/reading.ts'
import { readText as read } from './i18n/reading.ts'

const pages: Page[] = ['map', 'guide', 'gallery', 'achievements', 'plan']
const shortPage = (item: Page): string => t(`${item}Short`)
interface SidebarHandle {
  focusField: () => void
  focusChapters: () => void
}
const sidebar: Ref<SidebarHandle | null> = ref(null)
const holder: Ref<HTMLElement | null> = ref(null)
function openTab(item: Page): void {
  if (item === 'guide') chapterNavigation.openGuideTab?.()
  else page(item)
}
function focusSearch(): void {
  ui.collapsed = false
  ui.menu = mobile.value
  void nextTick((): void => {
    sidebar.value?.focusField()
  })
}
function focusChapters(): void {
  ui.collapsed = false
  ui.menu = mobile.value
  void nextTick((): void => {
    sidebar.value?.focusChapters()
  })
}
function keyboard(ev: KeyboardEvent): void {
  if (ui.modal || !reading.chosen) return
  if (ev.target instanceof HTMLElement && ev.target.matches('input,textarea,select')) return
  if (ev.key === 'Escape') {
    if (ui.popover || ui.search || ui.menu) dismiss()
    else view.inspect = false
  }
  if (((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') || ev.key === '/') {
    ev.preventDefault()
    focusSearch()
  }
  if (ev.altKey && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
    ev.preventDefault()
    historyStep(ev.key === 'ArrowLeft' ? -1 : 1)
  }
}
function outside(ev: PointerEvent): void {
  if (ui.popover && ev.target instanceof Node && !holder.value?.contains(ev.target)) ui.popover = false
}
watch(mobile, (): void => {
  ui.menu = false
})
onMounted((): void => {
  document.addEventListener('keydown', keyboard)
  document.addEventListener('pointerdown', outside)
  restoreScroll()
})
onUnmounted((): void => {
  document.removeEventListener('keydown', keyboard)
  document.removeEventListener('pointerdown', outside)
})
</script>
<template>
  <Welcome v-if="!reading.chosen" />
  <div v-else class="shell" :class="{ collapsed: ui.collapsed, 'menu-open': ui.menu }">
    <div v-if="mobile && ui.menu" class="shade" @click="dismiss" />
    <Sidebar ref="sidebar" />
    <main class="workspace" :inert="mobile && ui.menu" @pointerdown="ui.search = ''">
      <div v-if="mobile" class="mobile-brand">
        <ToolButton icon="menu" :label="t('openMenu')" :size="24" @click="ui.menu = true" />
        <strong>{{ t('title') }}</strong>
        <div class="princess" aria-hidden="true"></div>
        <ToolButton icon="search" :label="t('openSearch')" :size="22" @click="focusSearch" />
        <button class="mobile-language" :aria-label="t('language')" @click="changeLanguage">
          {{ prefs.lang === 'zh' ? 'EN' : '中' }}
        </button>
        <ToolButton
          :icon="prefs.dark ? 'sun' : 'moon'"
          :label="t('theme')"
          @click="prefs.dark = !prefs.dark"
        />
      </div>
      <header class="topbar">
        <ToolButton
          v-if="!mobile"
          class="panel-toggle"
          icon="panel"
          :label="ui.collapsed ? t('openMenu') : t('collapse')"
          @click="ui.collapsed = !ui.collapsed"
        />
        <nav class="main-tabs" :aria-label="t('guidance')">
          <button
            v-for="item in pages"
            :key="item"
            :data-page="item"
            :aria-label="t(item)"
            :aria-current="view.page === item ? 'page' : undefined"
            @click="openTab(item)"
          >
            <Glyph :name="item" :size="mobile ? 19 : 18" /><span>{{
              mobile ? shortPage(item) : t(item)
            }}</span>
          </button>
        </nav>
        <div class="top-actions">
          <div class="reveal" ref="holder">
            <button
              :class="{ limited: prefs.level < 4 }"
              :aria-label="t('spoiler')"
              :aria-expanded="ui.popover"
              :title="t('spoiler')"
              @click="ui.popover = !ui.popover"
            >
              <Glyph :name="prefs.level === 4 ? 'eye' : 'eyeOff'" :size="19" /><span>{{
                prefs.level === 4 ? t('spoiler') : t(levelLabels[prefs.level])
              }}</span
              ><Glyph name="down" :size="13" />
            </button>
            <div v-if="ui.popover" class="reveal-menu">
              <h3>{{ bi(read.choose) }}</h3>
              <div class="reading-switch">
                <button
                  v-for="mode in modes"
                  :key="mode"
                  :aria-pressed="reading.mode === mode"
                  :data-reading-mode="mode"
                  @click="chooseReading(mode)"
                >
                  {{ bi(read[mode]) }}
                </button>
              </div>
              <p class="mode-help">{{ bi(read[`${reading.mode}Detail`]) }}</p>
              <h3>{{ bi(read.spoiler) }}</h3>
              <button
                v-for="n in tiers"
                :key="n"
                :data-level="n"
                :class="{ current: n === prefs.level }"
                @click="level(n)"
              >
                {{ t(levelLabels[n]) }}<Glyph v-if="n === prefs.level" name="check" :size="16" />
              </button>
              <button class="open-reading" data-settings @click="openModal('reading')">
                <Glyph name="settings" :size="17" />{{ bi(read.reading) }}<Glyph name="right" :size="16" />
              </button>
              <button class="open-reading" data-settings-art @click="openModal('art')">
                <Glyph name="gallery" :size="17" />{{ bi(read.tools) }}<Glyph name="right" :size="16" />
              </button>
            </div>
          </div>
          <div class="languages" v-if="!mobile" :aria-label="t('language')">
            <button :aria-pressed="prefs.lang === 'zh'" @click="setLanguage('zh')">中</button><i></i>
            <button :aria-pressed="prefs.lang === 'en'" @click="setLanguage('en')">EN</button>
          </div>
          <ToolButton
            v-if="!mobile"
            :icon="prefs.dark ? 'sun' : 'moon'"
            :label="t(prefs.dark ? 'light' : 'dark')"
            @click="prefs.dark = !prefs.dark"
          />
          <ToolButton
            v-if="!mobile && ui.collapsed"
            icon="search"
            :label="t('openSearch')"
            @click="focusSearch"
          />
          <ToolButton
            v-if="!mobile && ui.collapsed"
            icon="archive"
            :label="t('manage')"
            @click="openModal('progress')"
          />
        </div>
      </header>
      <MapStage v-if="view.page === 'map'" />
      <BookPage v-else>
        <GuideStart v-if="view.page === 'guide' && view.guideStart" @find-chapter="focusChapters" />
        <Guide v-else-if="view.page === 'guide'" />
        <Planner v-else-if="view.page === 'plan'" />
        <Album v-else />
      </BookPage>
      <ToolButton
        v-if="mobile && view.page !== 'map'"
        class="quick-find"
        icon="search"
        :label="t('openSearch')"
        @click="focusSearch"
      />
    </main>
    <Overlay v-if="ui.modal" />
    <Companion />
    <div aria-live="polite" class="toasts">
      <div v-if="ui.toast">{{ t(ui.toast) }}</div>
      <div v-if="ui.error">{{ t('unavailable') }}</div>
    </div>
  </div>
</template>
