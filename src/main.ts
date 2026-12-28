import { createApp } from 'vue'
import App from './App.vue'
import { watchArtwork } from './media.ts'
import { installShareLinks } from './links.ts'
import './styles/base.css'
import './styles/shell.css'
import './styles/map.css'
import './styles/book.css'
import './styles/planner.css'
import './styles/dialog.css'
import './styles/media.css'

watchArtwork()
installShareLinks()
createApp(App).mount('#app')
