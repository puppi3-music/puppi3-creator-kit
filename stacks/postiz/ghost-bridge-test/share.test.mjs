// share/share.mjs: what a published post turns into on each network, run fully dry the way the Social preview runs
// it (a draft preview: nothing posted, uploaded or sent), against a fake Postiz that only lists its channels.
import './env.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

// the fake Postiz: GET /integrations, and a note of every request, so a test can see nothing else was asked
const CHANNELS = [
  { id: 'c1', identifier: 'bluesky', name: 'Bluesky', disabled: false },
  { id: 'c2', identifier: 'threads', name: 'Threads', disabled: false },
  { id: 'c3', identifier: 'instagram-standalone', name: 'Instagram', disabled: false },
  { id: 'c4', identifier: 'tiktok', name: 'TikTok', disabled: false },
  { id: 'c5', identifier: 'mastodon', name: 'Mastodon (not in CHANNELS)', disabled: false },
];
const asked = [];
const postiz = http.createServer((req, res) => {
  asked.push(`${req.method} ${req.url}`);
  if (req.method === 'GET' && req.url === '/integrations') return res.end(JSON.stringify(CHANNELS));
  res.writeHead(500).end('the fake Postiz only lists channels');
});
await new Promise((ok) => postiz.listen(0, '127.0.0.1', ok));
after(() => { postiz.closeAllConnections(); postiz.close(); });
process.env.POSTIZ_API_URL = `http://127.0.0.1:${postiz.address().port}`;

// the bridge reads its settings when it loads: after the fake's address is set
const { handlePost, musicRouting, upNextNotes } = await import('../ghost-bridge/share/share.mjs');
// the tests' videos aren't real: ffprobe gets a made-up answer (a video that fits, unless a test says otherwise)
const { videoTools } = await import('../ghost-bridge/share/media.mjs');
const fitsAsItIs = async () => ({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920,
  r_frame_rate: '30/1', pix_fmt: 'yuv420p' }, { index: 1, codec_type: 'audio', codec_name: 'aac', sample_rate: '48000' }] });
videoTools.probe = fitsAsItIs;
const { previewStore, editCustom } = await import('../ghost-bridge/config.mjs');
const { renderPreview } = await import('../ghost-bridge/pages/preview-render.mjs');
const { PREVIEW_SETTINGS } = await import('../ghost-bridge/pages/preview-routes.mjs');
// the Social preview page of a share() (the post as preview-routes passes it)
const render = (pv) => renderPreview({ post: { title: 'New mix', url: 'https://example.com/new-mix/', status: 'draft' }, at: new Date(), ...pv },
  PREVIEW_SETTINGS);

// handlePost as a draft preview: { entries (one per network: label, status, caption, why, media), notes (the ntfy
// notifications it would send), log }
async function share(post) {
  const pv = { draft: true, log: [], entries: [], notes: [] };
  await previewStore.run(pv, () => handlePost({ id: 'p1', status: 'published', visibility: 'public',
    url: 'https://example.com/new-mix/', title: 'New mix', ...post }));
  return { ...pv, byLabel: Object.fromEntries(pv.entries.map((e) => [e.label, e])) };
}
const tags = (...names) => names.map((name) => ({ name }));
// custom.json (what the Social preview saves) sits next to STATE_FILE, in this run's own folder
const dataDir = path.dirname(process.env.STATE_FILE);
await fs.mkdir(dataDir, { recursive: true });
after(() => fs.rm(dataDir, { recursive: true, force: true }));

