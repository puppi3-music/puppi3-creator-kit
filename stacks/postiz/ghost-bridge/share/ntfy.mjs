// share/ntfy.mjs: phone notifications through ntfy: the "post it in the app" ones for Instagram/TikTok, the #bigdrop
// link-Story reminder (either one at a time set for the Story), and an older post taking off (stats/history.mjs finds
// those).

import fs from 'node:fs/promises';
import path from 'node:path';
import { STATE_FILE, env, NTFY_URL, NTFY_TOPIC, NTFY_TOKEN, NTFY_USER, NTFY_PASS, DRY_RUN, DRY_RUN_NTFY, NTFY_TITLE_PREFIX,
  DRAFT_TAG, POSTIZ_PUBLIC_URL, SITE_TIMEZONE, FEATURED_ICON, previewStore, log, isDry, GRAFANA_URL, ID_PREFIX } from '../config.mjs';
import { photoPage } from '../pages/preview-routes.mjs';
import { stickerLink } from './content.mjs';
import { setTakeOffNotice, takeOffWords, postRef } from '../stats/history.mjs';

// ---------- ntfy ----------
// ntfy keeps a message's first 4096 bytes (it cuts the rest, or without an attachment makes the whole text a
// file), so a longer one is cut here, where it can say so: more is added after the cut
const NTFY_MESSAGE_MAX = 4000;
// A pause after a Story notification, so it reaches the phone before the ones after it
// (sent in order, but not always delivered in order). Seconds, 0 = none.
export const STORY_GAP_MS = Math.max(0, Number(env.NTFY_STORY_GAP ?? 2) || 0) * 1000;
// Does a notification go out now (not a draft Social preview, nor a dry run unless DRY_RUN_NTFY)? Only then is
// there a phone to wait for: a preview redrawn for each pick didn't sleep STORY_GAP_MS for nothing
export const ntfySends = () => !!NTFY_URL && (!isDry() || (DRY_RUN && DRY_RUN_NTFY && !previewStore.getStore()?.draft));
export function fitMessage(text, more = '') {
  if (Buffer.byteLength(text) <= NTFY_MESSAGE_MAX) return text;
  const room = NTFY_MESSAGE_MAX - Buffer.byteLength(`…${more}`);
  let out = '';
  let size = 0;
  for (const ch of text) {
    size += Buffer.byteLength(ch);
    if (size > room) break;
    out += ch;
  }
  return `${out.trimEnd()}…${more}`;
}

export async function notify(msg) {
  if (msg.message) msg = { ...msg, message: fitMessage(msg.message) };
  previewStore.getStore()?.notes.push(msg);
  if (!NTFY_URL) return false;
  const sendAnyway = DRY_RUN && DRY_RUN_NTFY && !previewStore.getStore()?.draft;
  if (isDry()) {
    log(`  [dry run] ntfy: ${JSON.stringify(msg)}`);
    if (!sendAnyway) return false;
  }
  if (NTFY_TITLE_PREFIX && msg.title) msg = { ...msg, title: NTFY_TITLE_PREFIX + msg.title };
  const headers = { 'Content-Type': 'application/json' };
  if (NTFY_TOKEN) headers.Authorization = `Bearer ${NTFY_TOKEN}`;
  else if (NTFY_USER) headers.Authorization = 'Basic ' + Buffer.from(`${NTFY_USER}:${NTFY_PASS}`).toString('base64');
  try {
    const res = await fetch(NTFY_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ topic: NTFY_TOPIC, ...msg }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    log('  sent ntfy notification');
    return true;
  } catch (e) {
    log(`  WARNING: ntfy notification failed: ${e.cause?.code || e.message}`);
    return false;
  }
}

