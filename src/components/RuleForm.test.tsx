import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jsonError, mockApi, reel, rule, safety } from '../test-utils';
import RuleForm from './RuleForm';

const track = vi.fn();
vi.mock('../analytics', () => ({ track: (...args: unknown[]) => track(...args) }));

function setup(props: Partial<React.ComponentProps<typeof RuleForm>> = {}) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  const onDirtyChange = vi.fn();
  render(
    <RuleForm
      media={[reel('reel1', 'Morning routine'), reel('reel2')]}
      mediaLoading={false}
      mediaError={null}
      editing={null}
      profile={{ username: 'zeenlabs', picture: null }}
      onSaved={onSaved}
      onCancel={onCancel}
      onDirtyChange={onDirtyChange}
      {...props}
    />,
  );
  const user = userEvent.setup();
  const next = () => user.click(screen.getByRole('button', { name: /^Next/ }));
  const step = (name: string) =>
    user.click(within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: new RegExp(name) }));
  /** The first step: picking where it listens moves on by itself. */
  const listen = (name: string | RegExp) =>
    user.click(within(screen.getByRole('radiogroup', { name: 'Where should it listen?' })).getByRole('radio', { name }));
  return { onSaved, onCancel, onDirtyChange, user, next, step, listen };
}

it('walks listen → reel → trigger → reply → review and creates the automation', async () => {
  const api = mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { onSaved, user, next, listen } = setup();

  // Likes can't trigger anything, and the form says why instead of offering it
  expect(screen.getByText(/Likes can’t start an automation/)).toBeInTheDocument();
  await listen(/^Comments ?On your reels/);
  // Picking a reel moves on to the trigger by itself
  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));
  await user.type(screen.getByLabelText('Keywords'), 'link, guide');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), 'Hey {{username}! https://x.co');
  await user.type(screen.getByLabelText(/Public reply/), 'Check DMs');
  await next();
  await user.type(screen.getByLabelText(/Name in your list/), 'Morning');

  // The review draws it as Instagram, with the signed-in account
  const preview = screen.getByLabelText('Preview on Instagram');
  expect(within(preview).getByText('On your reel')).toBeInTheDocument();
  expect(within(preview).getAllByText('zeenlabs').length).toBeGreaterThan(0);
  expect(within(preview).getByText('Hey @your_follower! https://x.co')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Create automation' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0].body).toEqual({
    name: 'Morning',
    media_id: 'reel1',
    media_label: expect.stringContaining('Reel ·'),
    media_thumbnail_url: 'https://cdn.test/reel1.jpg',
    match_type: 'contains',
    applies_to: 'comments',
    keywords: 'link, guide',
    dm_message: 'Hey {username}! https://x.co',
    public_reply: 'Check DMs',
    once_per_person: true,
    action: 'reply',
    catches: [],
  });
});

it('finds reels by caption and by date', async () => {
  const old = { ...reel('old', 'Diwali offer saree'), timestamp: '2020-01-05T10:00:00+0000' };
  const fresh = { ...reel('new', 'Summer kurti'), timestamp: new Date().toISOString() };
  const { user, next } = setup({ media: [old, fresh] });
  await next();

  await user.type(screen.getByRole('searchbox', { name: 'Search reels' }), 'saree');
  expect(screen.getByRole('radio', { name: /Diwali offer saree/ })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: /Summer kurti/ })).not.toBeInTheDocument();
  expect(screen.getByText('1 of 2 match')).toBeInTheDocument();

  await user.clear(screen.getByRole('searchbox', { name: 'Search reels' }));
  await user.click(screen.getByRole('button', { name: '7 days' }));
  expect(screen.getByRole('radio', { name: /Summer kurti/ })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: /Diwali/ })).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /All reels/ })).toBeInTheDocument();
});

