const ZIP = Object.freeze({
  signature: 0x04034b50,
  directory: 0x02014b50,
  end: 0x06054b50,
  footerSize: 22,
  commentMax: 65535,
  entrySize: 46,
  localSize: 30,
  entryCount: 10,
  centralStart: 16,
  method: 10,
  compressed: 20,
  nameSize: 28,
  extraSize: 30,
  commentSize: 32,
  localOffset: 42,
  localNameSize: 26,
  localExtraSize: 28,
  deflate: 8,
  stored: 0,
})
const WORD_BYTES: number = Uint16Array.BYTES_PER_ELEMENT
const DWORD_BYTES: number = Uint32Array.BYTES_PER_ELEMENT
const FLOAT_BYTES: number = Float64Array.BYTES_PER_ELEMENT
const NEWLINE: number = 10
const MIB: number = 1024 ** 2
const DATA_LIMIT: number = 64 * MIB
const decoder: TextDecoder = new TextDecoder()
const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const unexpected = (): never => {
  throw new Error('format')
}
export const isSlot = (bytes: Uint8Array): boolean =>
  bytes.length >= DWORD_BYTES && viewOf(bytes).getUint32(0, true) === ZIP.signature

export async function inflate(bytes: Uint8Array, format: CompressionFormat): Promise<Uint8Array> {
  const data: Blob = new Blob([new Uint8Array(bytes)])
  const stream: ReadableStream<Uint8Array> = data.stream().pipeThrough(new DecompressionStream(format))
  const reader: ReadableStreamDefaultReader<Uint8Array> = stream.getReader()
  const chunks: Uint8Array[] = []
  let length: number = 0
  while (true) {
    const part: ReadableStreamReadResult<Uint8Array> = await reader.read()
    if (part.done) break
    length += part.value.length
    if (length > DATA_LIMIT) {
      await reader.cancel()
      unexpected()
    }
    chunks.push(part.value)
  }
  const raw: Uint8Array = new Uint8Array(length)
  let offset: number = 0
  chunks.forEach((chunk: Uint8Array): void => {
    raw.set(chunk, offset)
    offset += chunk.length
  })
  return raw
}

// 存档的 ZIP 中只读 log 条目，忽略截图和其余个人信息。
export async function readLog(bytes: Uint8Array): Promise<Uint8Array> {
  const data: DataView = viewOf(bytes)
  const small = (at: number): number => data.getUint16(at, true)
  const large = (at: number): number => data.getUint32(at, true)
  let foot: number = data.byteLength - ZIP.footerSize
  const first: number = Math.max(0, foot - ZIP.commentMax)
  while (foot >= first && large(foot) !== ZIP.end) foot--
  if (foot < first) return unexpected()
  let loc: number = large(foot + ZIP.centralStart)
  for (let remaining: number = small(foot + ZIP.entryCount); remaining > 0; remaining--) {
    if (large(loc) !== ZIP.directory) return unexpected()
    const nameAt: number = loc + ZIP.entrySize
    const end: number = nameAt + small(loc + ZIP.nameSize)
    if (decoder.decode(bytes.subarray(nameAt, end)) === 'log') {
      const local: number = large(loc + ZIP.localOffset)
      const start: number =
        local + ZIP.localSize + small(local + ZIP.localNameSize) + small(local + ZIP.localExtraSize)
      const entry: Uint8Array = bytes.subarray(start, start + large(loc + ZIP.compressed))
      const method: number = small(loc + ZIP.method)
      if (method === ZIP.deflate) return inflate(entry, 'deflate-raw')
      if (method === ZIP.stored) return entry
      return unexpected()
    }
    loc = end + small(loc + ZIP.extraSize) + small(loc + ZIP.commentSize)
  }
  return unexpected()
}

type Bag = Map<unknown, unknown>
interface PickleFields {
  data: Bag
  complete: boolean
  rollback?: Bag
}
type PickleKind = 'archive' | 'slot' | 'persistent'
const PERSISTENT_CLASS: symbol = Symbol('renpy.persistent.Persistent')
const classReference = (module: unknown, name: unknown): symbol | null =>
  module === 'renpy.persistent' && name === 'Persistent' ? PERSISTENT_CLASS : null
