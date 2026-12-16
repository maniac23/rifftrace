import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { BACKEND_PORT } from '../../playwright.config'

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
const BACKEND_DIR = resolve(process.cwd(), '../backend')

export function makeWavBuffer(durationSeconds: number, frequency: number): Buffer {
  const sampleRate = 44100
  const frameCount = Math.floor(sampleRate * durationSeconds)
  const dataSize = frameCount * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let index = 0; index < frameCount; index += 1) {
    const sample = Math.round(12000 * Math.sin((2 * Math.PI * frequency * index) / sampleRate))
    buffer.writeInt16LE(sample, 44 + index * 2)
  }
  return buffer
}

export function startBackend(dataDir: string): ChildProcess {
  const child = spawn(
    'uv',
    ['run', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
    {
      cwd: BACKEND_DIR,
      env: { ...process.env, RIFFTRACE_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  child.stderr?.on('data', (chunk: Buffer) => {
    if (process.env.CI) process.stderr.write(chunk)
  })
  return child
}

export async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 30_000
  let lastError: unknown = null
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BACKEND_URL}/api/health`)
      if (response.ok) return
    } catch (error) {
      lastError = error
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 200))
  }
  throw new Error(`Backend did not become healthy: ${String(lastError)}`)
}

export async function stopBackend(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return
  child.kill('SIGTERM')
  const exited = once(child, 'exit')
  const timeout = new Promise((resolvePromise) => setTimeout(resolvePromise, 5_000))
  await Promise.race([exited, timeout])
  if (child.exitCode === null) {
    child.kill('SIGKILL')
    await once(child, 'exit')
  }
}
