import { copyFile, mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { appShellFiles, pwaReleaseFiles, writePwaAssets } from './pwa-assets.mjs'
import { planAchievementArt, writeAchievementArt } from './achievement-art.mjs'
import {
  achievementIndexFile,
  displayFile,
  imageList,
  releaseFiles,
  onlineFolder,
  localFolder,
  previews,
  originals,
} from './media.mjs'

const web = process.argv[2] === 'web'
const dest = web ? onlineFolder : localFolder
const achievementArt = await planAchievementArt({ mode: web ? 'web' : 'offline' })
await writeAchievementArt(achievementArt, dest)
const achievementFiles = [...achievementArt.files.keys()]
const template = await readFile('index.html', 'utf8')
const entry = '<script type="module" src="./src/main.ts"></script>'
const script = '<script defer src="./guide.js"></script>'
const stylesheet = '<link rel="stylesheet" href="./guide.css">'
const files = new Map(releaseFiles.map((name) => [name, join('public', name)]))
const publicImages = []
for (const name of await imageList()) {
  if (web) {
    const target = 'images/' + displayFile(name)
    publicImages.push(target)
    files.set(target, join(previews, displayFile(name)))
  } else files.set('game/' + name, join(originals, name))
}
for (const folder of new Set([...files.keys()].map((name) => dirname(join(dest, name)))))
  await mkdir(folder, { recursive: true })
for (const [name, source] of files) await copyFile(source, join(dest, name))
const appLicense = await readFile('LICENSE', 'utf8')
const vueLicense = await readFile('node_modules/vue/LICENSE', 'utf8')
await writeFile(
  join(dest, 'credits.txt'),
  ['', '项目原创代码 / Original application code', appLicense, 'Vue', vueLicense].join('\n'),
  { flag: 'a' },
)

let html = template.replace(entry, script).replace('</head>', '  ' + stylesheet + '\n</head>')
if (web) {
  const site = JSON.parse(await readFile('src/data/site.json', 'utf8'))
  const socialImage = new URL('images/woods.webp', site.homepage)
  html = html.replace('</head>', '  <meta property="og:image" content="' + socialImage.href + '">\n</head>')
  const policy =
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
  const tag = '<meta http-equiv="Content-Security-Policy" content="' + policy + '">'
  html = html.replace('<head>', '<head>\n  ' + tag)
}
await writeFile(join(dest, 'index.html'), html)
if (web) {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  await writePwaAssets({
    destination: dest,
    version,
    shellFiles: [...appShellFiles, ...releaseFiles, achievementIndexFile],
    imageFiles: publicImages,
    achievementFiles,
  })
  const allowed = new Set([
    ...files.keys(),
    ...appShellFiles,
    ...pwaReleaseFiles,
    achievementIndexFile,
    ...achievementFiles,
  ])
  const entries = await readdir(dest, { recursive: true, withFileTypes: true })
  for (const item of entries) {
    if (item.isDirectory()) continue
    const name = join(item.parentPath, item.name)
      .replaceAll('\\', '/')
      .slice(dest.length + 1)
    if (!allowed.has(name)) throw Error('请检查公开目录中的额外文件 ' + name)
  }
}
console.log('已生成' + (web ? '在线' : '离线') + '版 ' + dest + '/index.html')
