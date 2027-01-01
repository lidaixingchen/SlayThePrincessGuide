import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, resolve, sep } from 'node:path'

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}
const host = '127.0.0.1'

export async function serveGuide(html) {
  const root = dirname(html)
  const server = createServer(async (request, response) => {
    const name = new URL(request.url, 'http://' + host).pathname.slice(1)
    const file = name ? resolve(root, decodeURIComponent(name)) : html
    if (!file.startsWith(root + sep)) return response.writeHead(404).end()
    try {
      const content = await readFile(file)
      response
        .writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream' })
        .end(content)
    } catch {
      response.writeHead(404).end()
    }
  })

  await new Promise((ready, reject) => {
    server.on('error', reject)
    server.listen(0, host, ready)
  })
  return { url: 'http://' + host + ':' + server.address().port + '/', close: () => server.close() }
}