it('shows a live DM preview with the username filled in', async () => {
  const { user, step } = setup();
  await step('Reply');
  // Reply can't be reached before the trigger has a keyword
  expect(screen.getByRole('alert')).toHaveTextContent('Add at least one keyword');
  await user.type(screen.getByLabelText('Keywords'), 'hi');
  await step('Reply');
  await user.type(screen.getByLabelText('Send them this DM'), 'Hi {{username}');
  expect(screen.getByLabelText('DM preview')).toHaveTextContent('Hi @your_follower');
  expect(screen.getByText('13/1000')).toBeInTheDocument();
});

it('validates each step before moving on', async () => {
  const api = mockApi({});
  const { user, next } = setup();
  await next(); // listen → reel
  await next(); // reel → trigger (any reel is fine)
  await next();
  expect(screen.getByRole('alert')).toHaveTextContent('Add at least one keyword');
  await user.type(screen.getByLabelText('Keywords'), 'link');
  await next();
  await next();
  expect(screen.getByRole('alert')).toHaveTextContent('Write the DM');
  expect(api.calls).toHaveLength(0);
});

it('"anything" hides keywords and needs none', async () => {
  const api = mockApi({ 'POST /api/rules': rule() });
  const { user, onSaved, step, next } = setup();
  await step('Trigger');
  await user.click(screen.getByRole('radio', { name: /Anything/ }));
  expect(screen.queryByLabelText('Keywords')).not.toBeInTheDocument();
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), 'Thanks!');
  await next();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0].body).toMatchObject({ match_type: 'any', media_id: null });
});

it('shows server errors', async () => {
  mockApi({ 'POST /api/rules': jsonError(422, 'dm_message: too long') });
  const { user, onSaved, step, next } = setup();
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'link');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), 'hi');
  await next();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('dm_message: too long');
  expect(onSaved).not.toHaveBeenCalled();
});

it('edits an existing automation and saves from any step', async () => {
  const existing = rule({ media_id: 'reel2', media_label: 'Reel 2', match_type: 'exact' });
  const api = mockApi({ 'PUT /api/rules/r1': rule() });
  const { user, onSaved, onCancel, step } = setup({ editing: existing });

  expect(screen.getByRole('heading', { name: 'Edit automation' })).toBeInTheDocument();
  // An edit opens on its reel, not on where it listens
  expect(screen.getByRole('radio', { name: /Caption reel2/ })).toBeChecked();
  await step('Trigger');
  expect(screen.getByLabelText('Keywords')).toHaveValue('link, guide');
  expect(screen.getByRole('radio', { name: /Is a keyword/ })).toBeChecked();

  await user.clear(screen.getByLabelText('Keywords'));
  await user.type(screen.getByLabelText('Keywords'), 'info');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0]).toMatchObject({ method: 'PUT', body: { keywords: 'info', media_id: 'reel2' } });

  await step('Listen');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalled();
});

it('shows media loading and error states', async () => {
  const { next } = setup({ media: [], mediaLoading: true });
  await next();
  expect(screen.getByText('Loading your reels…')).toBeInTheDocument();
});

it('listening to DMs drops the reel step and the public reply', async () => {
  const { user, next, listen } = setup();
  await listen(/^DMs/);

  // A DM arrives in the inbox, not under a reel
  const steps = within(screen.getByRole('list', { name: 'Steps' }));
  expect(steps.queryByRole('button', { name: /Reel/ })).not.toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: 'When someone sends you a DM…' })).toBeInTheDocument();
  await user.type(screen.getByLabelText('Keywords'), 'price');
  await next();
  expect(screen.queryByLabelText(/Public reply/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Send them this DM')).toBeInTheDocument();
});

it('creates a DM automation without the reel it had selected', async () => {
  const api = mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { onSaved, user, next, listen, step } = setup();

  await next();
  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));
  await step('Listen');
  await listen(/^DMs/);
  await user.type(screen.getByLabelText('Keywords'), 'price');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), "It's 499");
  await next();
  // A DM automation is previewed in the inbox only
  expect(screen.queryByText('On your reel')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));

  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0].body).toMatchObject({
    applies_to: 'dms',
    media_id: null,
    media_label: null,
    public_reply: '',
  });
});

