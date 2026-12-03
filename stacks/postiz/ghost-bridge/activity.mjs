// What the bridge is busy with right now (a share, a video read or made to fit, a Social preview being drawn) and what
// it finished (those, and the Social preview's saves), for the corner popover on the Social queue and Social preview
// pages (GET <DRAFT_BASE>/activity.json, staff only): the last 15 minutes, or with ?history=1 the whole history, the
// newest HISTORY_MAX finished within HISTORY_DAYS, kept in data/activity.json (keepActivity) so a restart keeps it.
// Imports nothing of the bridge's.
import fs from 'node:fs/promises';

const RECENT_MS = 15 * 60_000;
const HISTORY_MAX = 200;
const HISTORY_DAYS = 30;
const AGAIN_MS = 60_000; // the same thing finished again within this (a text saved as it's typed): one line, moved up
const running = new Map(); // id -> { id, kind, text, uuid?, since }
let history = []; // finished, newest first: { ...item, done, ok, note? }
let file = null;
let saving = null;
let n = 0;

// Start one: kind ('share', 'video', 'preview', 'save'), the text the popover shows, and { uuid } when it's one post's
// (its Social preview is linked). Answers the function that ends it: finish({ ok, text, note }) (all optional: ok
// unless ok: false; text replaces the item's, note is added after it). quiet: not kept among the finished (a preview drawn).
export function busy(kind, text, { uuid, quiet } = {}) {
  const id = `${Date.now().toString(36)}-${++n}`; // unique past a restart, as the history is kept
  running.set(id, { id, kind, text, ...(uuid && { uuid }), since: Date.now() });
  return ({ ok = true, text: after, note } = {}) => {
    const item = running.get(id);
    if (!item) return;
    running.delete(id);
    if (quiet && ok) return;
    const done = { ...item, ...(after && { text: after }), ...(note && { note: String(note).slice(0, 200) }), ok, done: Date.now() };
    const last = history[0];
    if (last && last.kind === done.kind && last.text === done.text && last.uuid === done.uuid && last.ok === done.ok
      && done.done - last.done < AGAIN_MS) history.shift();
    history.unshift(done);
    trim();
    save();
  };
}

function trim(at = Date.now()) {
  history = history.filter((i) => at - i.done <= HISTORY_DAYS * 86_400_000).slice(0, HISTORY_MAX);
}

// Keep the history in this file (start-up): what's there is read back, then written a moment after each change
export async function keepActivity(to) {
  file = to;
  try {
    const old = JSON.parse(await fs.readFile(file, 'utf8'));
    if (Array.isArray(old)) {
      const ids = new Set(history.map((i) => i.id));
      history = [...history, ...old.filter((i) => i?.id && !ids.has(i.id) && Number.isFinite(i.done) && typeof i.text === 'string')];
      trim();
    }
  } catch { /* none yet */ }
}
function save() {
  if (!file || saving) return;
  saving = setTimeout(async () => {
    saving = null;
    const part = `${file}.part`;
    try { await fs.writeFile(part, JSON.stringify(history)); await fs.rename(part, file); } catch { /* the next change tries again */ }
  }, 2000);
  saving.unref?.();
}

// activity.json: { at (the bridge's clock, ms), running (oldest first), recent (finished, newest first: the last 15
// minutes; with all, a page of the history: `limit` of those finished before `before`, and `more` when there are) }
export function activityNow(at = Date.now(), { all = false, before, limit = HISTORY_MAX } = {}) {
  trim(at);
  if (!all) return { at, running: [...running.values()], recent: history.filter((i) => at - i.done <= RECENT_MS) };
  const older = before ? history.filter((i) => i.done < before) : history;
  return { at, running: [...running.values()], recent: older.slice(0, limit), more: older.length > limit };
}
