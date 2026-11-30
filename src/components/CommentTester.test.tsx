import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, reel, rule } from '../test-utils';
import CommentTester from './CommentTester';

it('shows the DM a matching comment would get', async () => {
  const api = mockApi({
    'POST /api/rules/test': { matched: true, rule: rule(), dm: 'Hi @your_follower!', public_reply: 'Check DMs' },
  });
  render(<CommentTester media={[reel('reel1', 'Morning')]} />);
  const user = userEvent.setup();

  expect(screen.getByRole('button', { name: 'Test' })).toBeDisabled();
  await user.selectOptions(screen.getByLabelText('What to test'), 'reel1');
  await user.type(screen.getByLabelText('Text to test'), 'link pls');
  await user.click(screen.getByRole('button', { name: 'Test' }));

  const result = await screen.findByRole('status');
  expect(result).toHaveTextContent('Matches Free guide');
  expect(result).toHaveTextContent('Hi @your_follower!');
  expect(result).toHaveTextContent('Public reply: Check DMs');
  expect(api.calls[0].body).toEqual({ text: 'link pls', media_id: 'reel1', source: 'comment' });
});

it('says when nothing matches', async () => {
  mockApi({ 'POST /api/rules/test': { matched: false, rule: null, dm: null, public_reply: null } });
  render(<CommentTester media={[]} />);
  await userEvent.type(screen.getByLabelText('Text to test'), 'nice video');
  await userEvent.click(screen.getByRole('button', { name: 'Test' }));
  expect(await screen.findByRole('status')).toHaveTextContent('No automation matches');
});

it('can try a direct message instead of a comment', async () => {
  const api = mockApi({
    'POST /api/rules/test': { matched: true, rule: rule({ name: 'Price reply' }), dm: "It's 499", public_reply: null },
  });
  const user = userEvent.setup();
  render(<CommentTester media={[reel('reel1')]} />);

  await user.selectOptions(screen.getByLabelText('What to test'), '__dm__');
  await user.type(screen.getByLabelText('Text to test'), 'how much?');
  await user.click(screen.getByRole('button', { name: 'Test' }));

  expect(await screen.findByRole('status')).toHaveTextContent("It's 499");
  expect(api.calls[0].body).toEqual({ text: 'how much?', media_id: null, source: 'dm' });
});