test('a text post: Bluesky and Threads post themselves; Instagram and TikTok wait for you in the app', async () => {
  asked.length = 0;
  const { byLabel, notes } = await share({ html: '<p>Out now.</p><p>#house</p>' });
  assert.deepEqual(Object.keys(byLabel), ['bluesky', 'threads', 'instagram-standalone', 'tiktok']);
  assert.equal(byLabel.bluesky.status, 'auto');
  assert.equal(byLabel.bluesky.caption, 'Out now.\n\nhttps://example.com/b/new-mix\n\n#house');
  assert.equal(byLabel.threads.caption, 'Out now.\n\nhttps://example.com/t/new-mix\n\n#house');
  assert.equal(byLabel['instagram-standalone'].status, 'manual');
  assert.equal(byLabel['instagram-standalone'].why, 'the IG_TIKTOK_MODE setting');
  assert.equal(byLabel['instagram-standalone'].caption, 'Out now.\n\nFull post: link in bio 🔗\n\n#house');
  assert.equal(byLabel.tiktok.status, 'manual');
  assert.equal(notes.length, 2, 'a "post it in the app" notification each for Instagram and TikTok');
  assert.deepEqual(asked, ['GET /integrations'], 'nothing posted to Postiz');
});

test('#autopost on a post with no picture or video: Instagram and TikTok are left out', async () => {
  const { byLabel, notes } = await share({ html: '<p>Words only.</p>', tags: tags('#autopost') });
  assert.equal(byLabel.bluesky.status, 'auto');
  assert.equal(byLabel['instagram-standalone'].status, 'skip');
  assert.equal(byLabel.tiktok.status, 'skip');
  assert.equal(notes.length, 0);
});

test('#autopost with a video: every network posts it, the video attached', async () => {
  const { byLabel } = await share({ html: '<p>Clip.</p><video src="/content/media/clip.mp4"></video>', tags: tags('#AutoPost') });
  for (const label of ['bluesky', 'threads', 'instagram-standalone', 'tiktok']) {
    assert.equal(byLabel[label].status, 'auto', label);
    assert.deepEqual(byLabel[label].media, [{ kind: 'video', url: 'https://example.com/content/media/clip.mp4', src: 'https://example.com/content/media/clip.mp4' }], label);
  }
});

test('a 4K video with FLAC audio and a camera\'s data tracks: the preview says it\'s made to fit every network', async () => {
  // what ffprobe said of a phone clip Threads refused ("UNKNOWN") on 2026-11-06
  videoTools.probe = async () => ({ streams: [
    { index: 0, codec_type: 'video', codec_name: 'hevc', width: 3840, height: 2160, r_frame_rate: '30000/1001', pix_fmt: 'yuv420p' },
    { index: 1, codec_type: 'audio', codec_name: 'flac', sample_rate: '48000' },
    { index: 2, codec_type: 'data', codec_name: 'none' }, { index: 3, codec_type: 'data', codec_name: 'none' }] });
  try {
    const pv = await share({ html: '<video src="/content/media/clip.mp4"></video>', tags: tags('#AutoPost') });
    assert.equal(pv.media.fixed, 'HEVC video, 3840x2160, FLAC audio, 2 extra tracks -> H.264 at most 1920, AAC');
    assert.deepEqual(pv.byLabel.threads.media.map((m) => m.kind), ['video'], 'still posted, as the fitted copy');
    assert.ok(pv.log.some((l) => l.includes('video would be made to fit every network')), 'a draft preview only says so');
  } finally { videoTools.probe = fitsAsItIs; }
});

