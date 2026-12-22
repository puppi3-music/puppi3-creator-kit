// A post's saves on the Social preview from a script: an Admin API token ("Authorization: Ghost <token>") in place of
// Ghost Admin's cookie and the site's Origin (preview-routes.mjs's tokenAccepted). The bridge asks Ghost whether it
// takes the token (the fake Ghost here takes the ones in `good`), remembers the answer, and answers such a save with
// { ok } instead of the page drawn again. Share again now and the pages stay with the cookie. Against fake-web's Ghost
// and Postiz
import './env.mjs';
import { web } from './fake-web.mjs';
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import fs from 'node:fs/promises';
import path from 'node:path';

const GHOST = 'http://ghost.test';
const POSTIZ = 'http://postiz.test';
Object.assign(process.env, { GHOST_API_URL: GHOST, POSTIZ_API_URL: POSTIZ, GHOST_ADMIN_API_KEY: `${'a'.repeat(24)}:${'b'.repeat(64)}` });
const { editCustom, loadCustom, STATE_FILE } = await import('../ghost-bridge/config.mjs');
const { serveDraftPreview } = await import('../ghost-bridge/pages/preview-routes.mjs');

const dataDir = path.dirname(STATE_FILE);
await fs.mkdir(dataDir, { recursive: true });
after(() => fs.rm(dataDir, { recursive: true, force: true }));

const UUID = '11111111-2222-3333-4444-555555555555';
const POST = { id: 'p1', uuid: UUID, status: 'draft', visibility: 'public', title: 'New mix', slug: 'new-mix',
  url: `https://example.com/p/${UUID}/`, html: '<p>Big one.</p>', tags: [] };
const CHECK = `${GHOST}/ghost/api/admin/posts/?limit=1&fields=id`;
const ME = `${GHOST}/ghost/api/admin/users/me/`;
const UPLOAD = `${GHOST}/ghost/api/admin/images/upload/`;

// A token shaped as Ghost's are (three parts, the middle one saying when it ends), a new one each time: the bridge
// remembers what Ghost said about each
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
let made = 0;
const tokenFor = (endsIn = 300) => `${b64({ alg: 'HS256', typ: 'JWT', kid: `k${++made}` })}.${b64({ exp: Math.floor(Date.now() / 1000) + endsIn, aud: '/admin/' })}.c2lnbmVk`;
const good = new Set();
const takesGood = (u, req) => (good.has((req.headers.authorization || '').replace(/^Ghost /, '')) ? { posts: [{ id: 'p1' }] }
  : { status: 401, body: { errors: [{ message: 'Unknown Admin API Key' }] } });
const goodToken = () => { const t = tokenFor(); good.add(t); return t; };
let shared = [];

beforeEach(async () => {
  web.reset();
  good.clear();
  shared = [];
  await editCustom('p1', (m) => { for (const k of Object.keys(m)) delete m[k]; });
  web.on(`${POSTIZ}/integrations`, [{ id: 'c1', identifier: 'bluesky', name: 'Bluesky', disabled: false }]);
  web.on(`${GHOST}/ghost/api/admin/site/`, { site: { url: 'https://example.com/' } });
  web.on(ME, (u, req) => (req.headers.cookie === 'ghost-admin-api-session=s1' ? { users: [{ id: 'u1' }] } : { status: 403, body: {} }));
  web.on(`${GHOST}/ghost/api/admin/posts/?`, { posts: [POST] });
  web.on(CHECK, takesGood);
  web.on(UPLOAD, { images: [{ url: 'https://example.com/content/images/2026/12/clip-2-socials.jpg' }] });
});

// One request to the Social preview's routes; a Buffer goes as it is (a picture), anything else as JSON
async function ask(method, url, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const req = Readable.from(body == null ? [] : [raw ? body : Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method, url, headers: { ...(body != null && !raw && { 'content-type': 'application/json' }), ...headers } });
  const res = { status: 0, body: '', headersSent: false,
    writeHead(code) { this.status = code; this.headersSent = true; return this; }, end(b = '') { this.body = String(b); return this; } };
  await serveDraftPreview(req, res, url.split('?')[0], { sharing: new Set(), share: async (post) => { shared.push(post.id); } });
  return res;
}
const by = (token) => ({ authorization: `Ghost ${token}` });
const BROWSER = { cookie: 'ghost-admin-api-session=s1', origin: 'https://example.com' };
const PAGE = `/ghost/social-preview/${UUID}/`;
const save = (what) => `${PAGE}${what}`;
const saved = async () => (await loadCustom()).p1 || {};
const local = (ms) => new Date(ms).toISOString().slice(0, 16); // the site's zone is UTC here

