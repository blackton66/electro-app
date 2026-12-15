import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { htmlToText, looksLikeShell, parseRowsHtml } from './src/calc/rubcore.ts'

/* Разбор корзины живёт в src/calc/rubcore.ts (единый источник правды).
   Здесь только транспорт: прокси /rub-proxy и middleware /rub-api/basket. */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

const rubProxy = {
  '/rub-proxy': {
    target: 'https://rubilnik.ru',
    changeOrigin: true,
    secure: true,
    rewrite: (p: string) => p.replace(/^\/rub-proxy/, ''),
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'ru-RU,ru;q=0.9',
    },
  },
}

function rubApi(): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    if (!req.url || !req.url.startsWith('/rub-api/basket')) return next()
    const send = (code: number, body: unknown) => {
      res.statusCode = code
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(JSON.stringify(body))
    }
    try {
      const u = new URL(req.url, 'http://localhost')
      const target = u.searchParams.get('url') ?? ''
      let parsed: URL
      try { parsed = new URL(target) } catch { return send(400, { ok: false, error: 'Некорректная ссылка' }) }
      if (!/(^|\.)rubilnik\.ru$/.test(parsed.hostname)) return send(400, { ok: false, error: 'Поддерживается только rubilnik.ru' })
      if (!/\/sharebasket\//.test(parsed.pathname)) return send(400, { ok: false, error: 'Нужна ссылка на общую корзину /sharebasket/…' })

      const r = await fetch(parsed.toString(), {
        redirect: 'follow',
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        },
      })
      const html = await r.text()
      const text = htmlToText(html)
      send(200, {
        ok: true,
        items: parseRowsHtml(html),
        shell: looksLikeShell(html),
        snippet: text.split('\n').slice(0, 40).join('\n'),
        status: r.status,
      })
    } catch (e) {
      send(502, { ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return {
    name: 'electrocalc-rub-api',
    configureServer(server) { server.middlewares.use(handler) },
    configurePreviewServer(server) { server.middlewares.use(handler) },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), rubApi()],
  server: { proxy: rubProxy },
  preview: { proxy: rubProxy },
})