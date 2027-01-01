import { ALL, blankProgress, chapterTier } from '../src/domain/catalog.ts'
import { blankRun } from '../src/domain/planner.ts'
import { changeCollection, emptyCollection } from '../src/domain/collection.ts'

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
    ({ name, progress, run, seed }) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open(name)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['collections', 'run'], seed ? 'readwrite' : 'readonly')
          tx.onabort = () => reject(tx.error)
          tx.oncomplete = () => {
            db.close()
            resolve({ progress, run })
          }
          const collections = tx.objectStore('collections')
          const runs = tx.objectStore('run')
          for (const key of Object.keys(progress)) {
            const query = collections.get(key)
            query.onsuccess = () => {
              const row = query.result
              if (seed?.[key]) collections.put({ ...seed[key], revision: (row?.revision ?? 0) + 1 }, key)
              else if (row) progress[key] = row.ids
            }
          }
          const current = runs.get('current')
          current.onsuccess = () => {
            if (seed?.run)
              runs.put({ value: seed.run, revision: (current.result?.revision ?? 0) + 1 }, 'current')
            else if (current.result) run = current.result.value
          }
        }
      }),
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
