import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'

/* ────────────────────────────────────────────────────────────────────────────
   Разбор корзины rubilnik.ru на стороне dev-сервера.
   Самодостаточный модуль: не импортирует исходники приложения.
   Наименование товара — последний текстовый блок перед ценой/наличием,
   поэтому служебные подсказки шапки («Стоимость и количество может
   отличаться…») не подменяют собой описание автомата/кабеля.
   ──────────────────────────────────────────────────────────────────────────── */

interface RubItem {
  id: string
  name: string
  code: string
  unit: string
  pack: number
  price: number
  club: number | null
  retail: number | null
  qty: number | null
  sum: number | null
  stock: number | null
}

const num = (s: string) => Number(s.replace(/[\s\u00A0]/g, '').replace(',', '.')) || 0
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

const decode = (s: string) => s
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&laquo;/gi, '«')
  .replace(/&raquo;/gi, '»')
  .replace(/&mdash;/gi, '—')
  .replace(/&#(\d+);/g, (_m, d: string) => String.fromCharCode(Number(d)))

const strip = (s: string) => decode(
  s
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|tr|td|th|h[1-6]|section|article|header|footer|ul|ol|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '),
).split('\n').map((x) => norm(x)).filter(Boolean).join('\n')

const toText = (html: string) => strip(html)

const JUNK = /^(Каталог|Корзина|Кабинет|Избранные|Сравнение|Акции|Магазины|Telegram|Войти|Ваш город|Екатеринбург|shop@|пер\. Мельковский|Заказать звонок|Задать вопрос|Контактная информация|Для бизнеса|Телефоны|Мой кабинет|Главная|Личный кабинет|Поиск|Найти|Закрыть|Очистить|Добавить в корзину|Заменить корзину|Общая стоимость|Готовы к заказу|Актуальные цены|Стоимость и количество|Чтобы увидеть|Активируйте|Для вас составили|Поделиться корзиной)/i
const INFO = /может отличаться|зависимости от|выбранного региона|группы пользователей|других условий|актуальные для вас|деактивируйте|активируйте эту|на момент составления/i

const looksLikeCode = (s: string) => /function\s*\(|=>|\bvar\s|\bconst\s|\blet\s|className|document\.|window\.|navigator|\.test\(|[{};]/.test(s)
const looksLikePrice = (s: string) => /руб/i.test(s) || /^\d[\d\s\u00A0.,]*$/.test(s)
const wordCount = (s: string) => (s.match(/[а-яa-zё]+/gi) ?? []).length

const cleanName = (s: string) => norm(
  s
    .replace(/•/g, ' ')
    .replace(/В наличии:\s*[\d\s\u00A0]*/gi, ' ')
    .replace(/ЭМКод\s*:?\s*\d+/gi, ' ')
    .replace(/Арт\.?:?\s*[\w-]+/gi, ' '),
)

const packOf = (unit: string, name: string): number => {
  const u = unit.match(/^(\d+)\s*шт/i)
  if (u) return Number(u[1])
  const bob = name.match(/(?:бухт\w*|боб\w*)\s*(\d+)\s*м/i) ?? name.match(/(\d+)\s*м\s*(?:бухт|боб)/i)
  if (bob) return Number(bob[1])
  const up = name.match(/упак\.?\s*(\d+)\s*шт/i)
  if (up) return Number(up[1])
  if (/^(боб|бухт)/i.test(unit)) return 0
  return 1
}

const PRICE_RE = /(\d[\d \u00A0]*(?:[.,]\d+)?)\s*руб/gi

function itemFromText(raw: string): RubItem | null {
  if (!/руб/i.test(raw)) return null
  const code = (raw.match(/ЭМКод\s*:?\s*(\d{6,})/i) ?? [])[1] ?? ''
  const t = raw
    .replace(/ЭМКод\s*:?\s*\d{6,}/gi, ' ')
    .replace(/Арт\.?:?\s*[\w-]+/gi, ' ')

  const uIdx = t.search(/цена за\s*1/i)
  const before = uIdx >= 0 ? t.slice(0, uIdx) : t
  const after = uIdx >= 0 ? t.slice(uIdx) : ''

  const pb = [...before.matchAll(PRICE_RE)].map((m) => num(m[1])).filter((v) => v > 0)
  const pa = [...after.matchAll(PRICE_RE)].map((m) => num(m[1])).filter((v) => v > 0)
  const price = pb.length ? pb[pb.length - 1] : (pa.length ? pa[0] : 0)
  if (!price) return null
  const sum = pa.length ? pa[0] : (pb.length > 1 ? pb[pb.length - 1] : null)

  const stockM = t.match(/В наличии:\s*([\d\s\u00A0]+)/i)
  const unitM = t.match(/цена за\s*1\s*([^\n]+)/i)
  let unit = unitM ? norm(unitM[1]) : 'шт'
  const cut = unit.match(/^(\d+\s*шт|шт|м|боб\w*|бухт\w*|упак\w*|компл\w*)/i)
  if (cut) unit = cut[1]

  const qtySrc = (uIdx >= 0 ? after : t).replace(/цена за\s*1\s*[^\n]+/gi, '')
  const qtyM = qtySrc.match(/(?:^|\n)\s*(\d+(?:[.,]\d+)?)\s*(шт|м|боб|бухт\w*|упак\w*|компл\w*)\s*(?:\n|$)/i)

  const candidates = before.split('\n').map(cleanName).filter(Boolean)
    .filter((s) => !looksLikePrice(s) && !looksLikeCode(s) && !JUNK.test(s) && !INFO.test(s) && s.length >= 15 && wordCount(s) >= 2)
  const name = candidates.length ? candidates[candidates.length - 1] : undefined
  if (!name) return null

  const clubM = t.match(/клубн\w*[^\n]*?(\d[\d \u00A0]*)\s*руб/i)
  const retailM = t.match(/Розничная[^\n]*?(\d[\d \u00A0]*)\s*руб/i)
  const club = clubM ? num(clubM[1]) : null
  const retail = retailM ? num(retailM[1]) : null

  return {
    id: code || name,
    name,
    code,
    unit: /^(боб|бухт)/i.test(unit) && packOf(unit, name) > 0 ? 'м' : unit.replace(/^(\d+)\s*шт.*/i, 'шт'),
    pack: packOf(unit, name),
    price: club ?? price,
    club,
    retail,
    qty: qtyM ? num(qtyM[1]) : null,
    sum,
    stock: stockM ? num(stockM[1]) : null,
  }
}

const dedupe = (items: RubItem[]) => {
  const seen = new Set<string>()
  return items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)))
}

