import illustrationPaths from '../../tools/art.json' with { type: 'json' }
import { inflate, readArchiveFields } from './renpy.ts'

const HEADER: string = 'RPA-3.0 0000000000000000 00000000\n'
const HEADER_SHAPE: RegExp = /^RPA-3\.0 ([\da-f]{16}) ([\da-f]{8})\n$/i
const MAX_INDEX_BYTES: number = 16 * 1024 ** 2
type Sources = Map<string, string>
type Chunks = Map<string, Blob>
export function artCatalog(keys: Iterable<string>): Sources {
  const source: Sources = new Map(Object.entries(illustrationPaths))
  for (const id of keys) {
    const group: string = id.split('_')[0]!
    const root: string = 'images/_gallery/_' + group + '/'
    source.set('full/' + id + '.jpg', root + 'big/' + id + '.jpg')
    source.set('thumb/' + id + '.png', root + 'thumb/' + id + '_thumb_idle.png')
  }
  return source
}

// Blob 切片只引用已选择文件中的区间，显示图片时才创建临时地址。
export class LocalPictures {
  private readonly files: Chunks
  private readonly urls: Map<string, string> = new Map()
  constructor(files: Chunks) {
    if (!files.size) throw new Error('pictures')
    this.files = files
  }
  get size(): number {
    return this.files.size
  }
  has(name: string): boolean {
    return this.files.has(name)
  }
  url(name: string): string | undefined {
    const blob: Blob | undefined = this.files.get(name)
    if (!blob) return
    if (!this.urls.has(name)) this.urls.set(name, URL.createObjectURL(blob))
    return this.urls.get(name)
  }
  dispose(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
    this.files.clear()
  }
}

function extent(encoded: unknown, mask: bigint): number {
  if (typeof encoded !== 'number' && typeof encoded !== 'bigint') throw new Error('extent')
  return Number(BigInt(encoded) ^ mask)
}
function slicePicture(file: Blob, record: unknown, mask: bigint, name: string): Blob {
  if (!Array.isArray(record)) throw new Error('bounds')
  const fragments: BlobPart[] = []
  for (const chunk of record as unknown[]) {
    if (!Array.isArray(chunk)) throw new Error('chunk')
    const data: unknown[] = chunk
    const offset: number = extent(data[0], mask)
    const size: number = extent(data[1], mask)
    const prefix: unknown = data[2]
    const head: number = prefix instanceof Uint8Array ? prefix.length : 0
    const end: number = offset + size - head
    if (offset < HEADER.length || end < offset || end > file.size) throw new Error('bounds')
    if (prefix instanceof Uint8Array && head) fragments.push(new Uint8Array(prefix))
    fragments.push(file.slice(offset, end))
  }
  return new Blob(fragments, { type: name.endsWith('.jpg') ? 'image/jpeg' : 'image/png' })
}

export async function indexArchive(file: Blob, catalog: Sources): Promise<LocalPictures> {
  const header: string = await file.slice(0, HEADER.length).text()
  const match: RegExpExecArray | null = HEADER_SHAPE.exec(header)
  if (!match) throw new Error('archive')
  const offset: number = Number('0x' + match[1])
  const mask: bigint = BigInt('0x' + match[2])
  if (offset < HEADER.length || offset >= file.size || file.size - offset > MAX_INDEX_BYTES)
    throw new Error('index')
  const compressed: Uint8Array = new Uint8Array(await file.slice(offset).arrayBuffer())
  const index: Map<unknown, unknown> = readArchiveFields(await inflate(compressed, 'deflate'))
  const chunks: Chunks = new Map()
  for (const [name, path] of catalog) {
    if (index.has(path)) chunks.set(name, slicePicture(file, index.get(path), mask, name))
  }
  return new LocalPictures(chunks)
}

export function indexDirectory(files: File[], catalog: Sources): LocalPictures {
  const recognized: Map<string, string[]> = new Map()
  for (const [name, original] of catalog) {
    for (const path of [name, original]) {
      const paths: string[] = recognized.get(path) ?? []
      paths.push(name)
      recognized.set(path, paths)
    }
  }
  const pictures: Chunks = new Map()
  for (const file of files) {
    const parts: string[] = file.webkitRelativePath.split('/')
    for (let start: number = 1; start < parts.length; start++) {
      const matches: string[] | undefined = recognized.get(parts.slice(start).join('/'))
      if (matches) {
        for (const name of matches) pictures.set(name, file)
        break
      }
    }
  }
  return new LocalPictures(pictures)
}