// ---------- at a time you set ----------
// A Story's reminder for the time set on the Social preview: kept in later.json ([{ at, msg }]) and sent when it's
// due, by the bridge itself. (ntfy can hold a message too, but only in its cache, which may not outlive a restart of
// the server, and for at most 3 days.) Checked every 30 s; a restart sends what came due meanwhile.
const LATER_FILE = path.join(path.dirname(STATE_FILE), 'later.json');
const LATER_CHECK_MS = 30_000;
const LATER_GIVE_UP_MS = 24 * 3_600_000; // one ntfy still refuses a day after it was due is dropped
export const whenText = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', timeZone: SITE_TIMEZONE });
async function readLater() {
  try { return JSON.parse(await fs.readFile(LATER_FILE, 'utf8')); } catch { return []; }
}
// one write at a time, via a temp file
let laterQueue = Promise.resolve();
function editLater(change) {
  const run = laterQueue.then(async () => {
    const list = await readLater();
    const out = (await change(list)) || list;
    await fs.mkdir(path.dirname(LATER_FILE), { recursive: true });
    await fs.writeFile(`${LATER_FILE}.tmp`, JSON.stringify(out, null, 2));
    await fs.rename(`${LATER_FILE}.tmp`, LATER_FILE);
  });
  laterQueue = run.catch(() => {});
  return run;
}
const atLine = (at) => `⏰ The time you set for it: ${whenText(at)}\n\n`;
// msg at `at` (ms): now when that's under a minute away (or unset), else kept for then. A draft preview only shows it.
// key: the Ghost post's id, so a time changed after the share moves it (moveLater)
export async function notifyAt(msg, at, key = null) {
  if (!at || at <= Date.now() + 60_000) return notify(msg);
  msg = { ...msg, message: `${atLine(at)}${msg.message || ''}` };
  const store = previewStore.getStore();
  store?.notes.push({ ...msg, at });
  const sendAnyway = DRY_RUN && DRY_RUN_NTFY && !store?.draft;
  if (!NTFY_URL || store?.draft) return false;
  if (isDry() && !sendAnyway) { log(`  [dry run] ntfy at ${whenText(at)}: ${msg.title}`); return false; }
  await editLater((list) => { list.push({ at, msg, ...(key && { key }) }); });
  log(`  ntfy notification kept for ${whenText(at)}: ${msg.title}`);
  return true;
}
// The kept notifications `match` picks, moved to `at` (ms; null or under a minute away = sent now, kept to try
// again if ntfy refuses). Answers how many it found
export async function moveLater(match, at) {
  let found = 0;
  await editLater(async (list) => {
    const keep = [];
    for (const item of list) {
      if (!match(item)) { keep.push(item); continue; }
      found++;
      const message = String(item.msg.message || '').replace(/^⏰ [^\n]*\n\n/, '');
      if (at && at > Date.now() + 60_000) {
        keep.push({ ...item, at, msg: { ...item.msg, message: `${atLine(at)}${message}` } });
        log(`ntfy: the notification kept for ${whenText(item.at)} moved to ${whenText(at)}: ${item.msg.title}`);
      } else if (!(await notify({ ...item.msg, message }))) keep.push({ ...item, at: Date.now(), msg: { ...item.msg, message } });
    }
    return keep;
  });
  return found;
}
// Sends what's due (now: for the tests), keeps the rest
export async function sendDueLater(now = Date.now()) {
  await editLater(async (list) => {
    const keep = [];
    for (const item of list) {
      if (item.at > now) { keep.push(item); continue; }
      log(`ntfy: the notification kept for ${whenText(item.at)}: ${item.msg.title}`);
      if (await notify(item.msg)) continue;
      if (now - item.at > LATER_GIVE_UP_MS) log(`  WARNING: dropped, still not sent a day after it was due`);
      else keep.push(item);
    }
    return keep;
  });
}
export function startLaterNotices() {
  const run = () => sendDueLater().catch((e) => log(`ntfy: kept notifications: ${e.message}`));
  setTimeout(run, 5_000);
  setInterval(run, LATER_CHECK_MS).unref();
}