function parseText(text: string): RubItem[] {
  const out: RubItem[] = []
  let buf: string[] = []
  const flush = () => {
    if (buf.length) {
      const it = itemFromText(buf.join('\n'))
      if (it) out.push(it)
    }
    buf = []
  }
  for (const line of text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
    const startsName = !looksLikePrice(line) && !looksLikeCode(line) && !JUNK.test(line) && !INFO.test(line) && line.length >= 15 && wordCount(line) >= 2
      && !/^(В наличии|ЭМКод|цена за|Цена по|Розничная|Арт)/i.test(line)
    if (startsName && buf.some((b) => /руб/i.test(b))) flush()
    buf.push(line)
  }
  flush()
  return dedupe(out)
}

function parseBasket(html: string): RubItem[] {
  const rows = html.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? []
  const texts = rows
    .map((r) => (r.match(/<td\b[\s\S]*?<\/td>/gi) ?? []).map(strip))
    .filter((c) => c.length >= 3)
    .map((c) => c.join('\n'))
  let items = texts.map(itemFromText).filter((x): x is RubItem => !!x)

  if (!items.length) {
    const anchors = [...html.matchAll(/цена за\s*1/gi)]
    if (anchors.length) {
      const chunks = anchors.map((m, i) => html.slice(
        i ? (anchors[i - 1].index ?? 0) + anchors[i - 1][0].length : 0,
        (m.index ?? 0) + m[0].length + 900,
      ))
      items = chunks.map((c) => itemFromText(strip(c))).filter((x): x is RubItem => !!x)
    }
  }
  if (!items.length) items = parseText(toText(html))
  return dedupe(items)
}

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
      const text = toText(html)
      send(200, {
        ok: true,
        items: parseBasket(html),
        shell: !/руб/i.test(text),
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
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), rubApi()],
  server: { proxy: rubProxy },
  preview: { proxy: rubProxy },
})