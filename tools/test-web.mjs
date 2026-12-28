import { spawnSync } from 'node:child_process'
import { onlineFolder } from './media.mjs'
const run = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--test', 'tests/publish.test.mjs'],
  {
    env: { ...process.env, STP_WEB_ROOT: onlineFolder },
    stdio: 'inherit',
  },
)
if (run.error) throw run.error
process.exitCode = run.status ?? 1
