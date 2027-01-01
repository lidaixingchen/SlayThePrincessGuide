import { createApp } from 'vue'
import App from './App.vue'
import { watchArtwork } from './media.ts'
import { installShareLinks } from './links.ts'
import { applyReading } from './reading.ts'
import { setupOffline } from './pwa.ts'
import { initializeProgress } from './progress-store.ts'
import { installChapterNavigation } from './chapter-navigation.ts'
import './styles/base.css'
import './styles/shell.css'
import './styles/map.css'
import './styles/book.css'
import './styles/planner.css'
import './styles/dialog.css'
import './styles/media.css'
import './styles/reading.css'
import './styles/chapters.css'

void initializeProgress().then((): void => {
  watchArtwork()
  applyReading()
  installChapterNavigation()
  installShareLinks()
  setupOffline()
  createApp(App).mount('#app')
})
