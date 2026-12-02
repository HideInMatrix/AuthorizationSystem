import { spawn } from 'node:child_process'

const compiler = spawn(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], { stdio: 'inherit' })
const server = spawn(process.execPath, ['--watch', '--env-file-if-exists=../../.env', 'dist/main.js'], { stdio: 'inherit' })
let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  compiler.kill('SIGTERM')
  server.kill('SIGTERM')
  process.exitCode = code
}
for (const child of [compiler, server]) {
  child.on('error', () => stop(1))
  child.on('exit', code => stop(code ?? 1))
}
process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
