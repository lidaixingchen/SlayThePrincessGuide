import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { onlineFolder, localFolder } from './tools/media.mjs'
export default defineConfig(({ mode, command }) => ({
  plugins: [vue()],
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
