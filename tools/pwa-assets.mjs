import site from '../src/data/site.json' with { type: 'json' }

export const appShellFiles = ['index.html', 'guide.js', 'guide.css']
export const workerFile = 'sw.js'

const appIcons = [192, 512].map((size) => ({
  src: './app-icon-' + size + '.png',
  sizes: size + 'x' + size,
  type: 'image/png',
  size,
}))
export const manifests = {
  'app.webmanifest': {
    lang: 'zh-CN',
    name: '再见公主 · 手绘攻略',
    short_name: '再见公主攻略',
    description: '交互路线图、记忆图集和成就攻略。',
  },
  'app.en.webmanifest': {
    lang: 'en',
    name: 'Slay the Princess · Illustrated Guide',
    short_name: 'Princess Guide',
    description: 'An interactive route map, memory gallery and achievement guide.',
  },
}
export const themeColor = '#1a1718'
export const pwaReleaseFiles = [
  ...Object.keys(manifests),
  ...appIcons.map(({ src }) => src.slice('./'.length)),
  workerFile,
]

export async function writePwaAssets({ destination, version, shellFiles, imageFiles, achievementFiles }) {
  const buildId = process.env.GITHUB_RUN_ID
    ? [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT].join('-')
    : String(Date.now())
  const { readFile, writeFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { default: sharp } = await import('sharp')
  const previewFiles = imageFiles.filter((name) => /^images\/(?:thumb|full)\//.test(name))
  const coreFiles = [
    ...shellFiles.filter((name) => !name.endsWith('.excalidraw')),
    ...imageFiles.filter((name) => !previewFiles.includes(name)),
  ]
  const { writeServiceWorker } = await import('./pwa-worker.mjs')
  const iconDesign = await readFile(new URL('../public/app-icon.svg', import.meta.url))
  for (const { src, size } of appIcons)
    await sharp(iconDesign).resize(size, size).png().toFile(join(destination, src))
  for (const [file, labels] of Object.entries(manifests)) {
    const manifest = {
      ...labels,
      start_url: './',
      scope: './',
      display: 'standalone',
      background_color: themeColor,
      theme_color: themeColor,
      icons: appIcons.map(({ src, sizes, type }) => ({ src, sizes, type })),
    }
    await writeFile(join(destination, file), JSON.stringify(manifest, null, 2) + '\n')
  }
  await writeServiceWorker(join(destination, workerFile), {
    version,
    buildId,
    previewEdition: site.previewEdition,
    coreFiles: [...coreFiles, ...pwaReleaseFiles.filter((name) => name !== workerFile)],
    previewFiles,
    achievementFiles,
  })
}
