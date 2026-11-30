// Bump the version to show the tour again after the form changes meaningfully.
const SEEN_KEY = 'stilltyping.tour.v1';

function alreadySeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    // A private window has no storage; showing the tour twice beats crashing.
    return false;
  }
}

function remember() {
  try {
    localStorage.setItem(SEEN_KEY, new Date().toISOString());
  } catch {
    // ignore
  }
}

/**
 * Walks a first-time user through building one automation. Runs once, ever — which is
 * why the library is fetched here rather than bundled: almost nobody downloads it twice.
 */
export async function runFirstRunTour() {
  if (alreadySeen()) return;
  if (!document.querySelector('#applies_to')) return; // form isn't on screen
  remember();

  const [{ driver }] = await Promise.all([import('driver.js'), import('driver.js/dist/driver.css')]);

  driver({
    showProgress: true,
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Got it',
    steps: [
      {
        element: '#applies_to',
        popover: {
          title: 'Pick where to listen',
          description:
            'Answer comments on your reels, direct messages in your inbox, or both. Each one is a separate inbox, so a rule only runs where you point it.',
        },
      },
      {
        element: '#match_type',
        popover: {
          title: 'Choose when it fires',
          description:
            'Match a message containing any of your words, match one exactly, or reply to everything. Capital letters, punctuation and emoji are ignored.',
        },
      },
      {
        element: '#keywords',
        popover: {
          title: 'Your keywords',
          description:
            'Separate them with commas — price, how much, cost. Tamil and Hindi work exactly the same as English.',
        },
      },
      {
        element: '#dm_message',
        popover: {
          title: 'The reply you send',
          description:
            'Write it as you would type it yourself. {username} becomes their @handle, and you can see the result in the preview underneath.',
        },
      },
    ],
  }).drive();
}
