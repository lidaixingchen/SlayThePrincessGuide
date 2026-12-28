import type { Language } from './domain/catalog.ts'

const MAP_FILES: Record<Language, string> = {
  zh: '再见公主_手绘路线图.excalidraw',
  en: 'Slay_the_Princess.excalidraw',
}
const MAP_READY: string = 'guide-map-ready'
const MAP_MODULES: Record<Language, string> = { zh: './guide-map.zh.js', en: './guide-map.en.js' }
const REVOKE_DELAY: number = 1000
export function saveFile(blob: Blob, name: string): void {
  const link: HTMLAnchorElement = document.createElement('a')
  const url: string = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.click()
  window.setTimeout((): void => URL.revokeObjectURL(url), REVOKE_DELAY)
}
// file:// 入口通过同目录的静态脚本按需载入图稿，下载和页面阅读可独立进行。
function readDrawing(lang: Language): Promise<string> {
  return new Promise<string>((resolve: (s: string) => void, reject: (e: Error) => void): void => {
    const element: HTMLScriptElement = document.createElement('script')
    element.src = MAP_MODULES[lang]
    element.addEventListener(
      MAP_READY,
      (event: Event): void => resolve((event as CustomEvent<string>).detail),
      { once: true },
    )
    element.onerror = (): void => {
      element.remove()
      reject(new Error('drawing'))
    }
    element.onload = (): void => element.remove()
    document.head.append(element)
  })
}
export async function saveDrawing(lang: Language): Promise<void> {
  const data: string = await readDrawing(lang)
  const bytes: Uint8Array<ArrayBuffer> = Uint8Array.from(atob(data), (c: string): number => c.charCodeAt(0))
  const stream: ReadableStream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const contents: Blob = await new Response(stream).blob()
  saveFile(contents, MAP_FILES[lang])
}
