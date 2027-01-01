import { createApp } from 'vue'
import App from './App.vue'
import { watchArtwork } from './media.ts'
import { installShareLinks } from './links.ts'
import { applyReading, reading } from './reading.ts'
import { setupOffline } from './pwa.ts'
import { initializeProgress } from './progress-store.ts'
import { t } from './state.ts'
import { installChapterNavigation } from './chapter-navigation.ts'
import './styles/base.css'
import './styles/controls.css'
import './styles/game-choices.css'
import './styles/shell.css'
import './styles/map.css'
import './styles/book.css'
import './styles/planner.css'
import './styles/dialog.css'
import './styles/media.css'
import './styles/reading.css'
import './styles/chapters.css'

const loadingFrame: number = requestAnimationFrame((): void => {
  const loading: HTMLParagraphElement = document.createElement('p')
  loading.className = 'progress-loading'
  loading.dataset.layout = reading.chosen ? 'workspace' : 'welcome'
  loading.setAttribute('role', 'status')
  loading.textContent = t('loadingProgress')
  document.getElementById('app')?.append(loading)
})

void initializeProgress().then((): void => {
  cancelAnimationFrame(loadingFrame)
  watchArtwork()
  applyReading()
  installChapterNavigation()
  installShareLinks()
  setupOffline()
  createApp(App).mount('#app')
})
