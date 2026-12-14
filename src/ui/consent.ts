import { recordConsent } from '../storage/settings';
import { button, el } from './dom';
import { page, type ScreenFactory } from './screen';

export const consentScreen: ScreenFactory = (ctx) => {
  const agree = el('input', { attrs: { type: 'checkbox', id: 'consent-agree' } });
  const accept = button(
    'Accept and continue',
    () => {
      void recordConsent().then(async () => {
        await ctx.reload();
        ctx.navigate({ name: 'home' });
      });
    },
    'button-primary button-large',
  );
  accept.disabled = true;
  agree.addEventListener('change', () => {
    accept.disabled = !agree.checked;
  });

  const element = page(
    'Before you drive',
    el('p', {
      text: 'EyesOnRoad uses the camera to watch for signs of drowsiness and distraction and warns you in time. Please read how it works.',
    }),
    section('What is monitored', [
      'Your eyes (closing and blinking), mouth (yawning), head position and gaze direction.',
      'Whether a phone is held in view of the camera.',
      'Whether the camera is covered or the lighting is too poor to see you.',
    ]),
    section('Where your data goes', [
      'Video is analysed on this device only. Pictures and video are never recorded, stored or sent anywhere.',
      'Trip summaries and alert events (type, time, duration) are stored on this device.',
      'If you sign in and join a company, those summaries and events are sent to your fleet manager. While a trip runs, a few live readings (for example the fatigue score, whether your eyes are closed, and the battery level) are also shared so your employer can see them live. Only numbers and labels are sent, never pictures or video. Whether the phone had an internet connection is also recorded.',
      'You can export or delete all local data at any time in Settings.',
    ]),
    el(
      'section',
      { className: 'notice notice-warn', attrs: { 'aria-labelledby': 'safety-heading' } },
      el('h2', { text: 'Safety notice', attrs: { id: 'safety-heading' } }),
      el('p', {
        text: 'EyesOnRoad is an assistive tool. It can miss warning signs, for example in poor light, with sunglasses or when the camera is badly placed, and it can raise false alarms. It does not replace your attention or your judgement. If you feel tired, stop driving in a safe place and rest. You remain responsible for driving safely.',
      }),
    ),
    el(
      'label',
      { className: 'check-row' },
      agree,
      el('span', { text: 'I have read this and agree to camera monitoring on this device.' }),
    ),
    accept,
  );
  return { element };
};

function section(title: string, items: readonly string[]): HTMLElement {
  return el(
    'section',
    { className: 'card' },
    el('h2', { text: title }),
    el('ul', { className: 'bullets' }, ...items.map((text) => el('li', { text }))),
  );
}
