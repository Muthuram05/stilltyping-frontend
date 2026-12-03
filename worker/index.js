// Cloudflare Worker for the dashboard. The browser only ever talks to this origin, so
// the login cookie stays first-party: API, login and webhook calls are forwarded to
// stilltyping-backend on Render, and everything else is the single-page app from ./dist.
// (On Netlify, public/_redirects did this; Workers static assets cannot proxy.)

const BACKEND_PATHS = [/^\/api\//, /^\/auth\//, /^\/webhook$/, /^\/healthz$/];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!BACKEND_PATHS.some((re) => re.test(url.pathname))) {
      return env.ASSETS.fetch(request);
    }

    const backend = new URL(env.BACKEND_URL);
    const target = new URL(url.pathname + url.search, backend);
    const headers = new Headers(request.headers);
    headers.set('X-Forwarded-Host', url.host);
    headers.set('X-Forwarded-Proto', url.protocol.replace(':', ''));

    // redirect: 'manual' so the backend's 302s (Google, Meta, back to /) reach the browser
    // with their Set-Cookie headers, instead of being followed here.
    const res = await fetch(target, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
    });
    return new Response(res.body, res);
  },
};
