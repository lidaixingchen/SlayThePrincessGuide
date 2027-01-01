import { spawnSync } from 'node:child_process'
const check = process.argv.includes('--verify')
const routes = process.argv.includes('--routes')
const paths = process.argv.slice(2).filter((arg) => arg !== '--verify' && arg !== '--routes')
const root = paths.length && !paths[0].startsWith('--') ? paths.shift() : process.env.STP_GAME
if (!root) throw new Error('请提供本机游戏目录，或设置 STP_GAME。')
const conda = process.env.CONDA_EXE || 'conda'
const tasks = routes
  ? [
      ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py'],
      ['tools/verify_routes.py', root],
    ]
  : check
    ? [
        ['tools/verify_game.py', root, ...paths],
        ['tools/map-events-evidence.py', root],
      ]
    : [['tools/extract_game.py', root, ...paths]]
for (const task of tasks) {
  const proc = spawnSync(conda, ['run', '-n', 'base', 'python', '-B', '-X', 'utf8', ...task], {
    env: { ...process.env, STP_GAME: root, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    stdio: 'inherit',
    windowsHide: true,
  })
  if (proc.error) throw proc.error
  if (proc.status !== 0) {
    process.exitCode = proc.status ?? 1
    break
  }
}
