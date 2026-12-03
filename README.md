# stilltyping-frontend: StillTyping dashboard

React dashboard for **StillTyping**: when someone comments a keyword (like `link`) on your
Instagram reel, or sends it to you as a DM, they automatically get your reply. The API lives in
[stilltyping-backend](https://github.com/admin-stilltyping/stilltyping-backend).

- **Sign in with Google, then connect Instagram** (the account is tied to that sign-in)
- **Five tabs**: Home (status, reply meter, latest replies, invites), Automations, Test, Activity, Account.
  On a phone they sit at the bottom of the screen.
- **The free plan**: reply meter with an 80% notice, a one-time "Need more replies?" question at the
  limit, invite link (+500 replies a month each), 5-automation limit messages
- **Create automations**: choose whether it listens on comments, DMs or both; pick a reel or all reels,
  enter keywords, write the DM with a live preview, and optionally add a public reply.
- **Manage automations**: pause, edit or delete.
- **Test an automation**: see what a comment or a DM would be answered with, without sending anything.
- **Activity and stats**: an activity log (refreshes every 30 s), DMs sent and failures.
- **Required pages**: privacy policy and data-deletion pages, needed for Meta App Review.
- Works on mobile and in dark mode.

## Stack

React 19 · TypeScript · Vite · Vitest + Testing Library · Playwright

## How it talks to the backend

The browser only ever talks to the frontend's own domain:

- **Local dev:** Vite forwards `/api`, `/auth`, `/webhook` to `http://localhost:8000` (set `BACKEND_URL` to change).
- **Production (Cloudflare Workers):** [`worker/index.js`](worker/index.js) forwards the same paths
  (plus `/healthz`) to `BACKEND_URL`, set in [`wrangler.jsonc`](wrangler.jsonc); everything else is served from `dist`.

Because of this, the login cookie is first-party and works in every browser. No CORS is needed.

## Run locally

```bash
npm install
npm run dev            # http://localhost:5173, needs stilltyping-backend running on :8000
ngrok http 5173        # Instagram needs HTTPS: put this URL in stilltyping-backend's BASE_URL and open it
```

## Deploy on Cloudflare Workers

1. **Workers & Pages → Create → Import a repository →** this repo. Build command `npm run build`;
   deploy command `npx wrangler deploy` (uses [`wrangler.jsonc`](wrangler.jsonc)).
2. `BACKEND_URL` in `wrangler.jsonc` must be the real stilltyping-backend service URL.
3. Use the Worker's domain as stilltyping-backend's `BASE_URL`, and in the Meta app settings (see stilltyping-backend's README).

## Tests

```bash
npm run typecheck
npm test                     # component and matcher tests

# End-to-end: real stilltyping-backend + real browser, Instagram faked (desktop + mobile, 16 tests)
git clone https://github.com/admin-stilltyping/stilltyping-backend ../stilltyping-backend
pip install -r ../stilltyping-backend/requirements.txt
npx playwright install chromium
npm run test:e2e             # BACKEND_DIR / PYTHON env vars override paths
```

The E2E tests log in, create an automation for a reel, send signed Instagram webhooks, check exactly
one DM is sent, then pause, edit and delete. CI runs everything on every push. If stilltyping-backend is
private, add a `BACKEND_REPO_TOKEN` secret so CI can check it out.

## Layout

```
src/
  App.tsx              login / dashboard / privacy / deletion
  api.ts, types.ts     typed API client
  components/          Dashboard, RuleForm, MediaPicker, RuleList, CommentTester, ActivityLog, LegalPages
e2e/app.spec.ts        Playwright tests
worker/index.js        Cloudflare Worker: proxies /api, /auth, /webhook to the backend
```
