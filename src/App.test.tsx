import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { activity, filterRule, jsonError, loggedInApi, me, mockApi, plan, rule, session } from './test-utils';

const identified: unknown[][] = [];
const tracked: unknown[][] = [];
vi.mock('./analytics', () => ({
  startAnalytics: () => {},
  forgetUser: () => {},
  identify: (...args: unknown[]) => identified.push(args),
  track: (...args: unknown[]) => tracked.push(args),
}));

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  identified.length = 0;
  tracked.length = 0;
});

describe('product analytics', () => {
  it('identifies someone who has signed in but not connected Instagram', async () => {
    mockApi({ 'GET /api/session': session(null) });
    render(<App />);
    await screen.findByRole('heading', { name: 'Connect your Instagram' });

    // The person exists from sign-in. Identifying by the Instagram hash instead would
    // leave this step anonymous and split the person in two once they connect.
    expect(identified).toEqual([['a'.repeat(32), { instagram_connected: false }]]);
    expect(tracked).toContainEqual(['session_started', { instagram_connected: false }]);
    expect(tracked.map(([name]) => name)).not.toContain('dashboard_viewed');
  });
});

async function openTab(name: string) {
  const nav = await screen.findByRole('navigation', { name: 'Sections' });
  await userEvent.click(within(nav).getByRole('link', { name }));
}

describe('signed out', () => {
  it('signs in with Google first', async () => {
    mockApi({ 'GET /api/session': jsonError(401, 'Not logged in') });
    render(<App />);
    const button = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(button).toHaveAttribute('href', '/auth/google');
    expect(screen.getByRole('heading', { name: 'Sign in to stilltyping' })).toBeInTheDocument();
  });

  it('carries an invite code through sign-in', async () => {
    window.history.replaceState(null, '', '/?ref=abcd2345');
    mockApi({ 'GET /api/session': jsonError(401, 'Not logged in') });
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toHaveAttribute(
      'href',
      '/auth/google?ref=ABCD2345',
    );
    expect(screen.getByText('You were invited.')).toBeInTheDocument();
  });

  it('shows errors passed back from a sign-in callback', async () => {
    window.history.replaceState(null, '', '/?error=Google%20sign-in%20failed');
    mockApi({ 'GET /api/session': jsonError(401, 'Not logged in') });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in failed');
    expect(window.location.search).toBe('');
  });

  it('explains when the server is unreachable', async () => {
    mockApi({ 'GET /api/session': jsonError(500, 'boom') });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server: boom');
  });

  it('does not crash when the host answers with the app page instead of the API', async () => {
    // A host misconfiguration once served index.html for /api/session with a 200, and the
    // app crashed reading session.user.email.
    mockApi({
      'GET /api/session': new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
    });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
    expect(screen.getByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
  });

  it('renders the legal pages', () => {
    window.history.replaceState(null, '', '/deletion?code=abc123');
    const { unmount } = render(<App />);
    expect(screen.getByRole('heading', { name: 'Your data has been deleted' })).toBeInTheDocument();
    expect(screen.getByText('abc123')).toBeInTheDocument();
    unmount();
    window.history.replaceState(null, '', '/privacy');
    const privacy = render(<App />);
    expect(screen.getByRole('heading', { name: 'Privacy policy' })).toBeInTheDocument();
    privacy.unmount();
    window.history.replaceState(null, '', '/terms');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Terms of service' })).toBeInTheDocument();
  });
});

describe('signed in, Instagram not connected', () => {
  it('asks to connect Instagram, to this sign-in', async () => {
    mockApi({ 'GET /api/session': session(null) });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Connect your Instagram' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect Instagram' })).toHaveAttribute('href', '/auth/instagram');
    expect(screen.getAllByText('shop@example.com').length).toBeGreaterThan(0);
  });

  it('can log out from there', async () => {
    mockApi({ 'GET /api/session': session(null), 'POST /auth/logout': undefined });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Not you? Log out' }));
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
  });
});

