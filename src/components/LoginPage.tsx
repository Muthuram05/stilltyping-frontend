import { GoogleG, Icon } from '../icons';
import AuthShell, { Steps } from './AuthShell';

/** An invite link looks like /?ref=CODE. Carried through Google sign-in to the server. */
export function inviteCode(): string | null {
  const code = new URLSearchParams(window.location.search).get('ref');
  return code && /^[A-Za-z0-9]{4,16}$/.test(code) ? code.toUpperCase() : null;
}

export default function LoginPage() {
  const ref = inviteCode();
  const href = ref ? `/auth/google?ref=${encodeURIComponent(ref)}` : '/auth/google';
  return (
    <AuthShell>
      <Steps step={1} />
      <h1>Sign in to stilltyping</h1>
      <p className="au-lede">
        Sign in with Google, then connect the Instagram account you want answered. New here?
        The same button makes your free account.
      </p>

      {ref && (
        <p className="au-invite" role="status">
          <Icon name="gift" size={18} />
          <span>
            <b>You were invited.</b> Once your first reply goes out, you and the shop that
            invited you both get +500 replies a month.
          </span>
        </p>
      )}

      <a className="au-google" href={href}>
        <GoogleG size={20} />
        Continue with Google
      </a>

      <p className="au-note">
        <Icon name="instagram" size={16} />
        <span>
          Used “Log in with Instagram” before? Sign in with Google, then connect the same
          Instagram account. Your automations come with it.
        </span>
      </p>

      <p className="au-terms">
        By continuing, you agree to our <a href="/terms">Terms</a> and{' '}
        <a href="/privacy">Privacy policy</a>.
      </p>
    </AuthShell>
  );
}