// The #bigdrop Story you add by hand (the API can't do stickers): its own notification, so the feed post's
// notification keeps its buttons and attachment. Attached: the Story's photo (the first, uncropped) or video.
// stickerOn false: the sticker was turned off on the Social preview, so it's a plain Story. stickerUrl: the sticker's
// link (left out = the featured link, else the post; null = none: a sticker of text only, stickerText).
export async function notifyBigDrop({ title, url, listen, campaign, stickerUrl, stickerText, stickerOn = true, caption = '', attachment, isClip, kind, at = null, key = null }) {
  const link = stickerUrl === undefined ? stickerLink(listen, url, campaign) : stickerUrl;
  const text = stickerOn && stickerText;
  const linked = stickerOn && !!link;
  const lines = [
    `Add a Story${linked ? ' with a link sticker' : ''} for "${title}":`,
    !attachment ? '1. Pick an image or video for it yourself.'
      : isClip ? '1. Save the attached video (your artwork + the audio from the post): tap ⋯ → Save file.'
      : kind === 'video' ? '1. Save the attached video: tap ⋯ → Save file.'
      : '1. Save the attached photo: tap ⋯ → Save file. It isn\'t cropped, so it fills the Story.',
    linked ? `2. In Instagram: + → Story, pick it, and add a Link sticker with the link (tap "Copy sticker link")${text
      ? ', then tap "Customize sticker text" and paste its text (tap "Copy sticker text")' : ''}.`
      : text ? '2. In Instagram: + → Story, pick it, and add its text with Aa (tap "Copy sticker text").'
      : '2. In Instagram: + → Story, and pick it.',
    caption ? '3. Paste its caption in Add a caption (tap "Copy caption"), and post the Story.' : '3. Post the Story.',
  ];
  if (linked) lines.push('', `Sticker link:\n${link}`);
  if (text) lines.push('', `Sticker text:\n${text}`);
  if (listen || !linked) lines.push('', `Post:\n${url}`);
  if (caption) lines.push('', 'Caption:', caption);
  const open = listen ? { action: 'view', label: `Open ${listen.name}`, url: listen.url } : { action: 'view', label: 'Open post', url };
  const instagram = { action: 'view', label: 'Open Instagram', url: 'https://www.instagram.com/', clear: false };
  const copyText = { action: 'copy', label: 'Copy sticker text', value: text, clear: false };
  const copyCaption = caption && { action: 'copy', label: 'Copy caption', value: caption, clear: false };
  const linkCopy = linked && { action: 'copy', label: 'Copy sticker link', value: link, clear: false };
  return notifyAt({
    title: `${FEATURED_ICON} Big drop: add the ${linked ? 'link ' : ''}Story for "${title}"`,
    // the caption comes last, so a long one is what gets cut
    message: fitMessage(lines.join('\n'), caption ? '\n(Cut short here: "Copy caption" has all of it.)' : ''),
    tags: ['loudspeaker'],
    priority: 4,
    // no click target: tapping opens the message in ntfy, where the attachment and buttons are
    // (ntfy allows max 3 buttons; set sticker text takes the third button's place, a caption the next one free)
    actions: caption ? [linkCopy, text && copyText, copyCaption, instagram, open].filter(Boolean).slice(0, 3)
      : linked ? [linkCopy, instagram, text ? copyText : open]
      : text ? [copyText, instagram, open] : [instagram, open],
    ...(attachment ? { attach: attachment, ...(isClip || kind === 'video' ? { filename: isClip ? 'story-clip.mp4' : 'story.mp4' } : {}) } : {}),
  }, at, key);
}

// "Finish it yourself" notification - one per platform (Instagram / TikTok)
// A Reel/TikTok cover picked on the Social preview (content's coverOf; only: the network it's for, when each has its own): neither API takes a cover image through Postiz, so
// it comes as its own notification, attached, for you to set in the app. on: [{ platform, auto }] where it's going:
// a posted Reel's cover can be changed after (Edit -> Edit cover); TikTok's only while you finish it in the app (in
// your inbox with TIKTOK_METHOD=UPLOAD, or posting it yourself)
export async function notifyCover({ title, cover, on, only = '' }) {
  const steps = on.map(({ platform, auto }) => (platform === 'Instagram'
    ? (auto ? '- Instagram: once the Reel is up, open it, tap ⋯ → Edit → Edit cover → Add from camera roll, and pick it.'
      : '- Instagram: when you post the Reel, tap Edit cover → Add from camera roll, and pick it.')
    : (auto ? '- TikTok: it waits in your TikTok inbox: open it, tap Select cover → Upload, and pick it before you post.'
      : '- TikTok: when you post the video, tap Select cover → Upload, and pick it.')));
  if (!steps.length) return false;
  const ext = (/\.(jpe?g|png|webp|gif)(\?|$)/i.exec(cover)?.[1] || 'jpg').toLowerCase();
  return notify({
    title: `🖼️ ${only ? `${only} cover` : 'Cover'} for "${title}"`,
    message: ['1. Save the attached picture: tap ⋯ → Save file.', '2. Set it as the cover:', ...steps].join('\n'),
    tags: ['frame_with_picture'],
    priority: 3,
    attach: cover,
    filename: `cover.${ext}`,
  });
}

// The on-screen hook set on the Social preview (custom.hook): never burned into the video, so it comes to copy and add
// as text in the app. on: [{ platform, auto, hook }], each network's own; one notification for each
export async function notifyHook({ title, on }) {
  let sent = false;
  for (const { platform, auto, hook } of on) {
    const step = (platform === 'Instagram'
    ? (auto ? '- Instagram: the Reel posts as it is; text can\'t be added after, so post it yourself next time if you want it on screen.'
      : '- Instagram: when you post the Reel, tap Aa (Text), paste it, and set when it shows.')
    : (auto ? '- TikTok: it waits in your TikTok inbox: open it, tap Text, paste it, then post.'
      : '- TikTok: when you post the video, tap Text, paste it, and set when it shows.'));
    sent = (await notify({
      title: `💬 ${platform} on-screen hook for "${title}"`,
      message: [hook, '', step].join('\n'),
      tags: ['speech_balloon'],
      priority: 3,
      actions: [{ action: 'copy', label: 'Copy hook', value: hook, clear: false }],
    })) || sent;
  }
  return sent;
}