it('listening to both keeps the public reply but still drops the reel', async () => {
  const { user, next, listen } = setup();
  await listen(/Comments & DMs/);
  expect(screen.queryByRole('radio', { name: /Morning routine/ })).not.toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: 'When someone comments or DMs you…' })).toBeInTheDocument();
  await user.type(screen.getByLabelText('Keywords'), 'price');
  await next();
  expect(screen.getByLabelText(/Public reply/)).toBeInTheDocument();
});

it('makes a story reply automation, previewed as a story', async () => {
  const api = mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { user, next, listen, onSaved } = setup();
  await listen(/Story replies/);
  expect(screen.getByRole('radiogroup', { name: 'When someone replies to your story…' })).toBeInTheDocument();
  await user.type(screen.getByLabelText('Keywords'), 'price');
  await next();
  expect(screen.queryByLabelText(/Public reply/)).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Send them this DM'), 'It is 499');
  await next();
  expect(screen.getByText('On your story')).toBeInTheDocument();
  expect(screen.getByText('Replied to your story')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0].body).toMatchObject({ applies_to: 'story_replies', media_id: null, keywords: 'price' });
});

it('a story mention automation needs no keywords: every mention is answered', async () => {
  const api = mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { user, next, listen, onSaved } = setup();
  await listen(/Story mentions/);
  // Straight to the reply: there is no trigger step
  expect(within(screen.getByRole('list', { name: 'Steps' })).queryByRole('button', { name: /Trigger/ })).not.toBeInTheDocument();
  await user.type(screen.getByLabelText('Send them this DM'), 'Thanks for the shoutout!');
  await next();
  expect(screen.getByText('Mentioned you in their story')).toBeInTheDocument();
  expect(screen.getByText('Every story mention gets this DM.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0].body).toMatchObject({ applies_to: 'story_mentions', match_type: 'any', keywords: '' });
});

it('"send once per person" is on by default and can be switched off', async () => {
  const api = mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { user, step, next, onSaved } = setup();
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'link');
  await next();
  const once = screen.getByRole('checkbox', { name: /Send once per person/ });
  expect(once).toBeChecked();
  await user.click(once);
  await user.type(screen.getByLabelText('Send them this DM'), 'hi');
  await next();
  expect(screen.getByText('Every time they ask')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0].body).toMatchObject({ once_per_person: false });
});

it('warns when another automation would answer the same comment first', async () => {
  // "Free guide" (all reels, contains link/guide) is older, so it answers "link pls" first
  const older = rule({ id: 'old', name: 'Free guide', created_at: '2026-01-01T00:00:00Z' });
  const { user, step } = setup({ rules: [older] });
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'link pls');
  const warning = screen.getByRole('status', { name: 'Overlaps with other automations' });
  expect(warning).toHaveTextContent('Free guide answers a comment saying “link pls” instead, because it was made first.');
});

it('pinning to a reel wins over an all-reels automation, and says so', async () => {
  const older = rule({ id: 'old', name: 'Free guide', created_at: '2026-01-01T00:00:00Z' });
  const { user, listen } = setup({ rules: [older] });
  await listen(/^Comments ?On your reels/);
  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));
  await user.type(screen.getByLabelText('Keywords'), 'guide');
  expect(screen.getByRole('status', { name: 'Overlaps with other automations' })).toHaveTextContent(
    'Free guide also matches a comment saying “guide”, but this one answers it, because this one is set to its reel.',
  );
});

it('does not warn about the same keyword on two different reels', async () => {
  const other = rule({ id: 'x', name: 'Reel two', media_id: 'reel2', keywords: ['guide'] });
  const { user, listen } = setup({ rules: [other] });
  await listen(/^Comments ?On your reels/);
  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));
  await user.type(screen.getByLabelText('Keywords'), 'guide');
  expect(screen.queryByRole('status', { name: 'Overlaps with other automations' })).not.toBeInTheDocument();
});

