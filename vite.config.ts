import { defineConfig, type ProxyOptions, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { onRequestGet } from './functions/api/ftc.ts'

const proxyKey = process.env.IMAGINE_DEV_PROXY_KEY
const proxy: Record<string, ProxyOptions> = {
  '/api/workspace': {
    target: proxyKey ? 'http://127.0.0.1:17827' : 'http://127.0.0.1:17826',
    headers: proxyKey ? { 'X-Imagine-Proxy-Key': proxyKey, 'X-Imagine-Client-IP': 'local-dev' } : undefined,
    configure(proxy) {
      proxy.on('proxyRes', (response) => {
        const cookies = response.headers['set-cookie']
        if (cookies)
          response.headers['set-cookie'] = cookies.map((cookie) =>
            cookie.startsWith('imagine_session=') ? cookie.replace(/;\s*Secure(?=;|$)/i, '') : cookie,
          )
      })
    },
  },
}
const api = (server: Pick<ViteDevServer, 'middlewares'>) => {
  server.middlewares.use(async (req, res, next) => {
    const url = new URL(req.url || '/', 'http://localhost')
    if (url.pathname !== '/api/ftc' || req.method !== 'GET') return next()
    try {
      const result = await onRequestGet({ request: new Request(url) })
      res.writeHead(result.status, Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
    } catch (error) {
      next(error)
    }
  })
}

export default defineConfig({
  server: { proxy },
  plugins: [react(), { name: 'local-ftcscout', configureServer: api, configurePreviewServer: api }],
})