test('a save with a token Ghost takes: no cookie, no Origin, saved, and { ok } at once instead of the page', async () => {
  const token = goodToken();
  const res = await ask('POST', save('custom'), { channel: 'bluesky', text: 'Said my own way' }, by(token));
  assert.equal(res.status, 200, res.body);
  assert.deepEqual(JSON.parse(res.body), { ok: true });
  assert.equal((await saved()).bluesky, 'Said my own way');
  assert.deepEqual(web.calls(CHECK).map((c) => c.headers.authorization), [`Ghost ${token}`], 'Ghost was asked about that token');
  assert.deepEqual(web.calls(ME), [], 'and about no cookie');
  assert.deepEqual(web.calls(`${POSTIZ}/integrations`), [], 'nothing was drawn for the answer');
  // the page, opened in a browser afterwards, is drawn with it
  const page = await ask('GET', PAGE, null, BROWSER);
  assert.equal(page.status, 200);
  assert.match(page.body, /Said my own way/);
});

test('each of the ten saves takes a token, and Ghost is asked about it once', async () => {
  const token = goodToken();
  const at = Math.floor((Date.now() + 3 * 3_600_000) / 60_000) * 60_000;
  const saves = {
    custom: { channel: 'tiktok', text: 'The TikTok caption' },
    hook: { network: 'instagram', text: 'Wait for the drop' },
    cover: { network: 'tiktok', src: 'https://example.com/content/images/still.jpg' },
    frame: { src: 'https://example.com/content/images/photo.jpg', x: 10, y: 20 },
    listen: { url: 'https://soundcloud.com/someone/new-mix' },
    sticker: { on: true, text: 'Listen now', link: 'https://example.com/new-mix/' },
    'story-at': { at: local(at) },
    'story-caption': { text: 'Out now' },
    extras: { items: [{ label: 'First comment', text: 'Tracklist' }] },
  };
  for (const [what, body] of Object.entries(saves)) {
    const res = await ask('POST', save(what), body, by(token));
    assert.equal(res.status, 200, `${what}: ${res.body}`);
    assert.equal(JSON.parse(res.body).ok, true, what);
  }
  const up = await ask('POST', save('cover-upload'), Buffer.from([0xff, 0xd8, 0xff]),
    { ...by(token), 'content-type': 'image/jpeg', 'x-file-name': 'clip-2-socials.jpg', 'x-network': 'instagram' });
  assert.equal(up.status, 200, up.body);
  const mine = 'https://example.com/content/images/2026/12/clip-2-socials.jpg';
  const now = await saved();
  delete now.at;
  assert.deepEqual(now, {
    tiktok: 'The TikTok caption',
    hooks: { instagram: 'Wait for the drop' },
    covers: { tiktok: 'https://example.com/content/images/still.jpg', instagram: mine },
    frames: { 'https://example.com/content/images/photo.jpg': [10, 20] },
    listen: 'https://soundcloud.com/someone/new-mix',
    storyLink: true, sticker: 'Listen now', stickerLink: 'https://example.com/new-mix/',
    storyAt: new Date(at).toISOString(),
    storyCaption: 'Out now',
    extras: [{ label: 'First comment', text: 'Tracklist' }],
    coverUploads: [mine],
  });
  assert.equal(web.calls(CHECK).length, 1, 'remembered for the saves that follow');
  assert.deepEqual(web.calls(`${POSTIZ}/integrations`), [], 'none of them drew the page');
});

test('a cover uploaded with a token: the answer has its address in Ghost, which a pick then gives the other network', async () => {
  const token = goodToken();
  const mine = 'https://example.com/content/images/2026/12/clip-2-socials.jpg';
  const up = await ask('POST', save('cover-upload'), Buffer.from([0xff, 0xd8, 0xff]),
    { ...by(token), 'content-type': 'image/jpeg', 'x-file-name': 'clip-2-socials.jpg', 'x-network': 'instagram' });
  assert.deepEqual(JSON.parse(up.body), { ok: true, src: mine });
  const pick = await ask('POST', save('cover'), { network: 'tiktok', src: up.body && JSON.parse(up.body).src }, by(token));
  assert.deepEqual(JSON.parse(pick.body), { ok: true });
  const now = await saved();
  assert.deepEqual(now.covers, { instagram: mine, tiktok: mine });
  assert.deepEqual(now.coverUploads, [mine]);
  assert.equal(web.calls(UPLOAD).length, 1, 'one upload for both');
});

