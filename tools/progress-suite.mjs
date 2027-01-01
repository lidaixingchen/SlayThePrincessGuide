import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { workerFile } from './pwa-assets.mjs'
import { serveGuide } from './browser-site.mjs'

const html = resolve(process.argv[2] ?? 'web-dist/index.html')
const site = existsSync(join(dirname(html), workerFile)) ? await serveGuide(html) : undefined
const address = site?.url ?? pathToFileURL(html).href

async function run(file, ...args) {
  return new Promise((success, reject) => {
    const child = spawn(process.execPath, [join(import.meta.dirname, file), ...args], {
      stdio: 'inherit',
      windowsHide: true,
    })
    child.once('error', reject)
    child.once('close', (code) => (code === 0 ? success() : reject(new Error(file + ' 验收失败'))))
  })
}

try {
  console.log(site ? '通过本机网页服务核对进度' : '直接打开本地攻略核对进度', html)
  await run('progress-browser.mjs', site?.url ?? html)
  await run('list-location-browser.mjs', address)
  await run('return-browser.mjs', address, '--detail')
  await run('checklist-browser.mjs', site?.url ?? html)
  await run('chapter-browser.mjs', address)
  await run('guide-start-browser.mjs', address)
  if (site) {
    const local = pathToFileURL(html).href
    await run('guide-start-browser.mjs', local)
    await run('chapter-browser.mjs', local)
  }
  await run('walk-browser.mjs', site?.url ?? html)
  await run('icon-browser.mjs', html)
} finally {
  site?.close()
}