test('a cover picked for a video: the video goes as it is, and a notification brings the picture for the Reel and TikTok', async () => {
  const html = '<figure class="kg-card kg-image-card"><img src="/content/images/still.jpg" class="kg-image"></figure>'
    + '<video src="/content/media/clip.mp4" poster="/content/images/thumb.jpg"></video>'
    + '<figure class="kg-bookmark-card"><img class="kg-bookmark-icon" src="https://other.example/icon.png"></figure>';
  const post = { html, tags: tags('#AutoPost'), feature_image: 'https://example.com/content/images/size/w1200/still.jpg' };
  const thumb = 'https://example.com/content/images/thumb.jpg';
  const video = 'https://example.com/content/media/clip.mp4';
  const none = await share(post);
  assert.deepEqual(none.coverPick, { video: true, chosen: { instagram: '', tiktok: '' }, options: [post.feature_image, thumb], uploads: [] },
    'the feature image once (a bigger size of the same picture), the video\'s thumbnail, no bookmark icons');
  assert.equal(none.notes.some((n) => n.title.startsWith('🖼️')), false, 'no cover picked: no cover notification');
  await editCustom('p1', (m) => { m.cover = thumb; });
  try {
    const { byLabel, coverPick, notes } = await share(post);
    assert.deepEqual(coverPick.chosen, { instagram: thumb, tiktok: thumb }, 'an older single cover counts for both');
    for (const label of ['instagram-standalone', 'tiktok']) {
      assert.deepEqual(byLabel[label].media, [{ kind: 'video', url: video, src: video, cover: thumb }], label);
    }
    for (const label of ['bluesky', 'threads']) assert.deepEqual(byLabel[label].media, [{ kind: 'video', url: video, src: video }], label);
    const note = notes.find((n) => n.title === '🖼️ Cover for "New mix"');
    assert.equal(note.attach, thumb);
    assert.equal(note.filename, 'cover.jpg');
    assert.match(note.message, /Instagram: once the Reel is up, .*Edit cover/);
    assert.match(note.message, /TikTok: it waits in your TikTok inbox/);
    const byHand = await share({ ...post, tags: [] });
    assert.match(byHand.notes.at(-1).message, /Instagram: when you post the Reel, tap Edit cover/, 'last, after the "post it in the app" ones');
    const story = await share({ ...post, tags: tags('#story', '#AutoPost') });
    assert.equal(story.byLabel['instagram-standalone:story'].media[0].cover, undefined, 'a Story has no cover');
    assert.doesNotMatch(story.notes.find((n) => n.title.startsWith('🖼️')).message, /Instagram/);
  } finally {
    await editCustom('p1', (m) => { delete m.cover; });
  }
});

test('the Reel and the TikTok each have their own cover, and pictures uploaded stay to pick again on either', async () => {
  const post = { html: '<video src="/content/media/clip.mp4" poster="/content/images/thumb.jpg"></video>', tags: tags('#AutoPost') };
  const thumb = 'https://example.com/content/images/thumb.jpg';
  const mine = 'https://example.com/content/images/2026/12/my-cover.jpg';
  const video = 'https://example.com/content/media/clip.mp4';
  // uploaded for TikTok, then the post's own thumbnail picked for it; Instagram's own is the upload
  await editCustom('p1', (m) => { m.coverUploads = [mine]; m.covers = { instagram: mine, tiktok: thumb }; });
  try {
    const pv = await share(post);
    assert.deepEqual(pv.coverPick, { video: true, chosen: { instagram: mine, tiktok: thumb }, options: [thumb, mine], uploads: [mine] });
    assert.equal(pv.byLabel['instagram-standalone'].media[0].cover, mine);
    assert.equal(pv.byLabel.tiktok.media[0].cover, thumb);
    const html = render(pv);
    const pickedOn = (net) => [...html.matchAll(new RegExp(`data-cover="${net}" value="([^"]*)" checked`, 'g'))].map((m) => m[1]);
    assert.deepEqual(pickedOn('instagram'), [mine], 'Instagram\'s pick on its card only');
    assert.deepEqual(pickedOn('tiktok'), [thumb], 'TikTok\'s on its own');
    assert.equal(html.match(/data-cover="tiktok" value=/g).length, 3, 'first frame, the thumbnail and the upload, on each card');
    // one notification per picture, each naming its network
    const covers = pv.notes.filter((n) => n.title.startsWith('🖼️'));
    assert.deepEqual(covers.map((n) => [n.title, n.attach]), [['🖼️ Instagram cover for "New mix"', mine], ['🖼️ TikTok cover for "New mix"', thumb]]);
    assert.doesNotMatch(covers[0].message, /TikTok/);
    // the same picture for both: one notification, as before
    await editCustom('p1', (m) => { m.covers = { instagram: thumb, tiktok: thumb }; });
    const same = (await share(post)).notes.filter((n) => n.title.startsWith('🖼️'));
    assert.deepEqual(same.map((n) => n.title), ['🖼️ Cover for "New mix"']);
    // only TikTok's picked: Instagram's Reel keeps its first frame
    await editCustom('p1', (m) => { m.covers = { tiktok: thumb }; });
    const one = await share(post);
    assert.equal(one.byLabel['instagram-standalone'].media[0].cover, undefined);
    assert.deepEqual(one.byLabel['instagram-standalone'].media[0], { kind: 'video', url: video, src: video });
  } finally {
    await editCustom('p1', (m) => { delete m.covers; delete m.coverUploads; });
  }
});

