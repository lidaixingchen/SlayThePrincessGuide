import { spawnSync } from 'node:child_process'
const check = process.argv.includes('--verify')
const paths = process.argv.slice(2).filter((arg) => arg !== '--verify')
const root = paths.length && !paths[0].startsWith('--') ? paths.shift() : process.env.STP_GAME
if (!root) throw new Error('请提供本机游戏目录，或设置 STP_GAME。')
const conda = process.env.CONDA_EXE || 'conda'
const task = check ? 'tools/verify_game.py' : 'tools/extract_game.py'
const proc = spawnSync(conda, ['run', '-n', 'base', 'python', task, root, ...paths], {
  stdio: 'inherit',
  windowsHide: true,
})
if (proc.error) throw proc.error
process.exitCode = proc.status ?? 1
