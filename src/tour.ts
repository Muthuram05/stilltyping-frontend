// Bump the version to show the tour again after the form changes meaningfully.
const SEEN_KEY = 'stilltyping.tour.v1';
// (the steps were redone for the step-by-step editor, but the same key keeps people who
// already saw the old tour from seeing it again)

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
  if (!document.querySelector('.stepper')) return; // form isn't on screen
  remember();

  const [{ driver }] = await Promise.all([import('driver.js'), import('driver.js/dist/driver.css')]);

  driver({
    showProgress: true,
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Got it',
    steps: [
      {
        element: '.groups',
        popover: {
          title: 'Pick where to listen',
          description:
            'Answer comments on your reels, direct messages in your inbox, or both. Each one is a separate inbox, so a rule only runs where you point it.',
        },
      },
      {
        element: '.stepper',
        popover: {
          title: 'Four short steps',
          description:
            'Pick the reel, choose the words that trigger it, write the reply, then check it on a preview drawn like Instagram. Tap any step to jump back to it.',
        },
      },
      {
        element: '.media-picker',
        popover: {
          title: 'Find the reel',
          description:
            'Search by caption or narrow it to the last few days. Tapping a reel takes you straight to the next step.',
        },
      },
    ],
  }).drive();
}
