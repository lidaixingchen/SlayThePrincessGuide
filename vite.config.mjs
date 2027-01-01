import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFile } from 'node:fs/promises'
import { achievementIndexFile, onlineFolder, localFolder } from './tools/media.mjs'
import { achievementFolder, encodeAchievementIndex, planAchievementArt } from './tools/achievement-art.mjs'

function achievementArtFiles() {
  return {
    name: 'achievement-art',
    apply: 'serve',
    configureServer(server) {
      let plan
      server.middlewares.use(async (request, response, next) => {
        const file = (request.url ?? '').split('?')[0].slice(1)
        if (file !== achievementIndexFile && !file.startsWith(achievementFolder + '/')) return next()
        try {
          plan ??= planAchievementArt({ mode: 'web' })
          const art = await plan
          if (art.report.errors.length) throw Error(art.report.errors.join('\n'))
          if (file === achievementIndexFile) {
            response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
            response.end(encodeAchievementIndex(art.index))
          } else {
            const path = art.files.get(file)
            if (!path) return response.writeHead(404).end()
            response.setHeader('Content-Type', 'image/webp')
            response.end(await readFile(path))
          }
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

export default defineConfig(({ mode, command }) => ({
  plugins: [vue(), achievementArtFiles()],
  publicDir: command === 'serve' ? 'public' : false,
  define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production') },
  base: './',
  build: {
    outDir: mode === 'web' ? onlineFolder : localFolder,
    emptyOutDir: false,
    target: 'es2022',
    lib: {
      entry: 'src/main.ts',
      name: 'PrincessGuide',
      formats: ['iife'],
      fileName: () => 'guide.js',
      cssFileName: 'guide',
    },
  },
}))
