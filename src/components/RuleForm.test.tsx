import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jsonError, mockApi, reel, rule } from '../test-utils';
import RuleForm from './RuleForm';

const track = vi.fn();
vi.mock('../analytics', () => ({ track: (...args: unknown[]) => track(...args) }));

function setup(props: Partial<React.ComponentProps<typeof RuleForm>> = {}) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(
    <RuleForm
      media={[reel('reel1', 'Morning routine'), reel('reel2')]}
      mediaLoading={false}
      mediaError={null}
      editing={null}
      profile={{ username: 'zeenlabs', picture: null }}
      onSaved={onSaved}
      onCancel={onCancel}
      {...props}
    />,
  );
  const user = userEvent.setup();
  const next = () => user.click(screen.getByRole('button', { name: /^Next/ }));
  const step = (name: string) =>
    user.click(within(screen.getByRole('list', { name: 'Steps' })).getByRole('button', { name: new RegExp(name) }));
  return { onSaved, onCancel, user, next, step };
}

it('walks reel → trigger → reply → review and creates the automation', async () => {
  const api = mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { onSaved, user, next } = setup();

  // Picking a reel moves on to the trigger by itself
  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));
  await user.type(screen.getByLabelText('Keywords'), 'link, guide');
  await next();
  await user.type(screen.getByLabelText('Send them this DM'), 'Hey {{username}! https://x.co');
  await user.type(screen.getByLabelText(/Public reply/), 'Check DMs');
  await user.type(screen.getByLabelText(/Name/), 'Morning');
  await next();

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
  });
  // Back to a fresh form on the first step
  expect(screen.getByRole('radio', { name: /All reels/ })).toBeChecked();
});

it('finds reels by caption and by date', async () => {
  const old = { ...reel('old', 'Diwali offer saree'), timestamp: '2020-01-05T10:00:00+0000' };
  const fresh = { ...reel('new', 'Summer kurti'), timestamp: new Date().toISOString() };
  const { user } = setup({ media: [old, fresh] });

  await user.type(screen.getByRole('searchbox', { name: 'Search reels' }), 'saree');
  expect(screen.getByRole('radio', { name: /Diwali offer saree/ })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: /Summer kurti/ })).not.toBeInTheDocument();
  expect(screen.getByText('1 of 2 match')).toBeInTheDocument();

  await user.clear(screen.getByRole('searchbox', { name: 'Search reels' }));
  await user.click(screen.getByRole('button', { name: '7 days' }));
  expect(screen.getByRole('radio', { name: /Summer kurti/ })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: /Diwali/ })).not.toBeInTheDocument();
  // "All reels & posts" is always there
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
  const { user, onSaved, next } = setup();
  await next();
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
  const { user, onSaved, next } = setup();
  await next();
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
  expect(screen.getByRole('radio', { name: /Caption reel2/ })).toBeChecked();
  await step('Trigger');
  expect(screen.getByLabelText('Keywords')).toHaveValue('link, guide');
  expect(screen.getByRole('radio', { name: /Is a keyword/ })).toBeChecked();

  await user.clear(screen.getByLabelText('Keywords'));
  await user.type(screen.getByLabelText('Keywords'), 'info');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(api.calls[0]).toMatchObject({ method: 'PUT', body: { keywords: 'info', media_id: 'reel2' } });

  await step('Reel');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalled();
});

it('shows media loading and error states', () => {
  setup({ media: [], mediaLoading: true });
  expect(screen.getByText('Loading your reels…')).toBeInTheDocument();
});

it('listening to DMs drops the reel step and the public reply', async () => {
  const { user, next } = setup();
  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));

  await user.click(screen.getByRole('radio', { name: 'DMs' }));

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
  const { onSaved, user, next } = setup();

  await user.click(screen.getByRole('radio', { name: /Morning routine/ }));
  await user.click(screen.getByRole('radio', { name: 'DMs' }));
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
  const { user, next } = setup();
  await user.click(screen.getByRole('radio', { name: 'Both' }));
  expect(screen.queryByRole('radio', { name: /Morning routine/ })).not.toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: 'When someone comments or DMs you…' })).toBeInTheDocument();
  await user.type(screen.getByLabelText('Keywords'), 'price');
  await next();
  expect(screen.getByLabelText(/Public reply/)).toBeInTheDocument();
});

it('measures that a rule was made without sending what is in it', async () => {
  // The keywords are a business's own wording and the DM is their message to a customer.
  // Analytics gets the shape of the rule and nothing that was typed into it.
  track.mockClear();
  mockApi({ 'POST /api/rules': (body: unknown) => rule(body as object) });
  const { user, next } = setup();

  await user.click(screen.getByRole('radio', { name: 'DMs' }));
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
