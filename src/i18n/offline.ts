import type { Pair } from '../domain/catalog.ts'

export const offlineText = {
  title: ['安装与离线阅读', 'Install and read offline'],
  local: ['当前文件可直接离线打开。', 'You can open this copy directly while offline.'],
  unsupported: [
    '此浏览器或访问地址不支持网页离线功能。请使用支持离线应用的浏览器打开 HTTPS 网站。',
    'Offline access is unavailable here. Open the HTTPS website in a browser that supports offline apps.',
  ],
  preparing: ['正在准备离线攻略…', 'Preparing the offline guide…'],
  prepareFailed: [
    '离线攻略准备失败，请联网后重试。',
    'The offline guide could not be prepared. Reconnect and retry.',
  ],
  ready: [
    '攻略已可离线打开，浏览过的预览图会保存在此设备。',
    'The guide is ready offline. Viewed previews are saved on this device.',
  ],
  gallery: ['图集预览缓存', 'Saved gallery previews'],
  save: ['下载整个图集', 'Download entire gallery'],
  retry: ['重试', 'Retry'],
  clear: ['清除图集缓存', 'Clear saved gallery'],
  saving: ['正在下载图集…', 'Downloading gallery…'],
  clearing: ['正在清除图集…', 'Clearing saved gallery…'],
  partial: [
    '部分预览图下载失败。重试会接着下载缺失的图片。',
    'Some previews failed. Retry to download the missing images.',
  ],
  failed: ['操作失败，请重试。', 'The operation failed. Try again.'],
  saved: ['图集已可离线查看。', 'The gallery is ready offline.'],
  cleared: ['图集缓存已清除。', 'Saved gallery previews were cleared.'],
  check: ['检查更新', 'Check for updates'],
  checking: ['正在检查更新…', 'Checking for updates…'],
  update: ['更新并重新打开', 'Update and reopen'],
  updating: ['正在应用更新…', 'Applying the update…'],
  updateReady: [
    '新版已准备好。图集内容相同时，已保存的预览会继续保留。',
    'An update is ready. Your saved previews stay available when the gallery is unchanged.',
  ],
  current: ['攻略已是最新版。', 'The guide is up to date.'],
  version: ['版本', 'Version'],
  install: ['安装攻略', 'Install guide'],
  installed: ['攻略已安装。', 'The guide is installed.'],
  installHelp: [
    '如浏览器提供安装功能，可在菜单中选择「安装应用」或「添加到主屏幕」。也可直接在浏览器中离线阅读。',
    'If your browser offers installation, choose Install app or Add to Home Screen from its menu. You can also read offline in the browser.',
  ],
} satisfies Record<string, Pair>
