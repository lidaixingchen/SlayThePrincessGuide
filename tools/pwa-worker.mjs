import { writeFile } from 'node:fs/promises'

export async function writeServiceWorker(file, data) {
  await writeFile(file, '(' + runWorker.toString() + ')(' + JSON.stringify(data) + ')\n')
}

function runWorker({ version, buildId, previewEdition, coreFiles, previewFiles, achievementFiles }) {
  const scope = new URL(self.registration.scope)
  const index = new URL('index.html', scope).href
  const absolute = (name) => new URL(name, scope).href
  const coreUrls = new Set(coreFiles.map(absolute))
  const previewUrls = new Set(previewFiles.map(absolute))
  const achievementUrls = new Set(achievementFiles.map(absolute))
  const namespace = 'princess-guide-' + encodeURIComponent(scope.pathname) + ':'
  const coreName = namespace + buildId + ':core'
  const previewName = namespace + previewEdition + ':previews'
  const achievementName = namespace + buildId + ':achievements'
  const activeCaches = new Set([coreName, previewName, achievementName])
  const previewConcurrency = 4
  let galleryWork = Promise.resolve()

  function isAppPage(value) {
    const url = new URL(value)
    return (
      url.origin === scope.origin &&
      (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')
    )
  }

  const staticRequest = (url, cache) =>
    new Request(url, { cache, credentials: 'omit', redirect: 'error', mode: 'same-origin' })

  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches
        .open(coreName)
        .then((cache) => cache.addAll([...coreUrls].map((url) => staticRequest(url, 'reload')))),
    )
  })

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        const names = await caches.keys()
        await Promise.all(
          names
            .filter((name) => name.startsWith(namespace) && !activeCaches.has(name))
            .map((name) => caches.delete(name)),
        )
        await self.clients.claim()
      })(),
    )
  })

  async function loadCore(url) {
    const cache = await caches.open(coreName)
    return (await cache.match(url)) ?? fetch(staticRequest(url, 'no-cache'))
  }

  async function loadPreview(cache, url) {
    const cached = await cache.match(url)
    if (cached) return { response: cached, stored: true }

    const response = await fetch(staticRequest(url, 'no-cache'))
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/webp')
      return { response, stored: false }
    try {
      await cache.put(url, response.clone())
      return { response, stored: true }
    } catch {
      return { response, stored: false }
    }
  }

  self.addEventListener('fetch', (event) => {
    const { request } = event
    if (request.method !== 'GET' || request.headers.has('range')) return
    if (request.mode === 'navigate' && isAppPage(request.url)) {
      event.respondWith(loadCore(index))
    } else if (coreUrls.has(request.url)) {
      event.respondWith(loadCore(request.url))
    } else if (previewUrls.has(request.url) || achievementUrls.has(request.url)) {
      const cache = achievementUrls.has(request.url) ? achievementName : previewName
      event.respondWith(
        caches
          .open(cache)
          .then((cache) => loadPreview(cache, request.url))
          .then(({ response }) => response),
      )
    }
  })

  const countPreviews = async () => {
    const cache = await caches.open(previewName)
    return (await cache.keys()).filter(({ url }) => previewUrls.has(url)).length
  }

  async function downloadGallery(update) {
    const cache = await caches.open(previewName)
    const cached = new Set((await cache.keys()).map(({ url }) => url))
    const pending = [...previewUrls].filter((url) => !cached.has(url))
    let saved = previewUrls.size - pending.length
    let failed = 0
    update({ saved, failed })
    async function download() {
      for (let url = pending.pop(); url; url = pending.pop()) {
        try {
          const { stored } = await loadPreview(cache, url)
          if (stored) saved++
          else failed++
        } catch {
          failed++
        }
        update({ saved, failed })
      }
    }
    await Promise.all(Array.from({ length: previewConcurrency }, download))
    return failed
  }

  self.addEventListener('message', (event) => {
    if (!event.source?.url || !isAppPage(event.source.url)) return
    if (event.data === 'activate-update') {
      event.waitUntil(self.skipWaiting())
      return
    }
    const port = event.ports[0]
    if (!port || !['status', 'save-gallery', 'clear-gallery'].includes(event.data)) return
    async function run() {
      let failed = 0
      try {
        if (event.data === 'save-gallery') {
          failed = await downloadGallery((progress) =>
            port.postMessage({ ...progress, total: previewUrls.size, version }),
          )
        } else if (event.data === 'clear-gallery') {
          await caches.delete(previewName)
        }
        port.postMessage({
          done: true,
          saved: await countPreviews(),
          total: previewUrls.size,
          failed,
          version,
        })
      } catch {
        port.postMessage({ done: true, error: true })
      }
    }
    const work = event.data === 'status' ? run() : galleryWork.then(run)
    if (event.data !== 'status') galleryWork = work
    event.waitUntil(work)
  })
}