const TOKEN = Object.freeze({
  PROTO: 0x80,
  NEWOBJ: 0x81,
  TUPLE1: 0x85,
  TUPLE2: 0x86,
  TUPLE3: 0x87,
  TRUE: 0x88,
  FALSE: 0x89,
  LONG1: 0x8a,
  LONG4: 0x8b,
  SHORT_UNICODE: 0x8c,
  UNICODE8: 0x8d,
  BYTES8: 0x8e,
  SET: 0x8f,
  ADD_ITEMS: 0x90,
  FROZENSET: 0x91,
  NEWOBJ_EX: 0x92,
  STACK_GLOBAL: 0x93,
  MEMOIZE: 0x94,
  FRAME: 0x95,
  MARK: 0x28,
  EMPTY_TUPLE: 0x29,
  STOP: 0x2e,
  POP: 0x30,
  POP_MARK: 0x31,
  DUP: 0x32,
  BYTES: 0x42,
  SHORT_BYTES: 0x43,
  FLOAT: 0x47,
  INT: 0x4a,
  INT1: 0x4b,
  INT2: 0x4d,
  NONE: 0x4e,
  REDUCE: 0x52,
  STRING: 0x54,
  SHORT_STRING: 0x55,
  UNICODE: 0x58,
  EMPTY_LIST: 0x5d,
  APPEND: 0x61,
  BUILD: 0x62,
  GLOBAL: 0x63,
  DICT: 0x64,
  APPENDS: 0x65,
  GET: 0x68,
  LONG_GET: 0x6a,
  LIST: 0x6c,
  PUT: 0x71,
  LONG_PUT: 0x72,
  SET_ITEM: 0x73,
  TUPLE: 0x74,
  SET_ITEMS: 0x75,
  EMPTY_DICT: 0x7d,
})
const MAX_STACK: number = 500_000
const BITS_PER_BYTE: bigint = 8n
const assignPairs = (bag: unknown, fields: unknown[]): void => {
  if (bag instanceof Map) {
    for (let i: number = 0; i < fields.length; i += 2) bag.set(fields[i], fields[i + 1])
  }
}

