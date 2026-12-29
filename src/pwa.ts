import { reactive, watchEffect } from 'vue'
import { bi } from './state.ts'

type OfflinePhase = 'local' | 'unsupported' | 'preparing' | 'ready' | 'failed'
type GalleryCommand = 'status' | 'save-gallery' | 'clear-gallery'
type Activity = 'idle' | 'saving' | 'clearing' | 'checking' | 'updating'
type Notice = '' | 'error' | 'saved' | 'cleared' | 'current' | 'partial'

interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface WorkerProgress {
  saved: number
  failed: number
  total: number
  version: string
  done?: boolean
}

interface OfflineState {
  phase: OfflinePhase
  activity: Activity
  notice: Notice
  canInstall: boolean
  installed: boolean
  updateAvailable: boolean
  saved: number
  total: number
  failed: number
  version: string
}

export const offlineState: OfflineState = reactive({
  phase: 'unsupported',
  activity: 'idle',
  notice: '',
  canInstall: false,
  installed: false,
  updateAvailable: false,
  saved: 0,
  total: 0,
  failed: 0,
  version: '',
})

const messageTimeoutMs: number = 30_000
let installPrompt: InstallPrompt | null = null
let registration: ServiceWorkerRegistration | null = null
let workerUrl: string = ''
let wasControlled: boolean = false
let currentStatus: symbol | undefined

function controller(): ServiceWorker | null {
  // 浏览器强制刷新可绕过本页控制器，已激活的同作用域 Worker 仍能处理缓存命令。
  const current: ServiceWorker | null = navigator.serviceWorker.controller ?? registration?.active ?? null
  return current?.scriptURL === workerUrl ? current : null
}

function showProgress(progress: WorkerProgress): void {
  offlineState.saved = progress.saved
  offlineState.failed = progress.failed
  offlineState.total = progress.total
  offlineState.version = progress.version
}

function workerCommand(command: GalleryCommand): Promise<WorkerProgress> {
  return new Promise<WorkerProgress>(
    (resolve: (progress: WorkerProgress) => void, reject: (error: Error) => void): void => {
      const worker: ServiceWorker | null = controller()
      if (!worker) {
        reject(Error('Service worker unavailable'))
        return
      }
      const channel: MessageChannel = new MessageChannel()
      let timeout: number
      function close(): void {
        window.clearTimeout(timeout)
        channel.port1.close()
      }
      function failed(): void {
        close()
        reject(Error('Offline request failed'))
      }
      function resetTimeout(): void {
        window.clearTimeout(timeout)
        timeout = window.setTimeout(failed, messageTimeoutMs)
      }
      channel.port1.onmessage = (event: MessageEvent<WorkerProgress | { error: true }>): void => {
        if ('error' in event.data) {
          failed()
          return
        }
        if (event.data.done) {
          close()
          resolve(event.data)
        } else {
          showProgress(event.data)
          resetTimeout()
        }
      }
      resetTimeout()
      try {
        worker.postMessage(command, [channel.port2])
      } catch {
        failed()
      }
    },
  )
}

export async function refreshOffline(): Promise<void> {
  if (offlineState.phase !== 'ready' || offlineState.activity !== 'idle') return
  const request: symbol = Symbol('status')
  currentStatus = request
  try {
    const result: WorkerProgress = await workerCommand('status')
    if (currentStatus === request) showProgress(result)
  } catch {
    if (currentStatus === request) offlineState.notice = 'error'
  }
}

export async function manageGallery(command: 'save-gallery' | 'clear-gallery'): Promise<void> {
  if (offlineState.phase !== 'ready' || offlineState.activity !== 'idle') return
  // 打开面板时的查询可能晚于保存或清除完成，只有新的状态查询可更新计数。
  currentStatus = undefined
  offlineState.activity = command === 'save-gallery' ? 'saving' : 'clearing'
  offlineState.notice = ''
  try {
    const result: WorkerProgress = await workerCommand(command)
    showProgress(result)
    offlineState.notice = command === 'clear-gallery' ? 'cleared' : result.failed ? 'partial' : 'saved'
  } catch {
    offlineState.notice = 'error'
  } finally {
    offlineState.activity = 'idle'
  }
}