// The extra notifications set on the Social preview (custom.extras: [{label, text}]): anything else the editor wants
// whoever posts to have (a YouTube first comment, a reply to pin...), each its own with a Copy button
export async function notifyExtras({ title, extras }) {
  let sent = false;
  for (const { label, text } of extras) {
    if (!text) continue;
    sent = (await notify({
      title: `📋 ${label || 'Note'} for "${title}"`,
      message: text,
      tags: ['clipboard'],
      priority: 3,
      actions: [{ action: 'copy', label: 'Copy', value: text, clear: false }],
    })) || sent;
  }
  return sent;
}

export async function notifyManual({ platform, title, url, listen, campaign, stickerUrl, stickerText, bigDrop, stickerOn = bigDrop, story, caption, attachment, kind, audiogram, drafted, count = 1, photos = [], at = null, key = null }) {
  const isIG = platform === 'Instagram';
  const what = isIG
    ? (story ? 'Story' : kind === 'video' ? 'Reel' : count > 1 ? `carousel (${count} photos)` : 'feed post')
    : (kind === 'video' ? 'video' : 'photo post');
  const media = audiogram ? 'video (made from your artwork + the audio in the post)' : kind === 'video' ? 'video' : 'image';
  // several photos: one page with all of them (falls back to a notification per photo if it can't be saved)
  let page = null;
  if (photos.length > 1) {
    try { page = await photoPage({ platform, title, site: new URL(url).origin, photos }); } catch (e) {
      log(`  WARNING: couldn't save the ${platform} photo page (${e.message}), so each photo comes as its own notification`);
    }
  }
  // an Instagram Story by hand (#story) with a sticker (#bigdrop's, unless turned off on the Social preview, or one
  // turned on there): a link (stickerUrl; left out = the featured link, else the post) and/or text (null link = text
  // only); a #bigdrop that isn't #story has its own Story notification
  const linkStory = isIG && stickerOn && story;
  const sticker = stickerUrl === undefined ? stickerLink(listen, url, campaign) : stickerUrl;
  const lines = [
    `Post it as a ${what} in the ${platform} app:`,
    !attachment ? '1. No image or video found - pick one yourself.'
      : page ? `1. Tap "All ${photos.length} photos", then "Share all" and pick ${platform}${isIG ? ' (Feed)' : ''}: they go in order${isIG ? ', cropped for Instagram' : ''}. Or save them there. (The first is attached here too.)`
      : count > 1 && photos.length > 1 ? `1. Save the ${count} photos: the first is attached here, and photos 2-${count} follow as their own notifications (tap ⋯ → Save file on each).`
      : count > 1 ? `1. Get the ${count} photos: the first is attached here (tap ⋯ → Save file); the rest are in the post${drafted ? ' and the Postiz draft' : ''}.`
      : `1. Save the attached ${media}: tap ⋯ → Save file and it lands in your Download album.`,
    kind === 'video'
      ? `2. Add your @tags${isIG && story ? ' (mention stickers work here)' : ''} - it already has sound.`
      : `2. Add your @tags and music${isIG && story ? ' (stickers work here)' : ''}.`,
    story && isIG ? (caption ? '3. Paste its caption in Add a caption (tap "Copy caption"), and post the Story.' : '3. Post the Story.')
      : '3. Paste the caption (tap "Copy caption") and post.',
  ];
  if (drafted) lines.push('', `${isIG ? 'An' : 'A'} ${platform} draft is in Postiz too${DRAFT_TAG ? ` (tagged "${DRAFT_TAG}")` : ''} - keep it as your record, or post it from Postiz if it needs nothing.`);
  const lead = bigDrop ? `${FEATURED_ICON} Big drop: add` : '🔗 Add';
  if (linkStory && sticker) lines.push('', `${lead} a link sticker to it → ${sticker}`
    + (stickerText ? `\nSticker text ("Customize sticker text"): ${stickerText}` : ''));
  else if (linkStory && stickerText) lines.push('', `${lead} its text with Aa: ${stickerText}`);
  if (caption) lines.push('', 'Caption:', caption);

  const actions = [];
  if (caption) actions.push({ action: 'copy', label: 'Copy caption', value: caption, clear: false });
  // with the photo page, its button takes the place of "Open Postiz"
  if (page) actions.push({ action: 'view', label: `All ${photos.length} photos`, url: page, clear: false });
  actions.push(isIG
    ? { action: 'view', label: 'Open Instagram', url: 'https://www.instagram.com/', clear: false }
    : { action: 'view', label: 'Open TikTok', url: 'https://www.tiktok.com/', clear: false });
  if (linkStory) {
    if (sticker) actions.push({ action: 'copy', label: 'Copy sticker link', value: sticker, clear: false });
    if (stickerText) actions.push({ action: 'copy', label: 'Copy sticker text', value: stickerText, clear: false });
  } else if (POSTIZ_PUBLIC_URL && !page) actions.push({ action: 'view', label: 'Open Postiz', url: `${POSTIZ_PUBLIC_URL}/launches`, clear: false });

  // an Instagram Story (#story) with a time of its own comes then
  const sent = await notifyAt({
    title: `${isIG ? '📸' : '🎵'} ${platform}: post "${title}"${linkStory && sticker ? ' + link sticker' : ''}`,
    // the caption comes last, so a long one is what gets cut
    message: fitMessage(lines.join('\n'), caption ? '\n(Cut short here: "Copy caption" has all of it.)' : ''),
    tags: [isIG ? 'camera' : 'musical_note'],
    priority: 4,
    // no click target: tapping opens the message in ntfy, where the attachment and buttons are
    actions: actions.slice(0, 3),
    ...(attachment ? { attach: attachment, ...(kind === 'video' ? { filename: `${platform.toLowerCase()}.mp4` } : {}) } : {}),
  }, isIG && story ? at : null, key);
  // Without the page: an ntfy message carries one attachment, so each further photo comes as its own quiet one, in order
  for (let i = 1; !page && i < photos.length; i++) {
    await notify({
      title: `${isIG ? '📸' : '🎵'} ${platform}: photo ${i + 1} of ${photos.length}, "${title}"`,
      message: 'Tap ⋯ → Save file.',
      tags: [isIG ? 'camera' : 'musical_note'],
      priority: 2,
      attach: photos[i],
    });
  }
  return sent;
}

