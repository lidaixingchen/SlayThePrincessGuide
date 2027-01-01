import { ALL, blankProgress, chapterTier } from '../src/domain/catalog.ts'
import { blankRun } from '../src/domain/planner.ts'
import { changeCollection, emptyCollection } from '../src/domain/collection.ts'

export function trackBrowserPageErrors(browser) {
  const errors = []
  const watch = (context) => {
    context.on('weberror', (event) => {
      errors.push({ url: event.page()?.url(), message: event.error().message })
    })
    // Vue 捕获的渲染异常会作为参数交给控制台，资源加载失败则由浏览器直接输出。
    context.on('console', (entry) => {
      if (entry.type() === 'error' && entry.args().length)
        errors.push({ url: entry.page()?.url(), message: entry.text() })
    })
    return context
  }
  return {
    errors,
    newContext: async (options) => watch(await browser.newContext(options)),
    newPage: async (options) => {
      const page = await browser.newPage(options)
      watch(page.context())
      return page
    },
  }
}

export async function chooseChapter(page, key) {
  const select = page.locator('.catalog-filters select')
  if (await select.count()) {
    if (!(await select.isVisible())) await page.locator('[aria-controls=album-search-fields]').click()
    await select.selectOption(key)
    return
  }
  const directory = page.locator('.sidebar .catalog')
  if (key === ALL) return directory.locator('button.chapter-link:not([data-chapter])').last().click()
  const tier = directory.locator('.sidebar-heading').nth(chapterTier(key) - 1)
  if ((await tier.getAttribute('aria-expanded')) === 'false') await tier.click()
  await directory.locator('[data-chapter="' + key + '"]').click()
}

const DATABASE = 'stp-guide-progress'

async function snapshot(page, seed) {
  return page.evaluate(
    async ({ name, progress, run, seed }) => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open(name)
        let missing = false
        open.onupgradeneeded = () => {
          missing = true
          open.transaction.abort()
        }
        open.onerror = () => {
          if (!missing) reject(open.error)
          else if (seed) reject(Error('进度测试库尚未创建'))
          else resolve(null)
        }
        open.onsuccess = () => resolve(open.result)
      })
      if (!db) return { progress, run }
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(['collections', 'run'], seed ? 'readwrite' : 'readonly')
          tx.onabort = () => reject(tx.error ?? new DOMException('进度测试事务已中止', 'AbortError'))
          tx.oncomplete = () => resolve({ progress, run })
          const read = (store, key, update) => {
            const request = store.get(key)
            request.onsuccess = () => {
              try {
                update(request.result)
              } catch (error) {
                reject(error)
                tx.abort()
              }
            }
          }
          const collections = tx.objectStore('collections')
          const runs = tx.objectStore('run')
          for (const key of Object.keys(progress)) {
            read(collections, key, (row) => {
              if (seed?.[key]) collections.put({ ...seed[key], revision: (row?.revision ?? 0) + 1 }, key)
              else if (row) progress[key] = row.ids
            })
          }
          read(runs, 'current', (row) => {
            if (seed?.run) runs.put({ value: seed.run, revision: (row?.revision ?? 0) + 1 }, 'current')
            else if (row) run = row.value
          })
        })
      } finally {
        db.close()
      }
    },
    { name: DATABASE, progress: blankProgress(), run: blankRun(), seed },
  )
}

export function stored(page) {
  return snapshot(page)
}

export async function seedProgress(page, { run, images, badges }) {
  const collect = (ids) => ids?.reduce((row, id) => changeCollection(row, id, true), emptyCollection())
  await snapshot(page, { run, images: collect(images), badges: collect(badges) })
  await page.reload()
}
