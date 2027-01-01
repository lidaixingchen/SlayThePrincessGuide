import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'

test('命令行游戏目录传给游戏脚本及其前置测试', async (context) => {
  const game = resolve('本机游戏目录')
  const previous = process.env.STP_GAME
  const argv = process.argv
  const spawn = context.mock.method(childProcess, 'spawnSync', () => ({ status: 0 }))
  syncBuiltinESMExports()
  try {
    delete process.env.STP_GAME
    process.argv = [argv[0], 'tools/assets.mjs', '--routes', game]
    await import('../tools/assets.mjs')
    const calls = spawn.mock.calls.map(({ arguments: [, args, options] }) => ({
      task: args.slice(args.indexOf('-X') + 2),
      game: options.env.STP_GAME,
    }))
    assert.deepEqual(calls, [
      { task: ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py'], game },
      { task: ['tools/verify_routes.py', game], game },
    ])
  } finally {
    process.argv = argv
    if (previous !== undefined) process.env.STP_GAME = previous
    spawn.mock.restore()
    syncBuiltinESMExports()
  }
})
