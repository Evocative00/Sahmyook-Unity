import handler from 'vinext/server/fetch-handler'

// In development the localhost-only Sites middleware injects a mock identity.
// A standalone build has no trusted identity proxy. Never accept identity
// headers from the internet. Only enable the production path behind Sites.
export default {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    if (!import.meta.env.DEV && env.TRUST_SITES_AUTH !== '1') {
      const clean = new Headers(request.headers)
      for (const key of [...clean.keys()]) {
        if (key.startsWith('oai-authenticated-user-')) clean.delete(key)
      }
      request = new Request(request, { headers: clean })
    }
    return handler.fetch(request, env, ctx)
  },
}