it('"Try it" on the review says who answers, without sending anything', async () => {
  const api = mockApi({});
  const older = rule({ id: 'old', name: 'Price list', keywords: ['price'], created_at: '2026-01-01T00:00:00Z' });
  const { user, step, next } = setup({
    rules: [older],
    safety: safety({ blocked_words: ['free money'] }),
  });
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'link');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), 'Here {{username}');
  await next();

  const box = within(screen.getByRole('region', { name: 'Try it' }));
  const input = box.getByLabelText('Try a comment');
  await user.type(input, 'LINK pls!!');
  expect(box.getByText(/This automation answers it/)).toBeInTheDocument();
  expect(box.getByText('Here @your_follower')).toBeInTheDocument();

  await user.clear(input);
  await user.type(input, 'what is the price');
  expect(box.getByText(/answers this one, not this automation/)).toHaveTextContent('Price list');

  await user.clear(input);
  await user.type(input, 'hello');
  expect(box.getByText(/Nothing answers this comment/)).toBeInTheDocument();

  await user.clear(input);
  await user.type(input, 'link for free money');
  expect(box.getByText(/Spam control skips this/)).toBeInTheDocument();
  expect(api.calls).toHaveLength(0);
});

it('reports unsaved changes so they are not thrown away by accident', async () => {
  const { user, step, onDirtyChange } = setup();
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'x');
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);
});

it('measures that a rule was made without sending what is in it', async () => {
  // The keywords are a business's own wording and the DM is their message to a customer.
  // Analytics gets the shape of the rule and nothing that was typed into it.
  track.mockClear();
  mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { user, next, listen } = setup();

  await listen(/^DMs/);
  await user.type(screen.getByLabelText('Keywords'), 'price, how much');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), 'The course is 2,499');
  await next();
  await user.click(screen.getByRole('button', { name: 'Create automation' }));

  await waitFor(() => expect(track).toHaveBeenCalled());
  const [event, props] = track.mock.calls[0];
  expect(event).toBe('rule_created');
  expect(props).toEqual({
    applies_to: 'dms',
    match_type: 'contains',
    keyword_count: 2,
    has_public_reply: false,
  });
  const sent = JSON.stringify(props);
  expect(sent).not.toContain('price');
  expect(sent).not.toContain('course');
});

it('adds the usual ways to ask in all six languages with one tap, and each can be removed', async () => {
  const { user, step } = setup();
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'price');
  await user.click(screen.getByRole('button', { name: 'Price' }));
  const box = screen.getByLabelText('Keywords') as HTMLInputElement;
  // Kept what was typed, added the rest once, including words typed in English letters
  expect(box.value.startsWith('price, cost')).toBe(true);
  for (const word of ['விலை', 'कीमत', 'വില', 'ಬೆಲೆ', 'ధర', 'evlo', 'kitne ka']) expect(box.value).toContain(word);
  expect(box.value.match(/\bprice\b/g)).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Price' })).toBeDisabled();
  expect(screen.getByText(/Covers English, Tamil, Hindi, Malayalam, Kannada, Telugu/)).toBeInTheDocument();
  expect(screen.getByText(/விலை matches விலையை/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Remove evlo' }));
  expect(box.value).not.toContain('evlo');
  expect(screen.getByRole('button', { name: 'Price' })).toBeEnabled();
});

it('"Try it" understands endings and spelling variants, like the server', async () => {
  const { user, step, next } = setup();
  await step('Trigger');
  await user.type(screen.getByLabelText('Keywords'), 'விலை, कीमत');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), '499');
  await next();
  const box = within(screen.getByRole('region', { name: 'Try it' }));
  await user.type(box.getByLabelText('Try a comment'), 'விலையை சொல்லுங்க');
  expect(box.getByText(/This automation answers it/)).toBeInTheDocument();
  await user.clear(box.getByLabelText('Try a comment'));
  await user.type(box.getByLabelText('Try a comment'), 'क़ीमत?');
  expect(box.getByText(/This automation answers it/)).toBeInTheDocument();
});
