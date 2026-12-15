/**
 * DSH SilentEra shell capability plugin (host half).
 *
 * The shell owns none of the UI: it registers named routes on the kernel's own
 * webserver, exactly the seam the official packages use (`ctx.webServer.register`
 * with an exact route + a Fetch `resource`). The official settings surface consumes
 * these routes; nothing here paints anything.
 */
export const name = 'silentera-shell'

export const inject = ['webServer']

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' }

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/silentera/status',
    auth: 'anonymous',
    resource: async () => json({
      ok: true,
      product: 'DSH SilentEra',
      pid: process.pid,
      at: new Date().toISOString(),
    }),
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/silentera/capabilities',
    auth: 'anonymous',
    resource: async () => {
      const entries = ctx.get('tools')?.list?.() ?? []
      return json({ count: Array.isArray(entries) ? entries.length : null })
    },
  }))
}