test('a token Ghost turns down: 401 and nothing saved; one that isn\'t a token never reaches Ghost; a cookie beside it doesn\'t help', async () => {
  const token = tokenFor(); // not one of Ghost's
  const body = { channel: 'bluesky', text: 'Not mine to set' };
  const res = await ask('POST', save('custom'), body, by(token));
  assert.equal(res.status, 401);
  assert.match(JSON.parse(res.body).error, /didn't accept that Admin API token/);
  assert.equal((await ask('POST', save('custom'), body, by(token))).status, 401);
  assert.equal(web.calls(CHECK).length, 1, 'the refusal is remembered too');
  for (const header of ['Ghost nope', 'Ghost a.b', `Ghost ${'a'.repeat(3000)}.b.c`, 'Ghost a.b.c d']) {
    assert.equal((await ask('POST', save('custom'), body, { authorization: header })).status, 401, header);
  }
  assert.equal(web.calls(CHECK).length, 1, 'not a token\'s shape: Ghost isn\'t asked');
  assert.equal((await ask('POST', save('custom'), body, { ...BROWSER, ...by(token) })).status, 401, 'judged by the token it sent');
  assert.equal((await saved()).bluesky, undefined);
});

test('a token opens only the saves: Share again now and the pages want Ghost Admin\'s sign-in', async () => {
  const token = goodToken();
  const share = await ask('POST', save('share'), {}, by(token));
  assert.equal(share.status, 401);
  assert.match(JSON.parse(share.body).error, /only taken by a post's saves/);
  assert.deepEqual(shared, []);
  const page = await ask('GET', PAGE, null, by(token));
  assert.equal(page.status, 401);
  assert.match(page.body, /Sign in to Ghost Admin/);
  for (const url of ['/ghost/social-preview/', '/ghost/social-preview/activity.json', '/ghost/social-preview/boosts/']) {
    assert.equal((await ask('GET', url, null, by(token))).status, 401, url);
  }
  assert.equal((await ask('POST', '/ghost/social-preview/boosts/', {}, by(token))).status, 401);
  assert.deepEqual(web.calls(CHECK), [], 'Ghost isn\'t asked about a token where none is taken');
});

test('a browser\'s saves are as they were: the cookie, the site\'s Origin, and the page as the answer', async () => {
  const body = { channel: 'bluesky', text: 'From the page' };
  const elsewhere = await ask('POST', save('custom'), body, { ...BROWSER, origin: 'https://elsewhere.example' });
  assert.equal(elsewhere.status, 403);
  assert.equal((await ask('POST', save('custom'), body, { cookie: BROWSER.cookie })).status, 403, 'no Origin');
  assert.equal((await ask('POST', save('custom'), body, {})).status, 401, 'no cookie');
  const res = await ask('POST', save('custom'), body, BROWSER);
  assert.equal(res.status, 200);
  assert.match(res.body, /^<!doctype html>/i, 'the page, drawn again');
  assert.match(res.body, /From the page/);
  assert.deepEqual(web.calls(CHECK), []);
});

test('Ghost down while a token is checked: 502, nothing remembered, the next save asks again', async () => {
  const token = goodToken();
  const body = { channel: 'bluesky', text: 'Second time lucky' };
  web.on(CHECK, { status: 503, body: {} });
  const res = await ask('POST', save('custom'), body, by(token));
  assert.equal(res.status, 502);
  assert.match(JSON.parse(res.body).error, /couldn't check the token with Ghost/);
  assert.equal((await saved()).bluesky, undefined);
  web.on(CHECK, takesGood);
  assert.equal((await ask('POST', save('custom'), body, by(token))).status, 200);
  assert.equal((await saved()).bluesky, 'Second time lucky');
});

test('a token is remembered no longer than it lasts', async () => {
  const token = tokenFor(-5); // ended by its own word (the fake Ghost takes it all the same)
  good.add(token);
  const body = { text: 'Out now' };
  assert.equal((await ask('POST', save('story-caption'), body, by(token))).status, 200);
  assert.equal((await ask('POST', save('story-caption'), body, by(token))).status, 200);
  assert.equal(web.calls(CHECK).length, 2, 'asked each time');
});