// An older post taking off (stats/history.mjs' take-off watch): one ntfy notification when it starts, with the Post dashboard
// (GRAFANA_URL, none without one; dashboard <ID_PREFIX>-post; staging's DRY_RUN bridge opens the staging copy)
// and the post itself. TAKEOFF_NTFY=false turns it off.
export function startTakeOffNotices() {
  if ((env.TAKEOFF_NTFY || 'true') !== 'true') return;
  setTakeOffNotice(async ({ network, post, key, was, wasAt, now, usual }) => {
    const w = takeOffWords(network, key);
    const fmt = (x) => Math.round(x).toLocaleString('en-US');
    const hours = Math.max(1, Math.round((Date.now() - wasAt) / 3_600_000));
    const name = String(post.title || post.caption || post.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const when = post.time ? new Date(post.time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: SITE_TIMEZONE }) : '';
    const actions = [];
    if (w.postDashboard && GRAFANA_URL) {
      const q = new URLSearchParams({ 'var-network': network, 'var-post': post.ref || postRef(post.id), from: String(post.time || 'now-90d'), to: 'now' });
      actions.push({ action: 'view', label: 'Post dashboard', url: `${GRAFANA_URL}/d/${ID_PREFIX}-post${DRY_RUN ? '-staging' : ''}?${q}` });
    }
    if (post.permalink) actions.push({ action: 'view', label: `Open on ${w.label}`, url: post.permalink });
    log(`take-off: ${w.label} ${w.noun} ${post.ref || post.id}: ${w.metric} ${fmt(was)} -> ${fmt(now)} in ${hours} h`);
    await notify({ title: `📈 Your ${w.label} ${w.noun} is taking off`, tags: ['chart_with_upwards_trend'],
      message: `${name ? `"${name}"` : `Your ${w.noun}`}${when ? ` (from ${when})` : ''}: +${fmt(now - was)} ${w.metric} in the last ${hours} hours`
        + `${usual != null ? ` (it usually gets about ${fmt(usual)} a day)` : ''}, now ${fmt(now)}.`
        + ' The bridge is keeping every check of it for the next 3 days.',
      ...(actions.length ? { click: actions[0].url, actions } : {}) });
  });
}