describe('dashboard', () => {
  it('opens on Home: status, plan meter, stats, latest replies and invite', async () => {
    loggedInApi();
    render(<App />);
    expect(await screen.findByRole('heading', { name: /@creator is answering/ })).toBeInTheDocument();
    const stats = screen.getByLabelText('Stats');
    expect(within(stats).getByText('42')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Replies used this month' })).toHaveAttribute('aria-valuenow', '120');
    expect(screen.getByText('of 1,500')).toBeInTheDocument();
    expect(await screen.findByText('@fan_01')).toBeInTheDocument();
    expect(screen.getByLabelText('Your invite link')).toHaveValue('https://app.test/?ref=ABCD2345');
  });

  it('moves between tabs, and keeps the tab in the address', async () => {
    loggedInApi();
    render(<App />);
    await openTab('Automations');
    expect(window.location.hash).toBe('#automations');
    const ruleItem = await screen.findByRole('listitem', { name: 'Free guide' });
    expect(within(ruleItem).getByText('12 DMs sent', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('1 switched on. Unlimited on the free plan.')).toBeInTheDocument();

    // Trying an automation out happens in the editor now, so there is no Test tab
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(nav).queryByRole('link', { name: 'Test' })).not.toBeInTheDocument();

    await openTab('Activity');
    expect(screen.getByRole('heading', { name: 'Recent activity' })).toBeInTheDocument();

    await openTab('Account');
    expect(screen.getByText('shop@example.com · Google')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Free plan' })).toBeInTheDocument();
  });

  it('starts someone new on the automation form', async () => {
    loggedInApi({ 'GET /api/rules': [] });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'New automation' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#automations');
    // First, where it listens; comments are picked to begin with
    const listen = screen.getByRole('radiogroup', { name: 'Where should it listen?' });
    expect(within(listen).getByRole('radio', { name: /^Comments ?On your reels/ })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Next: Reel' }));
    const reels = await screen.findByRole('radiogroup', { name: 'Which reel?' });
    expect(within(reels).getAllByRole('radio')).toHaveLength(3); // "All" + 2 reels
  });

  it('never throws away a half-written automation without asking', async () => {
    loggedInApi();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    await openTab('Automations');
    await userEvent.click(await screen.findByRole('button', { name: 'New auto-reply' }));
    await userEvent.click(screen.getByRole('button', { name: /Trigger/ }));
    await userEvent.type(screen.getByLabelText('Keywords'), 'price');

    // Looking at the spam filters and back keeps the draft as it is
    await userEvent.click(screen.getByRole('tab', { name: /Spam filters/ }));
    expect(screen.getByLabelText('Keywords')).toHaveValue('price');
    await userEvent.click(screen.getByRole('tab', { name: /Auto-replies/ }));
    expect(screen.getByLabelText('Keywords')).toHaveValue('price');
    expect(confirm).not.toHaveBeenCalled();

    // A look at another tab keeps it too
    await openTab('Activity');
    await openTab('Automations');
    expect(screen.getByLabelText('Keywords')).toHaveValue('price');

    // "New" asks first; saying no keeps the draft
    await userEvent.click(screen.getByRole('button', { name: 'New auto-reply' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Keywords')).toHaveValue('price');
    // Saying yes starts again
    await userEvent.click(screen.getByRole('button', { name: 'New auto-reply' }));
    expect(screen.getByRole('radiogroup', { name: 'Where should it listen?' })).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('shows reply limits on the Automations screen too', async () => {
    const api = loggedInApi({
      'PUT /api/account/safety': (body: unknown) => me({ safety: body as never }),
    });
    render(<App />);
    await openTab('Automations');
    const panel = await screen.findByText('Reply limits', { selector: 'b' });
    expect(screen.getByText('max 3 replies an hour per person')).toBeInTheDocument();
    await userEvent.click(panel);
    const form = within(screen.getAllByRole('form', { name: 'Reply limits settings' })[0]);
    await userEvent.type(form.getByLabelText('Never answer messages with'), 'scam');
    await userEvent.click(form.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/1 blocked word/)).toBeInTheDocument();
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ blocked_words: ['scam'] });
  });

  it('keeps reply limits in one place: beside the auto-replies, not on Account', async () => {
    const api = loggedInApi({
      'PUT /api/account/safety': (body: unknown) => me({ safety: body as never }),
    });
    render(<App />);
    await openTab('Account');
    expect(await screen.findByRole('heading', { name: 'Sign-in' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Reply limits' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Reply limits settings' })).not.toBeInTheDocument();
    await openTab('Automations');
    await userEvent.click(await screen.findByText('Reply limits', { selector: 'b' }));
    const card = within(screen.getByRole('form', { name: 'Reply limits settings' }));
    await userEvent.selectOptions(card.getByLabelText('After answering someone, wait'), '60');
    await userEvent.type(card.getByLabelText('Never answer messages with'), 'free money');
    await userEvent.type(card.getByLabelText('Never answer these accounts'), '@bot_1');
    await userEvent.click(card.getByRole('button', { name: 'Save' }));
    expect(await card.findByRole('button', { name: 'Saved' })).toBeInTheDocument();
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      reply_cooldown_minutes: 60,
      blocked_words: ['free money'],
      blocked_users: ['@bot_1'],
    });
  });

  it('shows replies spam control held back, with the reason', async () => {
    loggedInApi({
      'GET /api/activity': [
        activity({ status: 'skipped', error: 'Already sent this automation to them once' }),
        activity({ id: 2, source: 'mention', comment_text: 'Mentioned you in their story', username: 'fan2' }),
      ],
    });
    render(<App />);
    await openTab('Activity');
    expect(await screen.findByText('Skipped', { selector: '.pill' })).toBeInTheDocument();
    expect(screen.getByText('Already sent this automation to them once')).toBeInTheDocument();
    expect(screen.getByText(/mentioned you/)).toBeInTheDocument();
  });

  it('splits automations into auto-replies, grouped by where they listen, and spam filters', async () => {
    loggedInApi({
      'GET /api/rules': [
        rule(),
        rule({ id: 'r2', name: 'Inbox hello', applies_to: 'dms' }),
        rule({ id: 'r3', name: 'Story thanks', applies_to: 'story_mentions', match_type: 'any', keywords: [] }),
        filterRule(),
      ],
    });
    render(<App />);
    await openTab('Automations');
    const tabs = await screen.findByRole('tablist', { name: 'Kind of automation' });
    expect(within(tabs).getByRole('tab', { name: /Auto-replies/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(tabs).getByRole('tab', { name: /Auto-replies/ })).toHaveTextContent('3');
    expect(within(tabs).getByRole('tab', { name: /Spam filters/ })).toHaveTextContent('1');
    expect(screen.getByRole('region', { name: 'On comments' })).toHaveTextContent('Free guide');
    expect(screen.getByRole('region', { name: 'In DMs' })).toHaveTextContent('Inbox hello');
    expect(screen.getByRole('region', { name: 'On stories' })).toHaveTextContent('Story thanks');
    expect(screen.queryByText('Hide: scam, links')).not.toBeInTheDocument();

    await userEvent.click(within(tabs).getByRole('tab', { name: /Spam filters/ }));
    expect(screen.getByRole('listitem', { name: 'Hide: scam, links' })).toBeInTheDocument();
    expect(screen.queryByText('Free guide', { selector: '.rule-title' })).not.toBeInTheDocument();
    expect(screen.queryByText('Reply limits', { selector: 'b' })).not.toBeInTheDocument();
  });

  it('makes a spam filter for one reel: catch, delete, try it, save', async () => {
    const api = loggedInApi({
      'POST /api/rules': (body: unknown) => filterRule({ id: 'f9', ...(body as object), keywords: ['scam'] }),
    });
    render(<App />);
    await openTab('Automations');
    await userEvent.click(await screen.findByRole('tab', { name: /Spam filters/ }));
    await userEvent.click(screen.getByRole('button', { name: 'New spam filter' }));
    const editor = within(await screen.findByRole('form', { name: 'New spam filter' }));
    await userEvent.click(await editor.findByRole('radio', { name: /Caption reel2/ }));
    await userEvent.type(editor.getByLabelText('Remove comments with these words'), 'scam');
    await userEvent.click(editor.getByRole('checkbox', { name: /Tagging 3 or more accounts/ }));
    await userEvent.click(editor.getByRole('button', { name: /Next: Action/ }));
    await userEvent.click(editor.getByRole('radio', { name: /Delete it/ }));
    await userEvent.click(editor.getByRole('button', { name: /Next: Review/ }));
    expect(editor.getByLabelText(/Name in your list/)).toHaveAttribute('placeholder', 'Delete: scam, links, tag spam');
    const tryIt = within(editor.getByRole('region', { name: 'Try it' }));
    await userEvent.type(tryIt.getByLabelText('Try a comment'), 'check bit.ly/x');
    expect(tryIt.getByText(/This filter deletes it: it has a link/)).toBeInTheDocument();
    await userEvent.clear(tryIt.getByLabelText('Try a comment'));
    await userEvent.type(tryIt.getByLabelText('Try a comment'), 'link please');
    expect(tryIt.getByText(/Your auto-reply/)).toHaveTextContent('Free guide');
    await userEvent.click(editor.getByRole('button', { name: 'Create filter' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === '/api/rules')).toBe(true));
    expect(api.calls.find((c) => c.method === 'POST' && c.path === '/api/rules')?.body).toMatchObject({
      action: 'delete',
      applies_to: 'comments',
      media_id: 'reel2',
      keywords: 'scam',
      catches: ['links', 'mentions'],
      dm_message: '',
    });
  });

  it('switches a filter between hide and delete right from the list', async () => {
    const api = loggedInApi({
      'GET /api/rules': [filterRule()],
      'PUT /api/rules/f1': (body: unknown) => filterRule(body as object),
    });
    render(<App />);
    await openTab('Automations');
    await userEvent.click(await screen.findByRole('tab', { name: /Spam filters/ }));
    const card = within(screen.getByRole('listitem', { name: 'Hide: scam, links' }));
    await userEvent.click(card.getByRole('radio', { name: 'Delete' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(api.calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ action: 'delete', catches: ['links'] });
  });

  it('warns an auto-reply when a spam filter takes its comments', async () => {
    loggedInApi({ 'GET /api/rules': [rule(), filterRule({ keywords: ['link'] })] });
    render(<App />);
    await openTab('Automations');
    await userEvent.click(await screen.findByRole('button', { name: 'Open Free guide' }));
    await userEvent.click(await screen.findByRole('button', { name: /Next: Trigger/ }));
    expect(await screen.findByText(/A spam filter removes some of these comments first/)).toBeInTheDocument();
  });

  it('shows hidden comments in Activity and can show them again', async () => {
    const hidden = activity({ status: 'hidden', error: 'Has a link', comment_text: 'bit.ly/x', rule_id: null, rule_name: null });
    const api = loggedInApi({
      'GET /api/activity': [hidden, activity({ id: 2, status: 'deleted', error: 'Contains “scam”' })],
      'POST /api/activity/1/unhide': { ...hidden, status: 'unhidden' },
    });
    render(<App />);
    await openTab('Activity');
    expect(await screen.findByText('Hidden', { selector: '.pill' })).toBeInTheDocument();
    expect(screen.getByText('Deleted', { selector: '.pill' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Unhide' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Unhide' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === '/api/activity/1/unhide')).toBe(true));
  });

  it('opens the form from Home', async () => {
    loggedInApi();
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'New automation' }));
    expect(await screen.findByRole('heading', { name: 'New automation' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /All automations/ }));
    expect(await screen.findByRole('listitem', { name: 'Free guide' })).toBeInTheDocument();
  });

  it('logs out from the profile menu in the header', async () => {
    const api = loggedInApi({ 'POST /auth/logout': undefined });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Account: @creator' }));
    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1);
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Log out' }));
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true);
  });

  it('logs out from Account', async () => {
    const api = loggedInApi({ 'POST /auth/logout': undefined });
    render(<App />);
    await openTab('Account');
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true);
  });

  it('disconnects Instagram but stays signed in', async () => {
    loggedInApi({ 'DELETE /api/instagram': undefined });
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    render(<App />);
    await openTab('Account');
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByRole('heading', { name: 'Connect your Instagram' })).toBeInTheDocument();
  });

  it('warns when events are not enabled and lets the user retry', async () => {
    loggedInApi({
      'GET /api/me': me({ webhook_subscribed: false, webhook_error: 'Missing permission' }),
      'POST /api/account/resubscribe': me(),
    });
    render(<App />);
    expect(await screen.findByText(/events aren't enabled/)).toBeInTheDocument();
    expect(screen.getByText('(Missing permission)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enable now' }));
    await waitFor(() => expect(screen.queryByText(/events aren't enabled/)).not.toBeInTheDocument());
  });

  it('asks to connect again when Instagram has rejected the token', async () => {
    loggedInApi({ 'GET /api/me': me({ token_invalid: true, webhook_subscribed: false }) });
    render(<App />);
    expect(await screen.findByText(/stopped accepting this connection/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Reconnect' })[0]).toHaveAttribute('href', '/auth/instagram');
    expect(screen.queryByRole('button', { name: 'Enable now' })).not.toBeInTheDocument();
  });

  it('warns when the Instagram token is about to expire', async () => {
    loggedInApi({ 'GET /api/me': me({ token_expires_at: new Date(Date.now() + 3 * 86_400_000 + 3600_000).toISOString() }) });
    render(<App />);
    expect(await screen.findByText(/expires in 3 day/)).toBeInTheDocument();
  });

  it('shows a media loading error in the form without breaking it', async () => {
    loggedInApi({ 'GET /api/media': jsonError(502, 'Could not load your reels: Token expired') });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'New automation' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Next: Reel' }));
    expect(await screen.findByText('Could not load your reels: Token expired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next: Trigger' })).toBeEnabled();
  });

  it('shows the automation limit when switching one on', async () => {
    loggedInApi({
      'GET /api/rules': [rule({ enabled: false })],
      'PATCH /api/rules/r1': jsonError(409, "You've switched on a lot of automations. To run more, email support@stilltyping.in and we'll raise it for you."),
    });
    render(<App />);
    await openTab('Automations');
    await userEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    expect(await screen.findByText(/email support@stilltyping\.in/)).toBeInTheDocument();
  });

  it('deletes the account after confirmation', async () => {
    const api = loggedInApi({ 'DELETE /api/account': undefined });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    await openTab('Account');
    const button = screen.getByRole('button', { name: /Delete my account & data/ });
    await userEvent.click(button);
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(button);
    expect(await screen.findByRole('link', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('refreshes activity and stats', async () => {
    const api = loggedInApi();
    render(<App />);
    await openTab('Activity');
    await screen.findByText('@fan_01');
    api.routes['GET /api/activity'] = [activity({ id: 2, username: 'new_fan', status: 'failed', error: 'Outside window' })];
    api.routes['GET /api/me'] = me({ stats: { total_sent: 43, sent_7d: 8, failed_7d: 2 } });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('@new_fan')).toBeInTheDocument();
    expect(screen.getByText('Outside window')).toBeInTheDocument();
  });
});

describe('the free plan', () => {
  it('gives notice at 80%', async () => {
    loggedInApi({ 'GET /api/me': me({ plan: plan({ replies_used: 1250, state: 'notice' }) }) });
    render(<App />);
    expect(await screen.findByText(/used 1,250 of 1,500 replies this month/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Need more replies?' })).not.toBeInTheDocument();
  });

  it('keeps replying past the limit, and asks once whether they need more', async () => {
    const api = loggedInApi({
      'GET /api/me': me({ plan: plan({ replies_used: 1620, state: 'grace' }) }),
      'POST /api/plan/interest': undefined,
    });
    render(<App />);
    expect(await screen.findByText(/Replies keep going until 2,000/)).toBeInTheDocument();
    const form = screen.getByRole('form', { name: 'Need more replies?' });
    expect(within(form).getByRole('button', { name: 'Send' })).toBeDisabled();
    await userEvent.click(within(form).getByRole('radio', { name: '5,000' }));
    await userEvent.type(within(form).getByLabelText(/Anything else/), 'Festive sale');
    await userEvent.click(within(form).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/We’ve noted it/)).toBeInTheDocument();
    const call = api.calls.find((c) => c.path === '/api/plan/interest');
    expect(call?.body).toEqual({ replies_wanted: '5000', note: 'Festive sale' });
  });

  it('does not ask again once answered', async () => {
    loggedInApi({ 'GET /api/me': me({ plan: plan({ replies_used: 2000, state: 'stopped', asked_for_more: true }) }) });
    render(<App />);
    expect(await screen.findByText(/replies are used up/)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Need more replies?' })).not.toBeInTheDocument();
  });

  it('shows invite bonus in the meter', async () => {
    loggedInApi({
      'GET /api/me': me({
        plan: plan({
          replies_limit: 2000,
          replies_hard_limit: 2500,
          referral: { code: 'X', link: 'https://app.test/?ref=X', bonus: 500, bonus_max: 2000, per_invite: 500, invited: 1 },
        }),
      }),
    });
    render(<App />);
    expect(await screen.findByText(/Includes \+500 from invites/)).toBeInTheDocument();
    expect(screen.getByText('1 shop counting')).toBeInTheDocument();
  });
});
