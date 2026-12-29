// Keeps the brew-day timer the same on every device that is signed in to one Gyle account.
//
// The timer is one document, settings/timer: the timer's state plus `at`, the time of the last
// press. It does not go through store.js, because a timer must arrive in seconds and must not make
// the sync light flash. Only a press is sent (start, pause, step, a minute more or less, a move to
// another brew). The countdown needs no traffic: each device counts down to the same end time.
// The newest press wins.
//
// A page asks for news on a timetable (see `poll`). An app that is closed hears nothing until it opens.

import { store } from './store.js';
import { timer, SYNC_KEY } from './timer.js';

const OLD = 24 * 3600000; // a timer that nobody touched for a day is history, not news

// What this browser knows, shared by its tabs:
// { owner, seen: version last taken or sent, at: time of the last press, data: a press still to send }
const save = m => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(m)); } catch { /* storage blocked */ } };
function meta() {
  const owner = store.account.id;
  let m = null;
  try { m = JSON.parse(localStorage.getItem(SYNC_KEY)); } catch { /* start again */ }
  if (m?.owner === owner) return m;
  // First time with this account: a timer that already runs here goes to the account.
  m = { owner, seen: null, at: timer.running ? Date.now() : 0, data: timer.running ? timer.snapshot() : null };
  save(m);
  return m;
}
const available = () => store.mode === 'supabase' && store.connected && !store.demo;

let busy = false, again = false, last = 0;

async function exchange() {
  const account = store.account, owner = account.id;
  const got = await account.read('settings', 'timer').catch(e => { if (e.status === 404) return null; throw e; });
  if (!available() || account.id !== owner) return; // signed out in the meantime
  let m = meta();
  if (got && got.version !== m.seen) {
    const at = +got.payload?.at || 0;
    if (!m.data || at > m.at) {
      save({ owner, seen: got.version, at, data: null });
      if (Date.now() - at > OLD || !timer.adopt(got.payload)) return;
      if (!store.get('brews', got.payload.brewId)) store.sync(); // a brew log made on the other device
      return;
    }
  }
  if (!m.data) return;
  const sent = m.at;
  const version = await account.write('settings', 'timer', { ...m.data, at: sent });
  if (account.id !== owner) return;
  m = meta();
  if (m.at === sent) m.data = null; else again = true; // pressed again while the save was on its way
  m.seen = version;
  save(m);
}

async function run() {
  if (!available()) return;
  if (busy) { again = true; return; }
  busy = true; last = Date.now();
  try {
    await exchange();
  } catch (e) {
    again = false; // offline, say: the next poll tries again
    if (e.status === 401 && !store.connected) store.signInEnded(e.message);
  } finally { busy = false; }
  if (again) { again = false; run(); }
}

// Every 5 s on a page that shows. A hidden page asks every 30 s, and only while its timer runs, so
// that it does not sound an alert for a timer paused elsewhere.
function poll() {
  if (!available()) return;
  const hidden = document.visibilityState === 'hidden';
  if (hidden && !timer.running) return;
  const every = hidden ? 30 : 5;
  if (Date.now() - last >= every * 1000 - 200) run();
}

export function startTimerSync() {
  timer.onPress(() => {
    if (!available()) return;
    save({ ...meta(), at: Date.now(), data: timer.snapshot() });
    run();
  });
  setInterval(poll, 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(); });
  window.addEventListener('online', run);
  run();
}
