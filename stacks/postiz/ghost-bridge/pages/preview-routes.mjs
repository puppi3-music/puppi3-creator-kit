// pages/preview-routes.mjs: the pages the bridge serves (pages/preview-render.mjs draws them): dry-run previews (staging), the
// page with all of a post's photos that a notification links to, the Social preview of a draft with its saves, and the
// Social queue page (a published post shared again).

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { esc, escAttr, previewPage, renderPreview, photosPage, sharedPage } from './preview-render.mjs';
import { LIMITS, IMAGE_LIMITS, INSTAGRAM_IDS, TIKTOK_IDS, NO_LINK_IDS, CUSTOM_CHANNELS, CUSTOM_MAX, STICKER_TEXT_MAX, STORY_CAPTION_MAX, HOOK_MAX, EXTRAS_MAX, EXTRA_LABEL_MAX, EXTRA_TEXT_MAX, SITE_TIMEZONE, MANUAL_DRAFTS,
  BIG_DROP_TAG, STORY_TAG, MANUALPOST_TAG, PREVIEW_DIR, PREVIEW_KEEP, PREVIEW_URL, log, channelKey, PHOTOS_FILE, PHOTOS_BASE,
  PHOTO_PAGE_DAYS, GHOST_API_URL, previewStore, DRAFT_BASE, DRAFT_PREVIEWS, editCustom, setCustom,
  setFrame, loadState, loadCustom, DRY_RUN, TIKTOK_METHOD, FEATURED_DOMAINS, SERVICE_NAMES, FEATURED_LINE, FEATURED_BIO_LINE, FEATURED_LABEL } from '../config.mjs';
import { ghostPostByUuid, ghostSiteOrigin, ghostAdmin, ghostUploadImage, GHOST_KEY_FIX } from '../services.mjs';
import { cleanLink } from '../share/content.mjs';
import { handlePost, moveStory } from '../share/share.mjs';
import { serveBoosts } from '../stats/ads.mjs';
import { busy, activityNow } from '../activity.mjs';

// ---------- dry-run previews ----------
// Dry-run previews (staging): a page per post shared, written to data/previews/ and served at
// /previews/, plus serving a preview's files (video with Range requests, for Safari).
// The pages themselves are drawn by pages/preview-render.mjs. Written to PREVIEW_DIR/<time>-<slug>.html after each
// webhook in DRY_RUN, and used for draft previews.
export const PREVIEW_SETTINGS = { LIMITS, IMAGE_LIMITS, INSTAGRAM_IDS, TIKTOK_IDS, NO_LINK_IDS, CUSTOM_CHANNELS, CUSTOM_MAX,
  MANUAL_DRAFTS, BIG_DROP_TAG, STORY_TAG, channelKey, FEATURED_DOMAINS, SERVICE_NAMES, FEATURED_LINE, FEATURED_BIO_LINE,
  FEATURED_LABEL, STICKER_TEXT_MAX, STORY_CAPTION_MAX, HOOK_MAX, EXTRAS_MAX, EXTRA_LABEL_MAX, EXTRA_TEXT_MAX, MANUALPOST_TAG, SITE_TIMEZONE, DRY_RUN, TIKTOK_METHOD };

export async function writePreview(pv) {
  await fs.mkdir(PREVIEW_DIR, { recursive: true });
  const slug = (pv.post.slug || 'post').replace(/[^a-z0-9-]/gi, '').slice(0, 60) || 'post';
  const file = `${pv.at.toISOString().replace(/[:.]/g, '-')}-${slug}.html`;
  await fs.writeFile(path.join(PREVIEW_DIR, file), renderPreview(pv, PREVIEW_SETTINGS));
  // newest first; drop the oldest (and their clips) beyond PREVIEW_KEEP
  const indexFile = path.join(PREVIEW_DIR, 'index.json');
  let index;
  try { index = JSON.parse(await fs.readFile(indexFile, 'utf8')); } catch { index = []; }
  index.unshift({ file, title: pv.post.title || '', at: pv.at.toISOString(),
    channels: pv.entries.filter((e) => e.status !== 'skip').length, files: pv.files });
  for (const old of index.splice(PREVIEW_KEEP)) {
    for (const f of [old.file, ...(old.files || [])]) await fs.rm(path.join(PREVIEW_DIR, f), { force: true });
  }
  await fs.writeFile(indexFile, JSON.stringify(index, null, 2));
  log(`  preview: ${PREVIEW_URL}/previews/${file}`);
}

async function previewIndex() {
  let index;
  try { index = JSON.parse(await fs.readFile(path.join(PREVIEW_DIR, 'index.json'), 'utf8')); } catch { index = []; }
  const items = index.map((i) => `<li><a href="/previews/${escAttr(i.file)}">${esc(i.title || '(no title)')}</a>
    <span class="dim"> · ${esc(new Date(i.at).toLocaleString('en-GB'))} · ${i.channels} channel${i.channels === 1 ? '' : 's'}</span></li>`);
  return previewPage('Social previews', `<h1>Social previews</h1>
    <div class="meta">What the staging bridge would post for each post published on staging (dry run, newest first).</div>
    ${items.length ? `<ul class="list">${items.join('')}</ul>` : '<p>None yet. Publish a post on staging.</p>'}`);
}

const PREVIEW_TYPES = { '.html': 'text/html; charset=utf-8', '.mp4': 'video/mp4' };
export async function servePreview(req, res, p) {
  if (p === '/' || p === '/previews' || p === '/previews/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(await previewIndex());
    return;
  }
  const m = /^\/previews\/((?:media\/)?[\w-][\w.-]*\.(?:html|mp4))$/.exec(p);
  await serveFile(req, res, m && path.join(PREVIEW_DIR, m[1]));
}

