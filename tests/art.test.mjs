import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, openAsBlob, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { memories } from '../src/domain/catalog.ts'
import { artCatalog, indexArchive, indexDirectory } from '../src/domain/art.ts'
import { deflateSync } from 'node:zlib'

const catalog = artCatalog(memories.keys())
const first = 'full/zch1_1.jpg'
const entry = catalog.get(first)
function makeArchive(src) {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9])
  const offset = 34
  const length = bytes.length
  const mask = 0x40
  const header =
    'RPA-3.0 ' +
    (offset + length).toString(16).padStart(16, '0') +
    ' ' +
    mask.toString(16).padStart(8, '0') +
    '\n'
  const index = Buffer.concat([
    Buffer.from([128, 5, 125, 140, src.length]),
    Buffer.from(src),
    Buffer.from([93, 75, offset ^ mask, 75, length ^ mask, 67, 0, 135, 97, 115, 46]),
  ])
  return new Blob([header, bytes, deflateSync(index)])
}
test('本地文件仅绑定已知画廊图片，释放时归还临时地址', async () => {
  const local = await indexArchive(makeArchive(entry), catalog)
  assert.equal(local.size, 2)
  assert.ok(local.has('woods.jpg'))
  const src = local.url(first)
  assert.ok(src.startsWith('blob:'))
  assert.equal(local.url(first), src)
  assert.equal(local.url('full/unknown.jpg'), undefined)
  assert.deepEqual([...new Uint8Array(await (await fetch(src)).arrayBuffer())], [255, 216, 255, 217])
  local.dispose()
  await assert.rejects(() => fetch(src))
  await assert.rejects(indexArchive(makeArchive('options.rpy'), catalog))
  await assert.rejects(indexArchive(new Blob(['abc']), catalog))
})
test('图片目录支持攻略版和原目录，忽略同目录中的其他文件', async () => {
  const file = (path) =>
    Object.assign(new File(['data'], path.split('/').at(-1)), { webkitRelativePath: path })
  const local = indexDirectory(
    [
      file('game/' + first),
      file('game/' + catalog.get('thumb/zch1_1.png')),
      file('game/saves/persistent'),
      file('game/misc/game.png'),
    ],
    catalog,
  )
  assert.equal(local.size, 2)
  assert.equal(local.has(first), true)
  assert.equal(local.has('thumb/zch1_1.png'), true)
  assert.throws(() => indexDirectory([file('unrelated/zch1_1.jpg')], catalog))
})
const game = process.env.STP_GAME
test('实机资源包跨过 4 GiB 边界读取全部 907 幅图', { skip: !game }, async () => {
  const archive = await openAsBlob(join(game, 'game', 'archive.rpa'))
  const local = await indexArchive(archive, catalog)
  assert.equal(local.size, catalog.size)
  let checked = 0
  for (const name of catalog.keys()) {
    assert.ok(local.has(name), name)
    const file = join('public/game', name)
    if (!existsSync(file)) continue
    const image = await fetch(local.url(name))
    assert.ok(Buffer.from(await image.arrayBuffer()).equals(readFileSync(file)), name)
    checked++
  }
  local.dispose()
  console.log('匹配本机高清图片', checked)
})