test('extra notifications: each sent last with a Copy button, on a full share only', async () => {
  const comment = 'Tracklist:\n00:00 Intro\n03:12 Next one';
  await editCustom('p1', (m) => { m.extras = [{ label: 'YouTube first comment', text: comment }, { label: 'Empty', text: '' }]; });
  try {
    const pv = await share({ html: '<p>Out now.</p>' });
    const x = pv.notes.filter((n) => n.title.startsWith('📋'));
    assert.deepEqual(x.map((n) => n.title), ['📋 YouTube first comment for "New mix"'], 'an empty one isn\'t sent');
    assert.equal(x[0].message, comment);
    assert.deepEqual(x[0].actions, [{ action: 'copy', label: 'Copy', value: comment, clear: false }]);
    assert.equal(pv.notes.at(-1), x[0], 'after the others');
    const html = render(pv);
    assert.match(html, /<h2>Extra notifications<\/h2>/);
    assert.match(html, /value="YouTube first comment"/);
    // shared again with only some networks ticked: already sent the first time
    const again = { draft: true, log: [], entries: [], notes: [] };
    await previewStore.run(again, () => handlePost({ id: 'p1', status: 'published', visibility: 'public', url: 'https://example.com/new-mix/',
      title: 'New mix', html: '<p>Out now.</p>' }, { again: true, only: ['bluesky'] }));
    assert.equal(again.notes.some((n) => n.title.startsWith('📋')), false);
    assert.match(upNextNotes({ channels: [], routing: {}, custom: { extras: [{ label: 'YouTube first comment', text: 'x' }] } }),
      /Extra notifications: YouTube first comment/);
  } finally {
    await editCustom('p1', (m) => { delete m.extras; });
  }
});

test('the featured link and a #campaign- tag', async () => {
  const { byLabel } = await share({
    html: '<p>Full set: <a href="https://soundcloud.com/me/set?si=x">here</a></p>',
    tags: tags('#campaign-summer'),
  });
  assert.equal(byLabel.bluesky.caption, 'Full set: here\n\n🔗 SoundCloud: https://soundcloud.com/me/set\n'
    + 'https://example.com/new-mix/?utm_source=bluesky&utm_medium=social&utm_campaign=summer');
  assert.equal(byLabel.tiktok.caption, 'Full set: here\n\n🔗 Also on SoundCloud + the full post: link in bio');
});

test('#bigdrop with a video: a reminder to add the link-sticker Story', async () => {
  const { byLabel, notes } = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
  assert.equal(byLabel['instagram-standalone:story'].status, 'manual');
  assert.equal(byLabel['instagram-standalone:story'].stickerOn, true);
  assert.equal(byLabel['instagram-standalone:story'].stickerUrl, 'https://example.com/i/new-mix');
  assert.equal(notes.length, 1, 'the Story reminder');
});

