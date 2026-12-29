import { DATA_READY, choiceFile } from './domain/sections.ts'
import { indexChoices } from './domain/choices.ts'
import type { ChoiceCatalog, ChoiceLookup } from './domain/choices.ts'

// 同目录的脚本在本地双击打开时也能读取，数据只传给发起请求的 script 元素。
function sectionText(file: string): Promise<string> {
  return new Promise<string>((resolve: (data: string) => void, reject: (reason: Error) => void): void => {
    const script: HTMLScriptElement = document.createElement('script')
    script.src = './' + file
    let payload: string | undefined
    script.addEventListener(
      DATA_READY,
      (event: Event): void => {
        payload = (event as CustomEvent<string>).detail
      },
      { once: true },
    )
    const finish = (): void => {
      script.remove()
      if (payload) resolve(payload)
      else reject(new Error(file))
    }
    script.onerror = finish
    script.onload = finish
    document.head.append(script)
  })
}

export async function readSection(file: string): Promise<Response> {
  const encoded: string = await sectionText(file)
  const bytes: Uint8Array<ArrayBuffer> = Uint8Array.from(atob(encoded), (c: string): number =>
    c.charCodeAt(0),
  )
  const stream: ReadableStream<Uint8Array> = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream)
}

type ChoiceSource = ChoiceLookup | Promise<ChoiceLookup>
// 返回已读章节时同步渲染原文，让浏览器按完整的卡片高度恢复阅读位置。
const loaded: Map<string, ChoiceSource> = new Map()
export function getChoices(key: string): ChoiceSource {
  const cached: ChoiceSource | undefined = loaded.get(key)
  if (cached) return cached
  const lookup: Promise<ChoiceLookup> = readSection(choiceFile(key))
    .then(async (response: Response): Promise<ChoiceLookup> => {
      const choices: ChoiceLookup = indexChoices((await response.json()) as ChoiceCatalog)
      loaded.set(key, choices)
      return choices
    })
    .catch((e: unknown): never => {
      loaded.delete(key)
      throw e
    })
  loaded.set(key, lookup)
  return lookup
}
