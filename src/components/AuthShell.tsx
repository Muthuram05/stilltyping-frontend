import type { ReactNode } from 'react';
import { Icon, MetaLogo } from '../icons';

/* The two sign-in screens (Google, then Instagram) share this frame: the form on paper,
   and a dark panel that shows what the next evening looks like. It fits one screen on a
   laptop; on a phone the form comes first and the panel follows, shortened. */

const moments = [
  { who: 'meera.k', said: 'விலை என்ன?', cls: 'l-ta', result: 'Answered in Tamil', time: '2s' },
  { who: 'rahul.dsgn', said: 'कीमत?', cls: 'l-hi', result: 'Answered in Hindi', time: '2s' },
  { who: 'anu.makes', said: 'LINK pls', cls: '', result: 'Your link, in their DMs', time: '1s' },
];

export function Wordmark() {
  return (
    <span className="word">
      <img src="/stilltyping.png" width={28} height={28} alt="" />
      <span>stilltyping</span>
    </span>
  );
}

export function Steps({ step }: { step: 1 | 2 }) {
  return (
    <ol className="au-steps" aria-label="Steps">
      <li className={step === 1 ? 'on' : 'done'} aria-current={step === 1 ? 'step' : undefined}>
        <span>{step === 1 ? 1 : <Icon name="check" size={13} />}</span>Sign in
      </li>
      <li className={step === 2 ? 'on' : ''} aria-current={step === 2 ? 'step' : undefined}>
        <span>2</span>Connect Instagram
      </li>
    </ol>
  );
}

export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="au">
      <main className="au-form-side">
        <div className="au-top">
          <Wordmark />
        </div>
        <div className="au-card">{children}</div>
        <nav className="au-links" aria-label="Legal">
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="https://stilltyping.in/support">Support</a>
        </nav>
      </main>

      <aside className="au-dark" aria-label="About stilltyping">
        <div className="au-dark-top">
          <span className="au-meta ig-ring">
            <MetaLogo height={14} />
            <span>Verified business</span>
          </span>
        </div>

        <div className="au-copy">
          <h2>
            You make the reel. <em>We’ll take the “price?” that follows.</em>
          </h2>
          <p>
            Pick the words that matter and write the reply once. stilltyping sends it the
            moment someone asks, in English, <span className="l-ta">தமிழ்</span>,{' '}
            <span className="l-hi">हिन्दी</span>, <span className="l-ml">മലയാളം</span>,{' '}
            <span className="l-kn">ಕನ್ನಡ</span> or <span className="l-te">తెలుగు</span>.
          </p>
        </div>

        <figure className="au-moments" aria-hidden="true">
          <figcaption>
            <span>Tonight, while you were offline</span>
            <em>Example</em>
          </figcaption>
          <ul>
            {moments.map((m) => (
              <li key={m.who}>
                <span className="au-av">{m.who.slice(0, 1).toUpperCase()}</span>
                <div>
                  <b>@{m.who}</b> commented <q className={m.cls}>{m.said}</q>
                  <small>
                    <Icon name="check" size={13} />
                    {m.result} · {m.time}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </figure>

        <ul className="au-trust">
          <li><Icon name="shield" size={15} />You approve access on Instagram</li>
          <li><Icon name="lock" size={15} />We never see your password</li>
          <li><Icon name="pause" size={15} />Pause or disconnect any time</li>
        </ul>
      </aside>
    </div>
  );
}