test('the link sticker set on the Social preview: its text on the card and in both reminders, turned off, turned on, another link, no link', async () => {
  await editCustom('p1', (m) => { m.sticker = 'LISTEN NOW'; });
  try {
    const { byLabel, notes } = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(byLabel['instagram-standalone:story'].stickerText, 'LISTEN NOW');
    assert.match(notes[0].message, /Sticker text:\nLISTEN NOW/);
    assert.deepEqual(notes[0].actions.map((a) => a.label), ['Copy sticker link', 'Open Instagram', 'Copy sticker text']);
    // #story + #bigdrop by hand: the Story's own notification carries it
    const byHand = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#story') });
    assert.equal(byHand.byLabel['instagram-standalone:story'].stickerText, 'LISTEN NOW');
    const ig = byHand.notes.find((n) => n.title.includes('Instagram'));
    assert.match(ig.message, /Sticker text \("Customize sticker text"\): LISTEN NOW/);
    assert.ok(ig.actions.some((a) => a.label === 'Copy sticker text' && a.value === 'LISTEN NOW'));
    // turned off: a plain Story
    await editCustom('p1', (m) => { m.storyLink = false; });
    const off = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(off.byLabel['instagram-standalone:story'].stickerOn, false);
    assert.doesNotMatch(off.notes[0].message, /sticker/i);
    assert.deepEqual(off.notes[0].actions.map((a) => a.label), ['Open Instagram', 'Open post']);
    // turned on for a #story by hand that isn't a #bigdrop
    await editCustom('p1', (m) => { m.storyLink = true; });
    const on = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story') });
    assert.equal(on.byLabel['instagram-standalone:story'].stickerOn, true);
    const story = on.notes.find((n) => n.title.includes('Instagram'));
    assert.match(story.message, /🔗 Add a link sticker to it → https:\/\/example.com\/i\/new-mix/);
    // a link typed on the Social preview: as typed elsewhere, tagged for Instagram on the site
    await editCustom('p1', (m) => { m.storyLink = true; m.stickerLink = 'https://shop.example.org/merch'; });
    const other = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(other.byLabel['instagram-standalone:story'].stickerUrl, 'https://shop.example.org/merch');
    assert.equal(other.byLabel['instagram-standalone:story'].stickerAuto, 'https://example.com/i/new-mix');
    assert.match(other.notes[0].message, /Sticker link:\nhttps:\/\/shop.example.org\/merch/);
    assert.equal(other.notes[0].actions[0].value, 'https://shop.example.org/merch');
    await editCustom('p1', (m) => { m.stickerLink = 'https://example.com/tickets/'; });
    const site = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story') });
    assert.equal(site.byLabel['instagram-standalone:story'].stickerUrl, 'https://example.com/i/tickets');
    assert.ok(site.notes.find((n) => n.title.includes('Instagram')).actions.some((a) => a.value === 'https://example.com/i/tickets'));
    // the Story's link list offers what the Listen link does (the post's links) and the post, picked apart from it
    const links = '<p><a href="https://soundcloud.com/dj/riot">SoundCloud</a> <a href="https://www.youtube.com/watch?v=abc123">YT</a></p><video src="/v.mp4"></video>';
    await editCustom('p1', (m) => { m.listen = 'https://www.youtube.com/watch?v=abc123'; m.stickerLink = 'https://soundcloud.com/dj/riot'; });
    const apart = await share({ html: links, tags: tags('#story') });
    assert.equal(apart.byLabel['instagram-standalone:story'].stickerUrl, 'https://soundcloud.com/dj/riot');
    assert.equal(apart.listen.chosen, 'https://www.youtube.com/watch?v=abc123', 'the Listen link keeps its own pick');
    const list = /<select id="sticker-link"[^>]*>([^]*?)<\/select>/.exec(render(apart))[1];
    assert.match(list, /<option value="https:\/\/soundcloud.com\/dj\/riot" selected>SoundCloud: https:\/\/soundcloud.com\/dj\/riot</);
    assert.match(list, /<option value="https:\/\/www.youtube.com\/watch\?v=abc123">YouTube: /);
    assert.match(list, /<option value="https:\/\/example.com\/new-mix\/">The post: https:\/\/example.com\/new-mix\/</);
    assert.doesNotMatch(list, /value="other" selected/);
    await editCustom('p1', (m) => { m.stickerLink = 'https://example.com/new-mix/'; });
    const post = await share({ html: links, tags: tags('#story') });
    assert.equal(post.byLabel['instagram-standalone:story'].stickerUrl, 'https://example.com/i/new-mix', 'the post, tagged for Instagram');
    await editCustom('p1', (m) => { delete m.listen; });
    // no link: a sticker of text only, both reminders without a link
    await editCustom('p1', (m) => { m.stickerLink = 'none'; });
    const plain = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(plain.byLabel['instagram-standalone:story'].stickerOn, true);
    assert.equal(plain.byLabel['instagram-standalone:story'].stickerUrl, null);
    assert.doesNotMatch(plain.notes[0].message, /Sticker link|Link sticker/);
    assert.match(plain.notes[0].message, /add its text with Aa[^]*Sticker text:\nLISTEN NOW/);
    assert.deepEqual(plain.notes[0].actions.map((a) => a.label), ['Copy sticker text', 'Open Instagram', 'Open post']);
    const plainStory = (await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story') })).notes.find((n) => n.title.includes('Instagram'));
    assert.match(plainStory.message, /🔗 Add its text with Aa: LISTEN NOW/);
    assert.deepEqual(plainStory.actions.map((a) => a.label), ['Open Instagram', 'Copy sticker text']);
    // no link and no text: nothing to add
    await editCustom('p1', (m) => { delete m.sticker; });
    const empty = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(empty.byLabel['instagram-standalone:story'].stickerOn, false);
    assert.doesNotMatch(empty.notes[0].message, /sticker/i);
  } finally {
    await editCustom('p1', (m) => { delete m.sticker; delete m.storyLink; delete m.stickerLink; });
  }
});

test('the Story caption set on the Social preview: in the reminders for a Story by hand, not on one Postiz posts', async () => {
  await editCustom('p1', (m) => { m.storyCaption = 'Out now, link in bio'; });
  try {
    // #story by hand: on the card and in its reminder, to copy
    const byHand = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story') });
    assert.equal(byHand.byLabel['instagram-standalone:story'].caption, 'Out now, link in bio');
    const card = render(byHand);
    assert.match(card, /Caption: "<span data-story-cap-line>Out now, link in bio<\/span>"/, 'the card shows it (it said "No caption")');
    assert.match(card, /data-story-cap-over>Out now, link in bio</, 'on the Story, as you\'d add it');
    const ig = byHand.notes.find((n) => n.title.includes('Instagram'));
    assert.match(ig.message, /Paste its caption in Add a caption[^]*Caption:\nOut now, link in bio/);
    assert.ok(ig.actions.some((a) => a.label === 'Copy caption' && a.value === 'Out now, link in bio'));
    // #bigdrop's own Story reminder: the sticker's buttons first, then the caption's
    const big = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(big.byLabel['instagram-standalone:story'].caption, 'Out now, link in bio');
    assert.match(big.notes[0].message, /Caption:\nOut now, link in bio/);
    assert.deepEqual(big.notes[0].actions.map((a) => a.label), ['Copy sticker link', 'Copy caption', 'Open Instagram']);
    // a Story Postiz posts (#story #autopost): Instagram's API takes no text with it
    const auto = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story', '#autopost') });
    assert.equal(auto.byLabel['instagram-standalone:story'].status, 'auto');
    assert.equal(auto.byLabel['instagram-standalone:story'].caption, '');
    assert.match(render(auto), /No caption\./);
    // the feed posts keep their own captions
    assert.equal(auto.byLabel.bluesky.caption, 'New mix\n\nhttps://example.com/b/new-mix');
  } finally {
    await editCustom('p1', (m) => { delete m.storyCaption; });
  }
});

test('#story by hand without #bigdrop: no link sticker unless turned on', async () => {
  const { byLabel, notes } = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story') });
  assert.equal(byLabel['instagram-standalone:story'].stickerOn, false);
  assert.equal(byLabel['instagram-standalone:story'].stickerUrl, 'https://example.com/i/new-mix');
  assert.doesNotMatch(notes.find((n) => n.title.includes('Instagram')).message, /link sticker/);
});

test('posts that aren\'t shared', async () => {
  for (const [why, post] of [['#nosocial', { tags: tags('#nosocial') }], ['members only', { visibility: 'members' }],
    ['no title', { title: '' }]]) {
    const { entries, log } = await share({ html: '<p>Hi</p>', ...post });
    assert.equal(entries.length, 0, why);
    assert.match(log.join('\n'), /skip:/, why);
  }
});

test('musicRouting: Instagram and TikTok post themselves only when a tag says so (IG_TIKTOK_MODE=manual)', () => {
  assert.deepEqual(musicRouting([], 'video', false), { auto: false, why: 'the IG_TIKTOK_MODE setting' });
  assert.deepEqual(musicRouting(['#autopost'], 'image', false), { auto: true, why: '#autopost' });
  assert.deepEqual(musicRouting(['#autopost', '#manualpost'], 'video', false), { auto: false, why: '#manualpost' });
});

test('the Instagram Story at a time of its own: Postiz schedules one it posts, a reminder for one by hand comes then', async () => {
  const at = Date.now() + 5 * 3_600_000;
  await editCustom('p1', (m) => { m.storyAt = new Date(at).toISOString(); });
  try {
    // #story posted by Postiz: scheduled for then, the rest now
    const auto = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story', '#autopost') });
    assert.equal(auto.byLabel['instagram-standalone:story'].storyAt, new Date(at).toISOString());
    const log = auto.log.join('\n');
    assert.match(log, new RegExp(`"type": "schedule",\\s*"date": "${new Date(at).toISOString()}"`));
    assert.match(log, /"type": "now"/, 'the other networks go now');
    // #bigdrop: its Story reminder comes then, saying so
    const big = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(big.notes[0].at, at);
    assert.match(big.notes[0].message, /^⏰ The time you set for it: /);
    // #story by hand: its notification comes then
    const byHand = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#story') });
    assert.equal(byHand.notes.find((n) => n.title.includes('Instagram')).at, at);
    assert.equal(byHand.notes.find((n) => n.title.includes('TikTok')).at, undefined);
    // a time gone by: with the post
    await editCustom('p1', (m) => { m.storyAt = new Date(Date.now() - 3_600_000).toISOString(); });
    const late = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost') });
    assert.equal(late.byLabel['instagram-standalone:story'].storyLate, true);
    assert.equal(late.notes[0].at, undefined);
    // nothing set: the card shows the post's own time in Ghost (a scheduled post's), and it goes with the post
    await editCustom('p1', (m) => { delete m.storyAt; });
    const when = new Date(Date.now() + 86_400_000).toISOString();
    const sched = await share({ html: '<video src="/v.mp4"></video>', tags: tags('#bigdrop', '#autopost'), status: 'scheduled', published_at: when });
    assert.equal(sched.byLabel['instagram-standalone:story'].postAt, when);
    assert.equal(sched.byLabel['instagram-standalone:story'].storyAt, '');
    assert.equal(sched.notes[0].at, undefined);
  } finally {
    await editCustom('p1', (m) => { delete m.storyAt; });
  }
});

test('Up next\'s notes: one per line, a short link, the Story time in the site\'s own zone, networks by name', () => {
  const notes = upNextNotes({ channels: CHANNELS.slice(0, 3), routing: { auto: false, why: 'the IG_TIKTOK_MODE setting' },
    campaign: 'summer', custom: { bluesky: 'x', tiktok: 'y', stickerLink: 'https://www.youtube.com/watch?v=s4j55YBSmD0',
      sticker: 'Cozy', storyAt: '2026-11-08T23:00:00.000Z', storyCaption: 'z' } }).split('\n');
  assert.deepEqual(notes.slice(0, 3), ['• Instagram/TikTok: you post in the app (the IG_TIKTOK_MODE setting)',
    '• Campaign: summer', '• Own text for Bluesky, TikTok']);
  assert.equal(notes[3], '• Sticker link: youtube.com/watch?v=s4j55YBSmD0', 'the whole link, less https://www.');
  assert.equal(notes[4], '• Sticker text: "Cozy"');
  assert.match(notes[5], /^• Instagram Story: Sun 8 Nov, \d\d:00$/, 'a day and time, not an ISO string');
  assert.equal(notes[6], '• Story caption set');
  assert.equal(upNextNotes({ channels: CHANNELS.slice(0, 2), routing: {}, custom: {} }), '', 'nothing to say: empty');
});