function readRegistration(): void {
  const active: ServiceWorker | null = controller()
  if (active) {
    offlineState.phase = 'ready'
    offlineState.updateAvailable = registration?.waiting?.scriptURL === workerUrl
    void refreshOffline()
  }
}

function watchWorker(worker: ServiceWorker): void {
  function readState(): void {
    readRegistration()
    if (worker.state === 'redundant') {
      if (controller()) offlineState.notice = 'error'
      else offlineState.phase = 'failed'
    }
  }
  worker.addEventListener('statechange', readState)
  readState()
}

export async function prepareOffline(): Promise<void> {
  offlineState.phase = 'preparing'
  try {
    registration = await navigator.serviceWorker.register(workerUrl, { updateViaCache: 'none' })
    registration.onupdatefound = (): void => {
      if (registration?.installing) watchWorker(registration.installing)
    }
    if (registration.installing) watchWorker(registration.installing)
    readRegistration()
  } catch {
    offlineState.phase = 'failed'
  }
}

export async function checkOfflineUpdate(): Promise<void> {
  if (!registration || offlineState.activity !== 'idle') return
  offlineState.activity = 'checking'
  offlineState.notice = ''
  try {
    await registration.update()
    const worker: ServiceWorker | null = registration.installing
    if (worker) {
      await new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
        function readState(): void {
          if (!worker || ['installing', 'parsed'].includes(worker.state)) return
          worker.removeEventListener('statechange', readState)
          if (worker.state === 'redundant') reject(Error('Offline update failed'))
          else resolve()
        }
        worker.addEventListener('statechange', readState)
        readState()
      })
    }
    readRegistration()
    if (!offlineState.updateAvailable) offlineState.notice = 'current'
  } catch {
    offlineState.notice = 'error'
  } finally {
    offlineState.activity = 'idle'
  }
}

export function applyOfflineUpdate(): void {
  const waiting: ServiceWorker | null | undefined = registration?.waiting
  if (!waiting || offlineState.activity !== 'idle') return
  offlineState.activity = 'updating'
  waiting.postMessage('activate-update')
}

export async function installOfflineApp(): Promise<void> {
  const prompt: InstallPrompt | null = installPrompt
  if (!prompt) return
  installPrompt = null
  offlineState.canInstall = false
  try {
    await prompt.prompt()
    const choice: { outcome: 'accepted' | 'dismissed' } = await prompt.userChoice
    if (choice.outcome === 'accepted') offlineState.installed = true
  } catch {
    offlineState.notice = 'error'
  }
}

export function setupOffline(): void {
  if (location.protocol === 'file:' || import.meta.env.MODE === 'offline') {
    offlineState.phase = 'local'
    return
  }
  if (
    import.meta.env.MODE !== 'web' ||
    !window.isSecureContext ||
    !['http:', 'https:'].includes(location.protocol) ||
    !('serviceWorker' in navigator)
  )
    return

  workerUrl = new URL('./sw.js', document.baseURI).href
  const standalone: MediaQueryList = window.matchMedia('(display-mode: standalone)')
  offlineState.installed =
    standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  standalone.addEventListener('change', (event: MediaQueryListEvent): void => {
    offlineState.installed = event.matches
  })
  window.addEventListener('beforeinstallprompt', (event: Event): void => {
    event.preventDefault()
    installPrompt = event as InstallPrompt
    offlineState.canInstall = true
  })
  window.addEventListener('appinstalled', (): void => {
    installPrompt = null
    offlineState.canInstall = false
    offlineState.installed = true
  })

  const manifest: HTMLLinkElement = document.createElement('link')
  manifest.rel = 'manifest'
  watchEffect((): void => {
    manifest.href = bi(['./app.webmanifest', './app.en.webmanifest'])
  })
  document.head.append(manifest)

  wasControlled = controller() !== null
  navigator.serviceWorker.addEventListener('controllerchange', (): void => {
    if (!controller()) return
    if (wasControlled || offlineState.activity === 'updating') {
      location.reload()
    } else {
      wasControlled = true
      readRegistration()
    }
  })
  void prepareOffline()
}
