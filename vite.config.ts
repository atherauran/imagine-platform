import { defineConfig, loadEnv, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { onRequestGet } from './functions/api/ftc.ts'
import { onRequestPost } from './functions/api/reset.ts'
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '') as Parameters<typeof onRequestPost>[0]['env']
  const api = (server: Pick<ViteDevServer, 'middlewares'>) => {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/api/')) return next()
      try {
        const url = new URL(req.url, 'http://localhost')
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const request = new Request(url, {
          method: req.method,
          headers: { authorization: req.headers.authorization || '' },
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        })
        const result =
          url.pathname === '/api/ftc'
            ? await onRequestGet({ request })
            : url.pathname === '/api/reset' && req.method === 'POST'
              ? await onRequestPost({ request, env })
              : new Response(null, { status: 404 })
        res.writeHead(result.status, Object.fromEntries(result.headers))
        res.end(Buffer.from(await result.arrayBuffer()))
      } catch (e) {
        next(e)
      }
    })
  }
  return {
    build: {
      rolldownOptions: {
        output: { codeSplitting: { groups: [{ name: 'supabase', test: /node_modules\/@supabase\// }] } },
      },
    },
    plugins: [react(), { name: 'local-api', configureServer: api, configurePreviewServer: api }],
  }
})
