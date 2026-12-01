import { Icon } from '../icons';
import type { User } from '../types';
import AuthShell, { Steps } from './AuthShell';

/** Step two: signed in with Google, no Instagram account connected yet. */
export default function ConnectPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  return (
    <AuthShell>
      <Steps step={2} />
      <h1>Connect your Instagram</h1>
      <p className="au-lede">
        stilltyping replies from your Instagram account, so Instagram asks for your
        permission. You approve it there; we never see your password.
      </p>
      <ul className="au-checks">
        <li>
          <Icon name="user" size={18} />
          <span>
            <b>A Business or Creator account.</b> A personal account can switch for free in
            the Instagram app, in about a minute.
          </span>
        </li>
        <li>
          <Icon name="shield" size={18} />
          <span>
            <b>Only what replying needs.</b> Reading comments and messages, and sending your
            replies.
          </span>
        </li>
        <li>
          <Icon name="key" size={18} />
          <span>
            <b>Linked to you.</b> Once connected, this Instagram account belongs to{' '}
            <b>{user.email}</b> and nobody else can connect it.
          </span>
        </li>
      </ul>
      <a className="btn btn-primary btn-block au-ig" href="/auth/instagram">
        <Icon name="instagram" size={20} />
        Connect Instagram
      </a>
      <ol className="au-next" aria-label="What happens next">
        <li><span>1</span><p>Instagram’s own page opens, so your password stays with Instagram.</p></li>
        <li><span>2</span><p>Pick <b>Continue with Instagram</b> and approve.</p></li>
        <li><span>3</span><p>You land back here, on your dashboard.</p></li>
      </ol>
      <p className="au-who">
        Signed in as <b>{user.email}</b> ·{' '}
        <button type="button" className="link" onClick={onLogout}>
          Not you? Log out
        </button>
      </p>
    </AuthShell>
  );
}
