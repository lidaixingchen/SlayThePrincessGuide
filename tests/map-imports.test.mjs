import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

test('求路独立加载，脚本操作和条件解释保持单向依赖', async () => {
  const dependencies = new Set()
  const hooks = registerHooks({
    resolve(specifier, context, resolve) {
      const result = resolve(specifier, context)
      dependencies.add(result.url)
      return result
    },
  })
  try {
    await import('../src/domain/map-path.ts')
  } finally {
    hooks.deregister()
  }
  for (const name of ['route-operations', 'route-conditions']) {
    const url = new URL('../src/domain/' + name + '.ts', import.meta.url)
    assert.ok(!dependencies.has(url.href), name)
  }
})
