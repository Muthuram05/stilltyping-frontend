
// PostHog calls this a write-only key and states it is safe in public apps: it can send
// events, never read them. Keeping it here rather than only in an environment variable
// means a deploy cannot silently lose analytics by forgetting to set one.
const KEY = (import.meta.env.VITE_POSTHOG_KEY as string | undefined) ?? 'phc_nBxYhVLqPYRtXT9RwRYdqCqsQMGd9THiSHAk9pu5VUWk';
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? 'https://us.i.posthog.com';

// Running the app locally should not add to the real product data.
const LOCAL = ['localhost', '127.0.0.1', ''];

type Client = typeof import('posthog-js').default;
type Props = Record<string, string | number | boolean>;

let client: Client | null = null;
let loading: Promise<void> | null = null;

/**
 * Loads PostHog after the page is interactive. It is a large library and nobody is
 * waiting on it, so it must not sit in the bundle the dashboard needs to render.
 */
export function startAnalytics(): void {
  if (!KEY || loading || LOCAL.includes(window.location.hostname)) return;
  loading = import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(KEY, {
        api_host: HOST,
        // This dashboard shows your customers' handles and the text of their messages.
        // Recording the screen would send all of that to PostHog, so replay is off...
        disable_session_recording: true,
        // ...and so is autocapture, which attaches the text of whatever was clicked and
        // would pick up a message the moment someone clicked one. Every event is named
        // by hand and carries the shape of what happened, never its content.
        autocapture: false,
        capture_pageview: true,
      });
      client = posthog;
    })
    .catch(() => {
      // Analytics must never be the reason the app misbehaves.
    });
}

function whenReady(use: (client: Client) => void): void {
  if (!loading) return;
  void loading.then(() => {
    try {
      if (client) use(client);
    } catch {
      // ignore
    }
  });
}

export function identify(analyticsId: string, properties: Props = {}): void {
  // A one-way hash the server computes; the real id never leaves our side. The guard
  // covers the minutes between the two deploys, when the field may not be there.
  if (!analyticsId) return;
  whenReady((posthog) => posthog.identify(analyticsId, properties));
}

export function track(event: string, props: Props = {}): void {
  whenReady((posthog) => posthog.capture(event, props));
}

export function forgetUser(): void {
  whenReady((posthog) => posthog.reset());
}