// 只还原数据容器与引用关系。GLOBAL、NEWOBJ、REDUCE 出现时保留被动数据，不加载模块或调用存档中的函数。
function readPickleFields(bytes: Uint8Array, kind: PickleKind): PickleFields {
  const archive: boolean = kind === 'archive'
  const data: DataView = viewOf(bytes)
  const stack: unknown[] = []
  const memo: Map<number, unknown> = new Map()
  const marks: number[] = []
  const dictionaries: WeakSet<Bag> = new WeakSet()
  const persistentObjects: WeakSet<Bag> = new WeakSet()
  const completeObjects: WeakSet<Bag> = new WeakSet()
  let pos: number = 0
  const one = (): number => data.getUint8(pos++)
  const two = (): number => {
    const x: number = data.getUint16(pos, true)
    pos += WORD_BYTES
    return x
  }
  const four = (): number => {
    const x: number = data.getUint32(pos, true)
    pos += DWORD_BYTES
    return x
  }
  const eight = (): number => {
    const x: number = Number(data.getBigUint64(pos, true))
    pos += FLOAT_BYTES
    return x
  }
  const readLine = (): string => {
    const end: number = bytes.indexOf(NEWLINE, pos)
    if (end < 0) unexpected()
    const text: string = decoder.decode(bytes.subarray(pos, end))
    pos = end + 1
    return text
  }
  const str = (size: number): string => {
    const start: number = pos
    pos += size
    return decoder.decode(bytes.subarray(start, pos))
  }
  function binary(size: number): string | Uint8Array {
    if (!archive) return str(size)
    const start: number = pos
    pos += size
    return bytes.subarray(start, pos)
  }
  const pack = (): unknown[] => {
    const start: number | undefined = marks.pop()
    return start === undefined ? unexpected() : stack.splice(start)
  }
  const last = (): unknown => stack[stack.length - 1]
  const append = (items: unknown[]): void => {
    const list: unknown = last()
    if (Array.isArray(list))
      items.forEach((value: unknown): void => {
        list.push(value)
      })
  }
  while (pos < data.byteLength) {
    if (stack.length > MAX_STACK || memo.size > MAX_STACK || marks.length > MAX_STACK) unexpected()
    const op: number = one()
    switch (op) {
      case TOKEN.PROTO:
        one()
        break
      case TOKEN.FRAME:
        eight()
        break
      case TOKEN.MARK:
        marks.push(stack.length)
        break
      case TOKEN.STOP: {
        const value: unknown = last()
        const slot: unknown[] | undefined = kind === 'slot' && Array.isArray(value) ? value : undefined
        const root: unknown = slot ? slot[0] : value
        if (!(root instanceof Map)) return unexpected()
        const fields: PickleFields = {
          data: root,
          complete: dictionaries.has(root) || completeObjects.has(root),
        }
        if (slot?.[1] instanceof Map) fields.rollback = slot[1]
        return fields
      }
      case TOKEN.POP:
        stack.pop()
        break
      case TOKEN.POP_MARK:
        pack()
        break
      case TOKEN.DUP:
        stack.push(last())
        break
      case TOKEN.NONE:
        stack.push(null)
        break
      case TOKEN.TRUE:
        stack.push(true)
        break
      case TOKEN.FALSE:
        stack.push(false)
        break
      case TOKEN.INT1:
        stack.push(one())
        break
      case TOKEN.INT2:
        stack.push(two())
        break
      case TOKEN.INT:
        stack.push(data.getInt32(pos, true))
        pos += DWORD_BYTES
        break
      case TOKEN.FLOAT:
        stack.push(data.getFloat64(pos))
        pos += FLOAT_BYTES
        break
      case TOKEN.LONG1:
      case TOKEN.LONG4: {
        const length: number = op === TOKEN.LONG1 ? one() : four()
        if (archive) {
          if (length > BigUint64Array.BYTES_PER_ELEMENT) unexpected()
          let value: bigint = 0n
          for (let i: number = length - 1; i >= 0; i--)
            value = (value << BITS_PER_BYTE) | BigInt(data.getUint8(pos + i))
          stack.push(value)
        } else stack.push(null)
        pos += length
        break
      }
      case TOKEN.UNICODE:
      case TOKEN.STRING:
        stack.push(str(four()))
        break
      case TOKEN.BYTES:
        stack.push(binary(four()))
        break
      case TOKEN.SHORT_BYTES:
        stack.push(binary(one()))
        break
      case TOKEN.SHORT_STRING:
      case TOKEN.SHORT_UNICODE:
        stack.push(str(one()))
        break
      case TOKEN.UNICODE8:
        stack.push(str(eight()))
        break
      case TOKEN.BYTES8:
        stack.push(binary(eight()))
        break
      case TOKEN.PUT:
        memo.set(one(), last())
        break
      case TOKEN.LONG_PUT:
        memo.set(four(), last())
        break
      case TOKEN.MEMOIZE:
        memo.set(memo.size, last())
        break
      case TOKEN.GET:
        stack.push(memo.get(one()))
        break
      case TOKEN.LONG_GET:
        stack.push(memo.get(four()))
        break
      case TOKEN.EMPTY_LIST:
      case TOKEN.EMPTY_TUPLE:
      case TOKEN.SET:
        stack.push([])
        break
      case TOKEN.TUPLE1:
      case TOKEN.TUPLE2:
      case TOKEN.TUPLE3:
        stack.push(stack.splice(-(op - TOKEN.TUPLE1 + 1)))
        break
      case TOKEN.LIST:
      case TOKEN.FROZENSET:
      case TOKEN.TUPLE:
        stack.push(pack())
        break
      case TOKEN.APPEND:
        append([stack.pop()])
        break
      case TOKEN.APPENDS:
      case TOKEN.ADD_ITEMS:
        append(pack())
        break
      case TOKEN.EMPTY_DICT: {
        const bag: Bag = new Map()
        dictionaries.add(bag)
        stack.push(bag)
        break
      }
      case TOKEN.DICT: {
        const fields: unknown[] = pack()
        const bag: Bag = new Map()
        assignPairs(bag, fields)
        dictionaries.add(bag)
        stack.push(bag)
        break
      }
      case TOKEN.SET_ITEM: {
        const v: unknown = stack.pop()
        const k: unknown = stack.pop()
        assignPairs(last(), [k, v])
        break
      }
      case TOKEN.SET_ITEMS: {
        const fields: unknown[] = pack()
        const bag: unknown = last()
        assignPairs(bag, fields)
        break
      }
      case TOKEN.GLOBAL:
        stack.push(classReference(readLine(), readLine()))
        break
      case TOKEN.STACK_GLOBAL: {
        const name: unknown = stack.pop()
        stack.push(classReference(stack.pop(), name))
        break
      }
      case TOKEN.NEWOBJ_EX:
      case TOKEN.NEWOBJ:
      case TOKEN.REDUCE: {
        if (op === TOKEN.NEWOBJ_EX) stack.pop()
        const args: unknown = stack.pop()
        const factory: unknown = stack.pop()
        const payload: unknown = Array.isArray(args) ? args[0] : null
        if (op === TOKEN.REDUCE && Array.isArray(payload)) stack.push(payload)
        else {
          const bag: Bag = new Map()
          if (factory === PERSISTENT_CLASS) persistentObjects.add(bag)
          stack.push(bag)
        }
        break
      }
      case TOKEN.BUILD: {
        const state: unknown = stack.pop()
        const bag: unknown = last()
        if (bag instanceof Map && state instanceof Map && state !== bag) {
          state.forEach((v: unknown, k: unknown): void => {
            bag.set(k, v)
          })
          if (persistentObjects.has(bag) && dictionaries.has(state)) completeObjects.add(bag)
        }
        break
      }
      default:
        return unexpected()
    }
  }
  return unexpected()
}

export function readArchiveFields(bytes: Uint8Array): Bag {
  return readPickleFields(bytes, 'archive').data
}

export function readSlotFields(bytes: Uint8Array): PickleFields {
  return readPickleFields(bytes, 'slot')
}

export function readPersistentFields(bytes: Uint8Array): PickleFields {
  return readPickleFields(bytes, 'persistent')
}
