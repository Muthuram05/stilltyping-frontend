import { useEffect, useState } from 'react';
import { forgetUser, identify, track } from './analytics';
import { api, ApiError } from './api';
import ConnectPage from './components/ConnectPage';
import Dashboard from './components/Dashboard';
import LoginPage from './components/LoginPage';
import { DeletionPage, PrivacyPage, TermsPage } from './components/LegalPages';
import type { Session } from './types';

type Flash = { kind: 'error' | 'warning'; text: string } | null;

function readFlash(): Flash {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  const warning = params.get('warning');
  if (error || warning) window.history.replaceState(null, '', window.location.pathname);
  if (error) return { kind: 'error', text: error };
  if (warning) return { kind: 'warning', text: warning };
  return null;
}

export default function App() {
  const path = window.location.pathname;
  if (path === '/privacy') return <PrivacyPage />;
  if (path === '/terms') return <TermsPage />;
  if (path === '/deletion') return <DeletionPage />;
  return <Home />;
}

function Home() {
  const [flash, setFlash] = useState<Flash>(readFlash);
  const [session, setSession] = useState<Session | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'out'>('loading');

  useEffect(() => {
    api
      .session()
      .then((s) => {
        setSession(s);
        setState('ready');
        // Identify by the user, not the Instagram account. Someone is a person from the
        // moment they sign in with Google, which is before any account exists, and has to
        // stay the same person once they connect one — identifying by the account's hash
        // would split one person into two and break every funnel across that step.
        identify(s.user.analytics_id, { instagram_connected: Boolean(s.account) });
        track('session_started', { instagram_connected: Boolean(s.account) });
        if (s.account) track('dashboard_viewed');
      })
      .catch((err) => {
        if (!(err instanceof ApiError && err.status === 401)) {
          setFlash({ kind: 'error', text: `Could not reach the server: ${err.message}` });
        }
        setState('out');
      });
  }, []);

  function signedOut() {
    setSession(null);
    setState('out');
  }

  async function logout() {
    await api.logout();
    forgetUser();
    signedOut();
  }

  const banner = flash && (
    <div className={`banner banner-${flash.kind}`} role="alert">
      <span>{flash.text}</span>
      <button className="banner-close" aria-label="Dismiss" onClick={() => setFlash(null)}>
        ×
      </button>
    </div>
  );

  if (state === 'loading') {
    return <div className="center muted" aria-busy="true">Loading…</div>;
  }
  if (state === 'out' || !session) {
    return (
      <>
        {banner}
        <LoginPage />
      </>
    );
  }
  if (!session.account) {
    return (
      <>
        {banner}
        <ConnectPage user={session.user} onLogout={logout} />
      </>
    );
  }
  return (
    <>
      {banner}
      <Dashboard
        user={session.user}
        me={session.account}
        onMeChange={(account) => setSession((s) => (s ? { ...s, account } : s))}
        onLogout={logout}
        onDisconnected={() => setSession((s) => (s ? { ...s, account: null } : s))}
        onDeleted={signedOut}
      />
    </>
  );
}