export async function serveFile(req, res, file) {
  const size = file && (await fs.stat(file).catch(() => null))?.size;
  if (size == null) { res.writeHead(404).end('not found'); return; }
  const headers = { 'Content-Type': PREVIEW_TYPES[path.extname(file)], 'Accept-Ranges': 'bytes' };
  // Safari only plays video from servers that answer Range requests
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && size) {
    let start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
    let end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  createReadStream(file).pipe(res);
}

// A plain page with a heading and one line (not found, sign in, ...)
export const draftPage = (title, text) => previewPage(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>`);

// Ghost turned down the bridge's GHOST_ADMIN_API_KEY: what Ghost said, then the fix one step per line
const keyRejectedPage = (e) => previewPage('The bridge\'s Ghost key isn\'t accepted',
  '<h1>The bridge\'s Ghost key isn\'t accepted</h1>'
  + `<p>Ghost turned down the bridge's <code>GHOST_ADMIN_API_KEY</code>, so it can't read this post. Ghost said: "${esc(e.said)}".</p>`
  + `<p><strong>To fix it:</strong></p><ol>${GHOST_KEY_FIX.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>`
  + '<p>Then reload this page.</p>');

// ---------- photo pages ----------
// The page with all of a post's photos that an Instagram/TikTok notification links to
// (/social-preview/photos/<id>/, "Share all" into the app), and photos.json, where each set is kept.
async function loadPhotoSets() {
  try { return JSON.parse(await fs.readFile(PHOTOS_FILE, 'utf8')); } catch { return {}; }
}
const photoSetLive = (e) => !!e && Date.now() - Date.parse(e.at) < PHOTO_PAGE_DAYS * 86_400_000;
// Saves one set of photos (dropping expired ones) and gives its page's address; one write at a time, via a temp file.
// Draft previews save nothing: they only show the notification.
let photosQueue = Promise.resolve();
export function photoPage({ platform, title, site, photos }) {
  if (previewStore.getStore()?.draft) return Promise.resolve(`${site}${PHOTOS_BASE}/<made when published>/`);
  const id = crypto.randomBytes(18).toString('base64url');
  const run = photosQueue.then(async () => {
    const all = await loadPhotoSets();
    for (const [k, v] of Object.entries(all)) if (!photoSetLive(v)) delete all[k];
    all[id] = { platform, title, site, photos, at: new Date().toISOString() };
    await fs.writeFile(`${PHOTOS_FILE}.tmp`, JSON.stringify(all, null, 2));
    await fs.rename(`${PHOTOS_FILE}.tmp`, PHOTOS_FILE);
    return `${site}${PHOTOS_BASE}/${id}/`;
  });
  photosQueue = run.catch(() => {});
  return run;
}

// ---------- photo pages (/social-preview/photos/<id>/) ----------
// The page for one notification's photos (see photoPage), and each photo at .../<n>, fetched here so the
// page can share them (a browser only shares files it could read, i.e. from its own site). Only the
// photos saved for that id are served. The site's own images come from Ghost directly.
const PHOTO_MAX_BYTES = 50 * 1024 * 1024;
export async function servePhotos(req, res, p) {
  const headers = { 'Cache-Control': 'no-store, private', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' };
  const html = { ...headers, 'Content-Type': 'text/html; charset=utf-8' };
  const m = new RegExp(`^${PHOTOS_BASE}/([\\w-]{24})/(\\d+)?$`).exec(p);
  const set = m && (await loadPhotoSets())[m[1]];
  if (!photoSetLive(set)) {
    return res.writeHead(404, html).end(draftPage('Not found', `This photo link is wrong, or older than ${PHOTO_PAGE_DAYS} days.`));
  }
  if (!m[2]) return res.writeHead(200, html).end(photosPage({ ...set, base: `${PHOTOS_BASE}/${m[1]}/` }));
  const src = set.photos[Number(m[2]) - 1];
  if (!src) return res.writeHead(404, headers).end('not found');
  const u = new URL(src);
  const own = GHOST_API_URL && u.origin === set.site;
  const up = await fetch(own ? `${GHOST_API_URL}${u.pathname}${u.search}` : src, {
    headers: own ? { 'X-Forwarded-Proto': u.protocol.slice(0, -1) } : {},
    signal: AbortSignal.timeout(60_000),
  }).catch((e) => ({ ok: false, status: e.cause?.code || e.message }));
  const type = up.ok ? up.headers.get('content-type') || '' : '';
  if (!type.startsWith('image/')) {
    log(`photo page: photo ${m[2]} of "${set.title}": ${up.ok ? `not an image (${type})` : up.status}`);
    return res.writeHead(502, headers).end('couldn\'t get the photo');
  }
  const buf = Buffer.from(await up.arrayBuffer());
  if (buf.length > PHOTO_MAX_BYTES) return res.writeHead(502, headers).end('photo too big');
  res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': buf.length }).end(buf);
}

// ---------- draft previews (/ghost/social-preview/<uuid>/) ----------
// The Social preview of a draft (/ghost/social-preview/<uuid>/), and its saves (a channel's own
// text, the featured link, Instagram framing).
// Ghost's preview page (/p/<uuid>/) links here from the theme. Only for staff signed in to Ghost Admin
// (staffSignedIn); a save may come from a script instead, with an Admin API token (tokenAccepted). The draft is read with the Admin API (so only real posts are rendered), run through
// the same logic as a publish with everything dry, and cached until Ghost's copy of it changes.

// Is this browser signed in to Ghost Admin? Its session cookie is passed to Ghost's /users/me/, which
// answers only for a signed-in (and, with staff device verification, verified) staff user. Answers
// are remembered for a minute per cookie, so a page and its saves don't each ask Ghost.
const SESSION_COOKIE = 'ghost-admin-api-session';
const staffChecks = new Map(); // sha256(cookie) -> { ok, until }
async function staffSignedIn(req) {
  const cookie = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) return false;
  const key = crypto.createHash('sha256').update(cookie).digest('hex');
  const hit = staffChecks.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  const res = await fetch(`${GHOST_API_URL}/ghost/api/admin/users/me/?fields=id`, {
    headers: { Cookie: cookie, Origin: await ghostSiteOrigin(), 'Accept-Version': 'v6.0', 'X-Forwarded-Proto': 'https' },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status >= 500) throw new Error(`Ghost Admin API /users/me/ -> ${res.status}`);
  const ok = res.ok && !!(await res.json().catch(() => null))?.users?.[0]?.id;
  for (const [k, v] of staffChecks) if (v.until <= Date.now()) staffChecks.delete(k);
  staffChecks.set(key, { ok, until: Date.now() + 60_000 });
  return ok;
}

// Or is it a script's save, carrying one of this Ghost's Admin API tokens ("Authorization: Ghost <token>": what a
// custom integration's Admin API key signs, as the bridge's own does)? The token is passed to Ghost, which lists posts
// only for one it takes; the answer is remembered a minute per token, like a cookie's, and never past the token's own
// end. Only a post's saves take one (serveDraftPreview), and they need no Origin check: no browser sends this header
// by itself, so a page on another site can't make one send it.
const tokenChecks = new Map(); // sha256(token) -> { ok, until }
// The request's token: null without that header, '' for one that isn't a token's shape (refused without asking Ghost)
function adminToken(req) {
  const m = /^Ghost\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (!m) return null;
  return m[1].length <= 2048 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(m[1]) ? m[1] : '';
}
async function tokenAccepted(token) {
  if (!token) return false;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const hit = tokenChecks.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  const res = await fetch(`${GHOST_API_URL}/ghost/api/admin/posts/?limit=1&fields=id`, {
    headers: { Authorization: `Ghost ${token}`, 'Accept-Version': 'v6.0', 'X-Forwarded-Proto': 'https' },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status >= 500) throw new Error(`Ghost Admin API /posts/ -> ${res.status}`);
  const ok = res.ok && Array.isArray((await res.json().catch(() => null))?.posts);
  // (its own end, read from its middle part: Ghost has checked it, this only stops remembering it for longer)
  let end = Infinity;
  try { end = Number(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp) * 1000 || Infinity; } catch { /* Ghost decided */ }
  for (const [k, v] of tokenChecks) if (v.until <= Date.now()) tokenChecks.delete(k);
  tokenChecks.set(key, { ok, until: Math.min(Date.now() + 60_000, ok ? end : Infinity) });
  log(`social preview: Ghost ${ok ? 'took' : `turned down (${res.status})`} an Admin API token sent with a save`);
  return ok;
}

const draftCache = new Map(); // uuid -> { key (draftKey), html, post }
const DRAFT_CACHE_SIZE = 20;
let draftQueue = Promise.resolve(); // one render at a time (audio clips are heavy)
// the cache is in memory, so clips from before a restart belong to nothing
export function cleanDraftMedia() {
  fs.readdir(path.join(PREVIEW_DIR, 'media')).then((names) => Promise.all(names.filter((n) => n.startsWith('draft-'))
    .map((n) => fs.rm(path.join(PREVIEW_DIR, 'media', n), { force: true })))).catch(() => {});
}

// The whole post Ghost sent, not its updated_at: Ghost can save a change to the tags alone without
// moving updated_at, and a page still showing a removed #nosocial is worse than one re-render
const draftKey = (post) => crypto.createHash('sha256').update(JSON.stringify(post)).digest('hex');

async function draftPreview(uuid) {
  const post = await ghostPostByUuid(uuid);
  if (!post) return null;
  const hit = draftCache.get(uuid);
  if (hit?.key === draftKey(post) && hit.html) return hit.html;
  return renderDraft(uuid, post);
}

// The longest wait between two lines of a draw's log (pv.logAt), and the line that came after it: where a slow draw spent its time
function slowestStep(pv, total) {
  const at = pv.logAt || [];
  let best = { ms: 0, line: '' };
  for (let i = 0, last = 0; i <= pv.log.length; i++) {
    const t = i < pv.log.length ? at[i] ?? last : total;
    if (t - last > best.ms) best = { ms: t - last, line: i < pv.log.length ? pv.log[i].trim() : '(the end of the draw)' };
    last = t;
  }
  return best;
}

function renderDraft(uuid, post) {
  const key = draftKey(post);
  const asked = Date.now();
  const run = draftQueue.then(async () => {
    const again = draftCache.get(uuid);
    if (again?.key === key && again.html) return again.html;
    const t0 = Date.now();
    const finish = busy('preview', `Drawing the Social preview of "${post.title || 'a post'}"`, { uuid, quiet: true });
    try {
      // a draft's url is its preview link; captions get the address it will have once published
      const ghostPreview = post.url;
      const live = /\/p\/[0-9a-f-]{36}\/?$/.test(post.url || '') && post.slug
        ? new URL(`/${post.slug}/`, post.url).toString() : post.url;
      const pv = { post: { ...post, url: live }, at: new Date(), entries: [], notes: [], log: [], files: [],
        media: null, base: DRAFT_BASE, draft: true, ghostPreview, t0 };
      await previewStore.run(pv, async () => {
        try { await handlePost(pv.post); } catch (e) { log(`ERROR: ${e.message}`); }
      });
      const html = renderPreview(pv, PREVIEW_SETTINGS);
      // a page that hit an error (Postiz down, a failed download) isn't kept: the next load tries again
      const failed = pv.log.some((l) => l.startsWith('ERROR'));
      draftCache.delete(uuid);
      // (nor one whose video is still being read, or its copy made: the next load says when it's ready)
      draftCache.set(uuid, { key, html: failed || ['making', 'checking'].includes(pv.media?.fitState) ? null : html, post });
      if (draftCache.size > DRAFT_CACHE_SIZE) draftCache.delete(draftCache.keys().next().value);
      // (how long it waited for another draw, one at a time; and a slow one's longest step, to see where the time went)
      const took = Date.now() - t0, waited = t0 - asked, slow = took > 5000 && slowestStep(pv, took);
      log(`social preview: "${post.title}" (${post.status}), ${pv.entries.length} channel entr${pv.entries.length === 1 ? 'y' : 'ies'}, in ${(took / 1000).toFixed(1)}s`
        + (waited > 1000 ? ` (after waiting ${(waited / 1000).toFixed(1)}s for another preview)` : '')
        + (slow ? `; longest step ${(slow.ms / 1000).toFixed(1)}s, before: ${slow.line.slice(0, 160)}` : ''));
      return html;
    } finally { finish(); }
  });
  draftQueue = run.catch(() => {});
  return run;
}

const sendPage = (res, html) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html);
export const sendJson = (res, code, body) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  .end(JSON.stringify(body));
// What a save that changes the cards answers: the page drawn again, which the page swaps them from. A script's save
// (by.token: it came with an Admin API token) has no page to swap, so it gets { ok } at once, with `more` when the
// script needs something back, and the page is drawn when it's next opened
const sendSaved = async (res, uuid, post, by, more) => (by?.token ? sendJson(res, 200, { ok: true, ...more })
  : sendPage(res, await renderDraft(uuid, post)));
// The request's JSON body, or null after answering with an error
async function readJson(req, res) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return sendJson(res, 415, { error: 'send JSON' }) && null;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 64 * 1024) return sendJson(res, 413, { error: 'too big' }) && null; chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) || {}; } catch { return sendJson(res, 400, { error: 'bad JSON' }) && null; }
}

// POST /ghost/social-preview/<uuid>/frame {src, x, y}: where a photo sits in Instagram's frame (x, y: 0-100 %;
// null = centred again)
async function saveFrame(req, res, uuid) {
  const body = await readJson(req, res);
  if (!body) return;
  const { src, x, y } = body;
  if (typeof src !== 'string' || !/^https?:\/\//.test(src) || src.length > 2048) return sendJson(res, 400, { error: 'bad image' });
  const pos = x == null ? null : [x, y].map(Number);
  if (pos && !pos.every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) return sendJson(res, 400, { error: 'x and y are 0-100' });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await setFrame(post.id, src, pos && pos.map((v) => Math.round(v * 10) / 10));
  if (hit) hit.html = null;
  return sendJson(res, 200, { ok: true });
}

// POST /ghost/social-preview/<uuid>/cover {network: instagram|tiktok, src}: that network's cover (the Reel's or the
// TikTok's, each its own), one of the post's images ('' = none: the video's first frame, as the networks pick it).
// Answers with the re-rendered page, which the page swaps its cover cards and notifications from (no reload); a
// script's save with { ok } (sendSaved).
const COVER_NETS = ['instagram', 'tiktok'];
// an older single cover becomes each network's own, then this one changes
function setCover(m, network, src) {
  const covers = m.covers || (m.cover ? { instagram: m.cover, tiktok: m.cover } : {});
  delete m.cover;
  if (src) covers[network] = src; else delete covers[network];
  if (Object.keys(covers).length) m.covers = covers; else delete m.covers;
}
async function saveCover(req, res, uuid, by) {
  const body = await readJson(req, res);
  if (!body) return;
  const src = typeof body.src === 'string' ? body.src.trim() : null;
  if (src === null || (src && (!/^https?:\/\//.test(src) || src.length > 2048))) return sendJson(res, 400, { error: 'bad image' });
  if (!COVER_NETS.includes(body.network)) return sendJson(res, 400, { error: 'network is instagram or tiktok' });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await editCustom(post.id, (m) => setCover(m, body.network, src));
  if (hit) hit.html = null;
  log(`social preview: ${body.network} cover for "${post.title}": ${src ? src.split('/').pop() : 'the first frame'}`);
  return sendSaved(res, uuid, post, by);
}

// POST /ghost/social-preview/<uuid>/cover-upload (the picture itself, Content-Type image/jpeg|png|webp; X-File-Name;
// X-Network: instagram|tiktok): a cover of your own, put in Ghost's images (the notification attaches it from there)
// and picked for that network. Answers with the re-rendered page, as a pick does; a script's upload with { ok, src }:
// the picture's address in Ghost, which POST .../cover then picks for the other network too (one upload for both).
const COVER_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const COVER_MAX = 20 * 1024 * 1024;
const COVER_UPLOADS = 8;
async function uploadCover(req, res, uuid, by) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!COVER_TYPES[type]) return sendJson(res, 415, { error: 'send a JPEG, PNG or WebP picture' });
  const network = String(req.headers['x-network'] || '');
  if (!COVER_NETS.includes(network)) return sendJson(res, 400, { error: 'X-Network is instagram or tiktok' });
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > COVER_MAX) return sendJson(res, 413, { error: 'the picture is over 20 MB' }); chunks.push(c); }
  if (!size) return sendJson(res, 400, { error: 'no picture' });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  let name = String(req.headers['x-file-name'] || '');
  try { name = decodeURIComponent(name); } catch { /* as it came */ }
  const base = name.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  let src;
  try { src = await ghostUploadImage(Buffer.concat(chunks), type, `${base || 'cover'}.${COVER_TYPES[type]}`); } catch (e) {
    log(`social preview: cover upload for "${post.title}": ${e.message}`);
    return sendJson(res, 502, { error: `Ghost didn't take the picture: ${e.message}` });
  }
  // picked for that network, and kept with the others uploaded for this post (the newest COVER_UPLOADS, offered on both
  // cards), so picking another doesn't lose it
  await editCustom(post.id, (m) => { setCover(m, network, src); m.coverUploads = [...(m.coverUploads || []).filter((u) => u !== src), src].slice(-COVER_UPLOADS); });
  if (hit) hit.html = null;
  log(`social preview: ${network} cover for "${post.title}": uploaded ${src.split('/').pop()}`);
  return sendSaved(res, uuid, post, by, { src });
}

// POST /ghost/social-preview/<uuid>/listen {url}: the post's featured link: '' = found automatically,
// 'none' = no featured link line, or any web address
async function saveListen(req, res, uuid) {
  const body = await readJson(req, res);
  if (!body) return;
  let url = typeof body.url === 'string' ? body.url.trim() : '';
  if (url && url !== 'none') {
    let u;
    try { u = new URL(/^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`); } catch { return sendJson(res, 400, { error: 'not a web address' }); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || u.toString().length > 2048) return sendJson(res, 400, { error: 'not a web address' });
    url = cleanLink(u);
  }
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await editCustom(post.id, (m) => { if (url) m.listen = url; else delete m.listen; });
  if (hit) hit.html = null;
  log(`social preview: featured link for "${post.title}": ${url || 'automatic'}`);
  return sendJson(res, 200, { ok: true });
}

// POST /ghost/social-preview/<uuid>/sticker {on, link, text}: an Instagram Story's link sticker (by hand): on =
// true/false (#bigdrop's is on until turned off), link = where it goes ('' = automatic, 'none' = text only), text = what it says ('' =
// Instagram's own, the address); any may be left out
async function saveSticker(req, res, uuid) {
  const body = await readJson(req, res);
  if (!body) return;
  if (body.on !== undefined && typeof body.on !== 'boolean') return sendJson(res, 400, { error: 'on is true or false' });
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : null;
  let link = typeof body.link === 'string' ? body.link.trim() : null;
  if (link && link !== 'none') {
    let u;
    try { u = new URL(/^[a-z][\w+.-]*:/i.test(link) ? link : `https://${link}`); } catch { return sendJson(res, 400, { error: 'not a web address' }); }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || u.toString().length > 2048) return sendJson(res, 400, { error: 'not a web address' });
    link = cleanLink(u);
  }
  if (text && Array.from(text).length > STICKER_TEXT_MAX) return sendJson(res, 400, { error: `longer than ${STICKER_TEXT_MAX} characters` });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await editCustom(post.id, (m) => {
    if (typeof body.on === 'boolean') m.storyLink = body.on;
    if (text) m.sticker = text; else if (text === '') delete m.sticker;
    if (link) m.stickerLink = link; else if (link === '') delete m.stickerLink;
  });
  if (hit) hit.html = null;
  log(`social preview: link sticker for "${post.title}": ${typeof body.on === 'boolean' ? (body.on ? 'on' : 'off') : ''}`
    + `${link != null ? ` link ${link || 'automatic'}` : ''}${text != null ? ` text ${text ? `"${text}"` : 'the address'}` : ''}`);
  return sendJson(res, 200, { ok: true });
}

// 'YYYY-MM-DDTHH:MM' as a time in the zone tz (ms), or NaN: a first guess at the zone's offset, then once more from
// that guess's own offset, which also gets the hours either side of a change of clocks
export function zonedTime(local, tz) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(local || '');
  if (!m) return NaN;
  const wall = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const offset = (t) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  const guess = wall - offset(wall);
  return wall - offset(guess);
}

// POST /ghost/social-preview/<uuid>/story-at {at}: the Instagram Story's own time, 'YYYY-MM-DDTHH:MM' in SITE_TIMEZONE
// ('' = with the post); within a year, not gone by. A shared post's Story still to come moves to it ('' = now: moveStory)
async function saveStoryAt(req, res, uuid) {
  const body = await readJson(req, res);
  if (!body) return;
  const local = typeof body.at === 'string' ? body.at.trim() : '';
  let at = '';
  if (local) {
    const t = zonedTime(local, SITE_TIMEZONE);
    if (!Number.isFinite(t)) return sendJson(res, 400, { error: 'not a date and time' });
    if (t < Date.now() - 60_000) return sendJson(res, 400, { error: 'that time has gone by' });
    if (t > Date.now() + 366 * 86_400_000) return sendJson(res, 400, { error: 'more than a year away' });
    at = new Date(t).toISOString();
  }
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  let why;
  try { why = post.status === 'published' ? await moveStory(post, at ? Date.parse(at) : null) : ''; } catch (e) {
    log(`social preview: ERROR moving the Story of "${post.title}": ${e.message}`);
    if (hit) hit.html = null;
    return sendJson(res, 502, { error: e.message });
  }
  if (why === 'postiz') return sendJson(res, 409, { error: 'Postiz has this Story scheduled from before the bridge kept its id, so move it in Postiz\'s calendar' });
  await editCustom(post.id, (m) => { if (at) m.storyAt = at; else delete m.storyAt; });
  if (hit) hit.html = null;
  log(`social preview: Instagram Story time for "${post.title}": ${at || 'with the post'}${why === 'gone' ? ' (its Story went out already: for sharing again)' : ''}`);
  return sendJson(res, 200, { ok: true });
}

// POST /ghost/social-preview/<uuid>/hook {network: instagram|tiktok, text}: that network's on-screen hook ('' = none). Never burned into the
// video: a notification brings it to add as text in the app (its fonts, timing and placement are yours)
async function saveHook(req, res, uuid) {
  const body = await readJson(req, res);
  if (!body) return;
  if (typeof body.text !== 'string') return sendJson(res, 400, { error: 'no text' });
  if (!['instagram', 'tiktok'].includes(body.network)) return sendJson(res, 400, { error: 'network is instagram or tiktok' });
  const text = body.text.trim();
  if (Array.from(text).length > HOOK_MAX) return sendJson(res, 400, { error: `longer than ${HOOK_MAX} characters` });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await editCustom(post.id, (m) => {
    // an older single hook becomes each network's own, then this one changes
    const hooks = m.hooks || (m.hook ? { instagram: m.hook, tiktok: m.hook } : {});
    delete m.hook;
    hooks[body.network] = text;
    if (Object.values(hooks).some(Boolean)) m.hooks = hooks; else delete m.hooks;
  });
  if (hit) hit.html = null;
  log(`social preview: ${body.network} on-screen hook for "${post.title}": ${text ? `${Array.from(text).length} characters` : 'none'}`);
  return sendJson(res, 200, { ok: true });
}

// POST /ghost/social-preview/<uuid>/story-caption {text}: the Instagram Story's caption ('' = none)
async function saveStoryCaption(req, res, uuid) {
  const body = await readJson(req, res);
  if (!body) return;
  if (typeof body.text !== 'string') return sendJson(res, 400, { error: 'no text' });
  const text = body.text.trim();
  if (Array.from(text).length > STORY_CAPTION_MAX) return sendJson(res, 400, { error: `longer than ${STORY_CAPTION_MAX} characters` });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await editCustom(post.id, (m) => { if (text) m.storyCaption = text; else delete m.storyCaption; });
  if (hit) hit.html = null;
  log(`social preview: Story caption for "${post.title}": ${text ? `${Array.from(text).length} characters` : 'none'}`);
  return sendJson(res, 200, { ok: true });
}

// POST /ghost/social-preview/<uuid>/extras {items: [{label, text}]}: the extra notifications (user asked: anything extra
// the editor wants to send whoever posts, to copy, e.g. a YouTube first comment), all of them, in order; empty ones are
// dropped. Answers with the re-rendered page, which the page swaps its notifications from (a script's save: { ok }).
async function saveExtras(req, res, uuid, by) {
  const body = await readJson(req, res);
  if (!body) return;
  if (!Array.isArray(body.items) || body.items.length > EXTRAS_MAX) return sendJson(res, 400, { error: `up to ${EXTRAS_MAX} notifications` });
  const items = body.items.map((x) => ({ label: String(x?.label ?? '').replace(/\s+/g, ' ').trim(),
    text: String(x?.text ?? '').replace(/\r\n/g, '\n').trim() })).filter((x) => x.label || x.text);
  if (items.some((x) => Array.from(x.label).length > EXTRA_LABEL_MAX)) return sendJson(res, 400, { error: `a name longer than ${EXTRA_LABEL_MAX} characters` });
  if (items.some((x) => Array.from(x.text).length > EXTRA_TEXT_MAX)) return sendJson(res, 400, { error: `a text longer than ${EXTRA_TEXT_MAX} characters` });
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  await editCustom(post.id, (m) => { if (items.length) m.extras = items; else delete m.extras; });
  if (hit) hit.html = null;
  log(`social preview: extra notifications for "${post.title}": ${items.length || 'none'}`);
  return sendSaved(res, uuid, post, by);
}

// POST /ghost/social-preview/<uuid>/custom {channel, text}: save (or with an empty text, remove) a channel's own
// text. Answers with the re-rendered page, which the page swaps that channel's cards from (a script's save: { ok }).
async function saveCustomText(req, res, uuid, by) {
  const json = (code, body) => sendJson(res, code, body);
  const body = await readJson(req, res);
  if (!body) return;
  const { channel } = body;
  const text = typeof body?.text === 'string' ? body.text.replace(/\r\n/g, '\n').trim() : '';
  if (!CUSTOM_CHANNELS.includes(channel)) return json(400, { error: 'unknown channel' });
  if (Array.from(text).length > CUSTOM_MAX) return json(400, { error: `longer than ${CUSTOM_MAX} characters` });
  // the page was just loaded, so its post is normally cached; the answer is the page, re-rendered
  const hit = draftCache.get(uuid);
  const post = hit?.post || await ghostPostByUuid(uuid);
  if (!post) return json(404, { error: 'no post has that preview link' });
  await setCustom(post.id, channel, text);
  if (hit) hit.html = null;
  log(`social preview: ${text ? 'saved' : 'removed'} modified ${channel} text for "${post.title}"`);
  return sendSaved(res, uuid, post, by);
}

// The Social queue page (/ghost/social-preview/): on its first page the posts still to come (scheduled, soonest first;
// drafts, last edited first, COMING_MAX of each), then the site's published posts, newest first, SHARED_PAGE_SIZE a
// page, each with what posted.json says the bridge did with it (and the shares before, `earlier`); each opens the
// post's Social preview, where a published post gets "Share again now" (shareAgain).
const SHARED_PAGE_SIZE = 30;
const COMING_MAX = 20;
const postList = (filter, order, limit, page = 1) => ghostAdmin(`/posts/?${new URLSearchParams({ filter, order,
  fields: 'id,uuid,title,url,published_at,updated_at', include: 'tags', limit: String(limit), page: String(page) })}`);
// A Story at its own later time: posted.json's storyAt, or for a post shared before the bridge noted it, the time set on
// the Social preview (custom.json) when it was after the share. Such a share noted no #bigdrop Story by hand, and a
// #story by hand under Instagram's own name: both made the Story, by hand, here
function withStoryAt(post, shared, custom) {
  if (!shared) return null;
  const tags = (post.tags || []).map((t) => String(t.name).toLowerCase());
  const story = tags.includes(STORY_TAG) || tags.includes(BIG_DROP_TAG);
  const set = custom?.storyAt && Date.parse(custom.storyAt) > Date.parse(shared.at) + 60_000 ? custom.storyAt : null;
  const storyAt = shared.storyAt || (story ? set : null);
  const ig = Object.keys(shared.results || {}).map((l) => l.split(':')[0]).find((i) => INSTAGRAM_IDS.includes(i));
  if (!storyAt || !ig || shared.storyAt || shared.results[`${ig}:story`]) return { ...shared, storyAt };
  const results = { ...shared.results };
  if (tags.includes(STORY_TAG)) { results[`${ig}:story`] = results[ig]; delete results[ig]; } else results[`${ig}:story`] = 'manual';
  return { ...shared, results, storyAt };
}
async function sharedPosts(page, sharing) {
  const none = { posts: [] };
  const [{ posts = [], meta }, state, customs, scheduled, drafts] = await Promise.all([
    postList('status:published', 'published_at desc', SHARED_PAGE_SIZE, page), loadState(), loadCustom(),
    page === 1 ? postList('status:scheduled', 'published_at asc', COMING_MAX) : none,
    page === 1 ? postList('status:draft', 'updated_at desc', COMING_MAX) : none]);
  return sharedPage({
    scheduled: scheduled.posts || [], drafts: drafts.posts || [],
    posts: posts.map((post) => ({ ...post, shared: withStoryAt(post, state[post.id], customs[post.id]), sharing: sharing.has(post.id) })),
    page, next: meta?.pagination?.next || null, dryRun: DRY_RUN, timeZone: SITE_TIMEZONE, activity: `${DRAFT_BASE}/activity.json`,
  });
}

// POST /ghost/social-preview/<uuid>/share: shares a published post again now, as Ghost has it, through the webhook's own
// path (share: one share of a post at a time). Answers at once; the share takes minutes (uploads) and sends the usual
// notifications. The earlier share stays in posted.json until the new one is recorded over it.
async function shareAgain(req, res, uuid, { sharing, share }) {
  const body = await readJson(req, res);
  if (!body) return;
  // networks: the cards ticked (a channel's Postiz identifier, `<identifier>:story` for its Story); left out = all of them
  const only = body.networks == null ? null : Array.isArray(body.networks) && body.networks.every((n) => typeof n === 'string' && /^[\w-]{1,60}(:story)?$/.test(n))
    ? [...new Set(body.networks)] : undefined;
  if (only === undefined) return sendJson(res, 400, { error: 'networks must be a list of channel names' });
  if (only && !only.length) return sendJson(res, 400, { error: 'tick at least one network' });
  const post = await ghostPostByUuid(uuid);
  if (!post) return sendJson(res, 404, { error: 'no post has that preview link' });
  if (post.status !== 'published') return sendJson(res, 409, { error: `only a published post can be shared from here (this one is ${post.status})` });
  if (sharing.has(post.id)) return sendJson(res, 409, { error: "it's being shared right now" });
  log(`share again: "${post.title}" (from the Social queue page)${only ? ` on ${only.join(', ')}` : ''}`);
  draftCache.delete(uuid);
  share(post, only).catch((e) => log(`ERROR: ${e.message}`)).finally(() => draftCache.delete(uuid));
  sendJson(res, 202, { ok: true });
}

// What each save is, for the popover's history
const SAVED = { custom: 'the text', frame: 'the framing', cover: 'the cover', 'cover-upload': 'an uploaded cover', listen: 'the featured link',
  sticker: 'the sticker', 'story-at': "the Story's time", 'story-caption': "the Story's caption", hook: 'the on-screen hook', extras: 'the extra notifications' };

export async function serveDraftPreview(req, res, p, sharer = { sharing: new Set(), share: async () => {} }) {
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Robots-Tag': 'noindex',
    'Referrer-Policy': 'no-referrer', // keep the uuid out of other sites' logs
  };
  const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
  // the old address (theme 1.2.0's button): send the page to its new one; nothing else is served there
  if (!p.startsWith(`${DRAFT_BASE}/`)) {
    const old = new RegExp(`^/social-preview/${UUID}/?$`).exec(p);
    if (old && req.method === 'GET') return res.writeHead(301, { ...headers, Location: `${DRAFT_BASE}/${old[1]}/` }).end();
    return res.writeHead(404, headers).end(draftPage('Not found', 'Open this from a post\'s Preview in Ghost.'));
  }
  if (!DRAFT_PREVIEWS) {
    return res.writeHead(503, headers).end(draftPage('Social previews are off',
      'The bridge needs GHOST_API_URL and GHOST_ADMIN_API_KEY (a Ghost custom integration\'s Admin API key).'));
  }
  const m = new RegExp(`^${DRAFT_BASE}/${UUID}/(custom|frame|cover|cover-upload|listen|sticker|story-at|story-caption|hook|extras|share)?$`).exec(p) || new RegExp(`^${DRAFT_BASE}/${UUID}()$`).exec(p);
  // A post's saves (not Share again now, not the pages) also take an Admin API token in place of the cookie: a script
  // setting a draft up. A request that sends one is judged by it alone
  const token = m?.[2] && m[2] !== 'share' && req.method === 'POST' ? adminToken(req) : null;
  let staff;
  try { staff = token == null ? await staffSignedIn(req) : await tokenAccepted(token); } catch (e) {
    log(`social preview: ${e.message}`);
    if (token != null) return sendJson(res, 502, { error: `couldn't check the token with Ghost: ${e.message}` });
    return res.writeHead(502, headers).end(draftPage('Couldn\'t check your sign-in', e.message));
  }
  if (!staff) {
    if (token != null) return sendJson(res, 401, { error: 'Ghost didn\'t accept that Admin API token' });
    if (req.method === 'POST') {
      return sendJson(res, 401, { error: adminToken(req) == null ? 'sign in to Ghost Admin in this browser, then reload'
        : 'an Admin API token is only taken by a post\'s saves: this needs Ghost Admin\'s sign-in' });
    }
    return res.writeHead(401, headers).end(previewPage('Sign in to Ghost Admin', '<h1>Sign in to Ghost Admin</h1>'
      + '<p>Social previews are only for the site\'s staff. <a href="/ghost/">Sign in to Ghost Admin</a> in this browser, then reload this page.</p>'));
  }
  // typed boosts (TikTok Promote's numbers): stats/ads.mjs
  if (new RegExp(`^${DRAFT_BASE}/boosts/?$`).test(p)) {
    return serveBoosts(req, res, headers, { originOk: async () => req.headers.origin === await ghostSiteOrigin() });
  }
  // what the bridge is doing (activity.mjs), for the pages' corner popover; polled while a page is open
  if (p === `${DRAFT_BASE}/activity.json` && req.method === 'GET') {
    // ?history=1: the history a page at a time (limit, before: the last one's `done`), as it's scrolled
    const q = new URL(req.url, 'http://x').searchParams;
    return sendJson(res, 200, activityNow(Date.now(), q.has('history')
      ? { all: true, before: Number(q.get('before')) || undefined, limit: Math.min(100, Math.max(1, Number(q.get('limit')) || 30)) } : {}));
  }
  const media = new RegExp(`^${DRAFT_BASE}/(media/[\\w-][\\w.-]*\\.mp4)$`).exec(p);
  if (media) return serveFile(req, res, path.join(PREVIEW_DIR, media[1]));
  if (p === `${DRAFT_BASE}/` && req.method === 'GET') {
    const page = Math.max(1, Number(new URL(req.url, 'http://x').searchParams.get('page')) || 1);
    try { return res.writeHead(200, headers).end(await sharedPosts(page, sharer.sharing)); } catch (e) {
      log(`shared posts: ${e.message}`);
      if (e.keyRejected) return res.writeHead(502, headers).end(keyRejectedPage(e));
      return res.writeHead(502, headers).end(draftPage('Couldn\'t load the posts', e.message));
    }
  }
  if (m?.[2] && req.method === 'POST') {
    // saves come from the preview page itself: a page on another site can't make your browser send one (nor a token:
    // tokenAccepted)
    if (token == null && req.headers.origin !== await ghostSiteOrigin()) return sendJson(res, 403, { error: 'wrong origin' });
    if (m[2] === 'share') return shareAgain(req, res, m[1], sharer);
    // each save goes in the popover's history (the page itself says it at once)
    const what = SAVED[m[2]] || 'the text';
    const finish = busy('save', `Saving ${what}`, { uuid: m[1] });
    try {
      await ({ frame: saveFrame, cover: saveCover, 'cover-upload': uploadCover, listen: saveListen, sticker: saveSticker, 'story-at': saveStoryAt, 'story-caption': saveStoryCaption, hook: saveHook, extras: saveExtras }[m[2]] || saveCustomText)(req, res, m[1], { token: token != null });
    } finally {
      // (the post's title once the save has read it: the same words for a run of saves, so they make one line)
      const code = res.statusCode || res.status;
      const post = draftCache.get(m[1])?.post?.title || (await ghostPostByUuid(m[1]).catch(() => null))?.title;
      const of = post ? ` for "${post}"` : '';
      finish(code >= 400 || !code ? { ok: false, text: `Couldn't save ${what}${of}`, note: code ? `the bridge answered ${code}` : 'no answer' }
        : { text: `Saved ${what}${of}` });
    }
    return;
  }
  if (!m || m[2] || req.method !== 'GET') return res.writeHead(404, headers).end(draftPage('Not found', 'Open this from a post\'s Preview in Ghost.'));
  let html;
  try { html = await draftPreview(m[1]); } catch (e) {
    log(`social preview: ${e.message}`);
    if (e.keyRejected) return res.writeHead(502, headers).end(keyRejectedPage(e));
    return res.writeHead(502, headers).end(draftPage('Couldn\'t load the post', e.message));
  }
  if (!html) return res.writeHead(404, headers).end(draftPage('Not found', 'No post has that preview link.'));
  res.writeHead(200, headers).end(html);
}
