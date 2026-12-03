// share/media.mjs: the photos and video a post shares: photos made to fit each platform (ffmpeg: type, size, Instagram's
// crop), the video made to fit every network (VIDEO_RULES) and the audio clip ("audiogram") made from an audio card.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { STATE_FILE, PREVIEW_DIR, DRAFT_BASE, CLIP_SECONDS, CLIP_DEFAULT_START, SKIP_TAG, SHARE_VIDEO, VIDEO_PREP_MINUTES, DRAFT_PREVIEWS, previewStore, log,
  isDry, GHOST_API_URL } from '../config.mjs';
import { uploadFile, ghostAdmin, ghostSiteOrigin } from '../services.mjs';
import { busy } from '../activity.mjs';
import { findAudio, findAudioThumb, clipFromTags, findVideo } from './content.mjs';

// A photo Postiz won't take as it is (it refused its address, e.g. an extension like .HEIC, or it can't
// post the type, e.g. AVIF): made a JPEG here and uploaded. Previews just say it would be.
export async function uploadAsJpeg(src, ctx, i) {
  if (isDry()) { log(`  image ${i + 1} would be made a JPEG for Postiz`); return { id: 'dry-run', path: src, src }; }
  const file = path.join(ctx.dir(), `upload-${i + 1}.jpg`);
  const from = await readFrom(src);
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...from.input, '-i', from.src, '-frames:v', '1', '-q:v', '2', file], 60_000);
  const up = await uploadFile(file, `photo-${i + 1}.jpg`, 'image/jpeg');
  log(`  image ${i + 1}: made a JPEG (${pathOf(src).split('/').pop()}) -> ${up.path}`);
  return { ...up, src };
}

function run(cmd, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} timed out`)); }, timeoutMs);
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${cmd} exited ${code}: ${err.split('\n').filter(Boolean).slice(-3).join(' | ')}`));
    });
  });
}

async function audioDuration(url) {
  try {
    const { src, input } = await readFrom(url);
    const out = await run('ffprobe', ['-v', 'error', ...input, '-show_entries', 'format=duration', '-of', 'csv=p=0', src], 60_000);
    const d = parseFloat(out);
    return Number.isFinite(d) ? d : null;
  } catch { return null; }
}

// The artwork as a local file (looping a remote image makes ffmpeg re-fetch it every frame)
async function downloadArtwork(imageUrl, dir) {
  const { src, input } = await readFrom(imageUrl);
  const res = await fetch(src, { headers: input.length ? { 'X-Forwarded-Proto': 'https' } : {}, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`artwork download failed: ${res.status}`);
  const file = path.join(dir, 'art' + (path.extname(new URL(imageUrl).pathname) || '.img'));
  await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

// Width and height as shown (a photo stored sideways with a rotation tag counts as turned, as it does
// for browsers and for ffmpeg's crop). A JPEG's EXIF orientation shows up on its frame, not its stream.
async function imageSize(url) {
  try {
    const { src, input } = await readFrom(url);
    const out = JSON.parse(await run('ffprobe', ['-v', 'error', ...input, '-select_streams', 'v:0', '-read_intervals', '%+#1',
      '-show_entries', 'frame=width,height:frame_side_data=rotation', '-of', 'json', src], 60_000)).frames?.[0];
    if (!out?.width) return null;
    const turned = Math.abs(out.side_data_list?.find((d) => 'rotation' in d)?.rotation || 0) % 180 === 90;
    return turned ? { w: out.height, h: out.width } : { w: out.width, h: out.height };
  } catch { return null; }
}

// What each platform takes, per its API docs. Postiz passes image addresses straight through (it only
// shrinks Bluesky's to fit), so a photo it can't use gets the whole post for that channel refused:
// - Postiz itself posts only .png .jpg .jpeg .gif .webp (it uploads AVIF/BMP/TIFF, but won't post them)
// - Instagram (Meta): JPEG only, at most 1440 wide and 8 MB; a feed post in one shape, 4:5 to 1.91:1
// - Threads (Meta): JPEG or PNG (it scales the width itself)
// - TikTok: JPEG or WebP, and Postiz refuses a photo whose shorter side is over 1080
export const POSTABLE = /\.(png|jpe?g|gif|webp)$/i;
export const IMAGE_RULES = {
  instagram: { name: 'instagram', types: /\.jpe?g$/i, maxWidth: 1440 },
  threads: { name: 'threads', types: /\.(jpe?g|png)$/i },
  tiktok: { name: 'tiktok', types: /\.(jpe?g|webp)$/i, maxShort: 1080 },
};
export const pathOf = (u) => String(u || '').split('?')[0];
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// Makes each photo fit a platform's rules: the ones that don't are turned into a JPEG with ffmpeg
// (cropped and/or scaled down as needed) and uploaded; the rest are sent as they are. With
// shape 'first' (Instagram's feed) every photo is cropped to the first one's shape, kept between
// 4:5 and 1.91:1, where it was placed on the Social preview (frames), else centred, so the post
// matches the preview. ctx is shared by one post's platforms, so each photo is measured once and the
// same conversion is made once. Previews skip all this (they show Instagram's crop with CSS).
export async function fitImages(list, rules, ctx, { shape = null, frames = {} } = {}) {
  if (isDry() || !list.length) return list;
  const sizeOf = (src) => {
    if (!ctx.sizes.has(src)) ctx.sizes.set(src, imageSize(src));
    return ctx.sizes.get(src);
  };
  const dims = await Promise.all(list.map((m) => sizeOf(m.src)));
  const ratio = shape === 'first' && dims[0] ? Math.min(1.91, Math.max(0.8, dims[0].w / dims[0].h)) : null;
  const out = await Promise.all(list.map(async (m, i) => {
    const d = dims[i];
    const typeOk = rules.types.test(pathOf(m.path));
    let crop = null;
    if (ratio && d && Math.abs(d.w / d.h - ratio) >= 0.01) {
      const [fx, fy] = (frames[m.src] || [50, 50]).map((v) => v / 100);
      const w = d.w / d.h > ratio ? Math.round(d.h * ratio) : d.w;
      const h = d.w / d.h > ratio ? d.h : Math.round(d.w / ratio);
      crop = { w, h, x: Math.round((d.w - w) * fx), y: Math.round((d.h - h) * fy), placed: !!frames[m.src] };
    }
    const w0 = crop ? crop.w : d?.w;
    const h0 = crop ? crop.h : d?.h;
    const factor = d ? Math.min(1, rules.maxWidth ? rules.maxWidth / w0 : 1, rules.maxShort ? rules.maxShort / Math.min(w0, h0) : 1) : 1;
    const scale = factor < 1 ? { w: even(w0 * factor), h: even(h0 * factor) } : null;
    if (typeOk && !crop && !scale) return m;
    const key = JSON.stringify([m.src, crop, scale]);
    if (!ctx.made.has(key)) {
      ctx.made.set(key, (async () => {
        const file = path.join(ctx.dir(), `photo-${ctx.made.size}.jpg`);
        const from = await readFrom(m.src);
        const vf = [crop && `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`, scale && `scale=${scale.w}:${scale.h}`].filter(Boolean);
        await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...from.input, '-i', from.src, ...(vf.length ? ['-vf', vf.join(',')] : []),
          '-frames:v', '1', '-q:v', '2', file], 60_000);
        return uploadFile(file, `${rules.name}-${i + 1}.jpg`, 'image/jpeg');
      })());
    }
    try {
      const up = await ctx.made.get(key);
      const what = [crop && `cropped to ${crop.w}x${crop.h} at ${crop.x},${crop.y} (${crop.placed ? 'as you placed it' : 'centred'})`,
        scale && `scaled to ${scale.w}x${scale.h}`, !typeOk && 'made a JPEG'].filter(Boolean).join(', ');
      log(`  ${rules.name}: photo ${i + 1} ${what}`);
      return { ...up, src: m.src };
    } catch (e) {
      log(`  WARNING: ${rules.name}: couldn't fit photo ${i + 1} (${e.message}), so it's left out`);
      return null;
    }
  }));
  return out.filter(Boolean);
}
// A temporary folder for one post's converted photos, made when first needed
export function fitContext() {
  let dir = null;
  return {
    sizes: new Map(), made: new Map(),
    dir: () => dir || (dir = mkdtempSync(path.join(os.tmpdir(), 'photos-'))),
    done: () => dir && fs.rm(dir, { recursive: true, force: true }),
  };
}

// What a video must be for every network to take it, the strictest of them (Postiz sends the file as it is, and a
// network that can't use it fails the post after the upload, Threads with only "UNKNOWN"): Threads at most 1920 on
// the long side and 23-60 fps; H.264 in 8-bit 4:2:0 (Meta and TikTok say HEVC too, but Threads failed a 1080p HEVC
// copy with only "UNKNOWN": ffmpeg tags copied HEVC hev1, not a phone's hvc1), AAC audio at up to 48 kHz; and only one
// video and one audio track (a camera's data tracks, or a second picture, get it refused too).
export const VIDEO_RULES = { codecs: ['h264'], pixFmts: ['yuv420p', 'yuvj420p'], maxSide: 1920, maxFps: 60,
  audio: ['aac'], maxRate: 48000 };
const fps = (r) => { const [a, b] = String(r || '').split('/').map(Number); return b ? a / b : a || 0; };

// What a video (ffprobe's JSON: streams, format) needs changing to fit VIDEO_RULES: { video: reasons, audio: reasons,
// extra: the tracks to drop, v, a: the tracks kept }, or null when it goes as it is (or can't be read)
export function videoFixes(info) {
  const streams = info?.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v) return null;
  const a = streams.find((s) => s.codec_type === 'audio');
  const R = VIDEO_RULES;
  const video = [
    !R.codecs.includes(v.codec_name) && `${String(v.codec_name).toUpperCase()} video`,
    Math.max(v.width, v.height) > R.maxSide && `${v.width}x${v.height}`,
    fps(v.r_frame_rate) > R.maxFps + 0.5 && `${Math.round(fps(v.r_frame_rate))} fps`,
    v.pix_fmt && !R.pixFmts.includes(v.pix_fmt) && v.pix_fmt,
  ].filter(Boolean);
  const audio = !a ? [] : [
    !R.audio.includes(a.codec_name) && `${String(a.codec_name).toUpperCase()} audio`,
    Number(a.sample_rate) > R.maxRate && `${Number(a.sample_rate) / 1000} kHz`,
  ].filter(Boolean);
  const extra = streams.filter((s) => s !== v && s !== a);
  if (!video.length && !audio.length && !extra.length) return null;
  return { video, audio, extra, v, a };
}

// The ffmpeg arguments that make the fixed copy: only what breaks a rule is re-encoded (1080p-ish H.264 at CRF 20,
// AAC 256k), the rest copied; the picture fitted inside maxSide x maxSide after the camera's rotation
export function videoArgs(src, fix, file, input = []) {
  const R = VIDEO_RULES;
  const vf = [Math.max(fix.v.width, fix.v.height) > R.maxSide
    && `scale=${R.maxSide}:${R.maxSide}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
    fps(fix.v.r_frame_rate) > R.maxFps + 0.5 && `fps=${R.maxFps}`].filter(Boolean);
  return ['-hide_banner', '-loglevel', 'error', '-y', ...input, '-i', src, '-map', `0:${fix.v.index}`,
    ...(fix.a ? ['-map', `0:${fix.a.index}`] : []),
    ...(fix.video.length ? [...(vf.length ? ['-vf', vf.join(',')] : []), '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
      '-pix_fmt', 'yuv420p'] : ['-c:v', 'copy']),
    ...(!fix.a ? [] : fix.audio.length ? ['-c:a', 'aac', '-b:a', '256k', '-ar', String(R.maxRate)] : ['-c:a', 'copy']),
    '-map_metadata', '-1', '-movflags', '+faststart', file];
}

// A file on the site itself (a video, the audio card's audio, a photo, artwork) is read from Ghost directly
// (GHOST_API_URL, over the stack's own network), not at its public address: through the CDN, a video it hadn't cached came only once the CDN had fetched the whole file from the
// site (user saw a draft's Social preview wait out ffprobe's 2 minutes, again on each load, 2026-12-03). The answer:
// the address to read and ffmpeg's input options for it (X-Forwarded-Proto, so Ghost doesn't redirect to https).
async function readFrom(url) {
  try {
    const u = new URL(url);
    if (GHOST_API_URL && u.pathname.startsWith('/content/') && u.origin === await ghostSiteOrigin()) {
      return { src: `${GHOST_API_URL}${u.pathname}${u.search}`, input: ['-headers', 'X-Forwarded-Proto: https\r\n'] };
    }
  } catch { /* not an address, or Ghost's site address unknown: as it is */ }
  return { src: url, input: [] };
}

// ffprobe's view of a video; tests swap probe for a made-up answer (their videos aren't real)
export const videoTools = {
  probe: async (url) => {
    const { src, input } = await readFrom(url);
    return JSON.parse(await run('ffprobe', ['-v', 'error', ...input, '-show_entries',
      'stream=index,codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate:stream_disposition=attached_pic',
      '-of', 'json', src], 2 * 60_000));
  },
  probeWaitMs: 5000, // how long a draft's Social preview waits for a video's first read before drawing without it ('checking')
};

// Videos made ahead (user asked: the copy made while the post is a draft, not when it's shared, 2026-12-03): a draft's
// or scheduled post's video that breaks a rule is made to fit in the background, one at a time (startVideoPrep's
// check of Ghost's drafts and scheduled posts every VIDEO_PREP_MINUTES, or its Social preview being opened), into
// data/videos/ (<key>.mp4 + <key>.json), keyed by the video's address (Ghost gives every upload its own). The share
// uploads that copy instead of making it again (waiting for one still being made), then removes it; a copy no share
// used goes VIDEO_KEEP_DAYS after the last check that still wanted it.
export const VIDEO_DIR = path.join(path.dirname(STATE_FILE), 'videos');
const VIDEO_KEEP_DAYS = 7;
const videoKey = (url) => crypto.createHash('sha256').update(pathOf(url)).digest('hex').slice(0, 32);
const fitting = new Set(); // addresses the background check found fit as they are, so it reads each once
const making = new Map(); // key -> promise of the made copy's file (null: it failed)
const failed = new Set(); // keys whose copy failed: made at share time instead (tried again after a restart)
let videoQueue = Promise.resolve(); // one ffmpeg at a time

const fixedText = (fix) => [...fix.video, ...fix.audio, fix.extra.length && `${fix.extra.length} extra track${fix.extra.length > 1 ? 's' : ''}`]
  .filter(Boolean).join(', ') + ' -> ' + ([fix.video.length && 'H.264 at most 1920', fix.audio.length && 'AAC'].filter(Boolean).join(', ')
  || 'one video and one audio track');

// The copy made ahead, when it's there: its file
async function madeCopy(key) {
  const file = path.join(VIDEO_DIR, `${key}.mp4`);
  try { await fs.access(path.join(VIDEO_DIR, `${key}.json`)); await fs.access(file); return file; } catch { return null; }
}

// Make the copy into data/videos/ (queued behind any other): its file, or null when ffmpeg failed. While ffmpeg runs
// it shows in the pages' corner popover (activity.mjs), named by the post's title when it's known.
function makeCopy(url, fix, key, { title, uuid } = {}) {
  if (making.has(key)) return making.get(key);
  const job = videoQueue.then(async () => {
    const done = await madeCopy(key);
    if (done) return done;
    await fs.mkdir(VIDEO_DIR, { recursive: true });
    const part = path.join(VIDEO_DIR, `${key}.part.mp4`);
    const t0 = Date.now();
    const what = title ? `the video of "${title}"` : `a video (${url.split('/').pop()})`;
    const finish = busy('video', `Making ${what} fit every network`, { uuid });
    try {
      const { src, input } = await readFrom(url);
      await run('ffmpeg', videoArgs(src, fix, part, input), 30 * 60_000);
      const file = path.join(VIDEO_DIR, `${key}.mp4`);
      await fs.rename(part, file);
      const size = (await fs.stat(file)).size;
      await fs.writeFile(path.join(VIDEO_DIR, `${key}.json`), JSON.stringify({ url, fixed: fixedText(fix), size, at: new Date().toISOString() }));
      log(`video made to fit every network in ${((Date.now() - t0) / 1000).toFixed(0)}s (${url.split('/').pop()}: ${fixedText(fix)}; ${(size / 1048576).toFixed(1)} MB)`);
      finish({ text: `Made ${what} fit every network` });
      return file;
    } catch (e) {
      await fs.rm(part, { force: true });
      failed.add(key);
      finish({ ok: false, text: `Couldn't make ${what} fit ahead (it's made when shared)`, note: e.message });
      log(`WARNING: couldn't make ${url.split('/').pop()} fit every network ahead (${e.message.slice(0, 200)}); it's tried again when it's shared`);
      return null;
    } finally { making.delete(key); }
  });
  making.set(key, job);
  videoQueue = job.catch(() => {});
  return job;
}

// Start making a video's copy in the background (fix: what videoFixes said needs changing): 'ready', 'making' or 'failed'
async function startCopy(url, fix, about) {
  const key = videoKey(url);
  if (await madeCopy(key)) {
    // still wanted (a draft or scheduled post has it), so not one cleanVideos removes
    const now = new Date();
    for (const f of [`${key}.mp4`, `${key}.json`]) await fs.utimes(path.join(VIDEO_DIR, f), now, now).catch(() => {});
    return 'ready';
  }
  if (making.has(key)) return 'making';
  if (failed.has(key)) return 'failed';
  makeCopy(url, fix, key, about);
  return 'making';
}

// The background check of one video: 'fits', or startCopy's answer (about: { title, uuid } of its post, for the popover)
export async function prepareVideo(url, about) {
  if (fitting.has(url)) return 'fits';
  const fix = videoFixes(await probeOnce(url, about));
  if (!fix) {
    fitting.add(url);
    if (fitting.size > 500) fitting.delete(fitting.values().next().value);
    return 'fits';
  }
  return startCopy(url, fix, about);
}

// ffprobe's view, read once per video (Ghost gives every upload its own address, so it doesn't change): a Social
// preview re-rendered for each pick didn't wait for it again. (Kept per probe, so a test's own made-up answer counts.)
// One read at a time per video: a load while it's being read shares it. It shows in the pages' corner popover (about:
// { title, uuid } of its post), and once done ("Read …": a Social preview that said it's being read can be reloaded).
const probed = new Map(); // url -> { probe, info }
const probing = new Map(); // url -> the read under way
function probeOnce(url, about = {}) {
  const hit = probed.get(url);
  if (hit?.probe === videoTools.probe) return Promise.resolve(hit.info);
  if (probing.has(url)) return probing.get(url);
  const probe = videoTools.probe;
  const what = about.title ? `the video of "${about.title}"` : `a video (${String(url).split('/').pop()})`;
  const finish = busy('video', `Reading ${what} (ffprobe)`, { uuid: about.uuid });
  const job = probe(url).then((info) => {
    finish({ text: `Read ${what}` });
    probed.delete(url);
    probed.set(url, { probe, info });
    if (probed.size > 200) probed.delete(probed.keys().next().value);
    return info;
  }, (e) => { finish({ ok: false, text: `Couldn't read ${what}`, note: e.message }); throw e; })
    .finally(() => probing.delete(url));
  probing.set(url, job);
  return job;
}
const CHECKING = Symbol('checking');

// The video every network gets: Ghost's own when it fits VIDEO_RULES (null: upload it as it is), else the copy made
// ahead (or made now) and uploaded ({ id, path, src, fixed: what was changed }). The draft Social preview only starts
// the copy in the background and says how it's doing (`state`); a DRY_RUN preview uploads it, to play.
export async function fitVideo(url, slug = 'video', about = {}) {
  const store = previewStore.getStore();
  const draft = store?.draft && { title: store.post?.title, uuid: store.post?.uuid };
  let info;
  try {
    // a draft's preview doesn't wait long for it: the page says it's being checked (and isn't cached) until it's read
    const read = probeOnce(url, draft || about);
    info = draft ? await Promise.race([read, new Promise((ok) => setTimeout(ok, videoTools.probeWaitMs, CHECKING).unref())]) : await read;
  } catch (e) {
    log(`  couldn't read the video (${e.message.slice(0, 160)}), so it goes as it is`);
    return null;
  }
  if (info === CHECKING) {
    log('  video still being read (ffprobe): whether it needs making to fit shows once it is');
    return { id: 'dry-run', path: url, src: url, state: 'checking' };
  }
  const fix = videoFixes(info);
  if (!fix) return null;
  const fixed = fixedText(fix);
  const key = videoKey(url);
  if (draft) {
    // made ahead, in the background (VIDEO_PREP_MINUTES=0: only when it's shared, so the preview just says so)
    const state = VIDEO_PREP_MINUTES > 0 ? await startCopy(url, fix, draft) : undefined;
    log(`  video ${state === 'ready' ? 'made' : state === 'making' ? 'being made' : 'would be made'} to fit every network (${fixed})`);
    return { id: 'dry-run', path: url, src: url, fixed, ...(state && { state }) };
  }
  const ahead = !!(making.has(key) || await madeCopy(key));
  if (ahead) log(`  video ${making.has(key) ? 'still being made: waiting for it' : 'made ahead'} (${fixed})`);
  failed.delete(key);
  const file = await makeCopy(url, fix, key, about);
  if (!file) throw new Error('ffmpeg failed');
  const name = `${String(slug).replace(/[^a-z0-9-]/gi, '').slice(0, 60) || 'video'}.mp4`;
  const up = await uploadFile(file, name, 'video/mp4');
  if (!isDry()) await removeCopy(key);
  return { ...up, src: url, fixed };
}

async function removeCopy(key) {
  for (const f of [`${key}.mp4`, `${key}.json`]) await fs.rm(path.join(VIDEO_DIR, f), { force: true });
}

// Copies no share used after VIDEO_KEEP_DAYS, and half-made ones left by a restart
export async function cleanVideos(now = Date.now()) {
  let names;
  try { names = await fs.readdir(VIDEO_DIR); } catch { return; }
  for (const n of names) {
    const key = n.split('.')[0];
    if (making.has(key)) continue;
    const st = await fs.stat(path.join(VIDEO_DIR, n)).catch(() => null);
    if (n.includes('.part.') || (st && now - st.mtimeMs > VIDEO_KEEP_DAYS * 86_400_000)) await fs.rm(path.join(VIDEO_DIR, n), { force: true });
  }
}

// The background check: every draft and scheduled post's video (but #nosocial ones) made to fit ahead
export async function prepareVideos(list) {
  const posts = list || (await ghostAdmin(`/posts/?${new URLSearchParams({ filter: 'status:[draft,scheduled]', order: 'updated_at desc',
    formats: 'html', include: 'tags', limit: '30' })}`)).posts || [];
  for (const p of posts) {
    if ((p.tags || []).some((t) => (t.name || '').toLowerCase() === SKIP_TAG)) continue;
    const url = findVideo(p.html, p.url || 'https://localhost/');
    if (!url) continue;
    try { await prepareVideo(url, { title: p.title, uuid: p.uuid }); } catch (e) { log(`WARNING: couldn't read the video of "${p.title}" (${e.message.slice(0, 160)})`); }
  }
}

export function startVideoPrep() {
  if (!SHARE_VIDEO || !DRAFT_PREVIEWS || !(VIDEO_PREP_MINUTES > 0)) return; // reading drafts needs the Admin API key
  const tick = () => cleanVideos().then(() => prepareVideos())
    .catch((e) => log(`WARNING: making videos ahead: ${e.message.slice(0, 200)}`));
  setTimeout(tick, 30_000).unref();
  setInterval(tick, VIDEO_PREP_MINUTES * 60_000).unref();
}

// Render a 1080x1920 MP4 in dir: blurred artwork background, artwork in the middle, live waveform below.
async function renderAudiogram({ audioUrl, imgFile, dir, start, length }) {
  const out = path.join(dir, 'clip.mp4');
  const fadeOut = Math.max(0, length - 1.5);
  // 1) the static part (blurred background + centred artwork) is rendered once as a still
  const baseFile = path.join(dir, 'base.png');
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', imgFile,
    '-filter_complex',
    '[0:v]split=2[a][b];' +
    '[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:4,eq=brightness=-0.18[bg];' +
    '[b]scale=900:900:force_original_aspect_ratio=decrease[art];' +
    '[bg][art]overlay=(W-w)/2:(H-h)/2-160,' +
    'drawbox=x=40:y=1390:w=1000:h=260:color=black@0.35:t=fill',
    '-frames:v', '1', baseFile,
  ], 60_000);
  // 2) animate only the waveform over the still, with the audio snippet
  const filter = [
    `[1:a]afade=t=in:d=1,afade=t=out:st=${fadeOut}:d=1.5,asplit=2[aout][awave]`,
    '[awave]showwaves=s=960x200:mode=cline:scale=sqrt:rate=30:colors=white@0.95,format=rgba[wave]',
    '[0:v][wave]overlay=(W-w)/2:H-h-300:format=auto,format=yuv420p[v]',
  ].join(';');
  const audio = await readFrom(audioUrl);
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-loop', '1', '-framerate', '30', '-i', baseFile,
    '-ss', String(start), '-t', String(length), ...audio.input, '-i', audio.src,
    '-filter_complex', filter,
    '-map', '[v]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '23', '-r', '30', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '44100',
    '-t', String(length), '-shortest', '-movflags', '+faststart',
    out,
  ];
  await run('ffmpeg', args, 5 * 60_000);
  return out;
}

// Draft previews: clips by what they're made from, so editing the post's text (Ghost autosaves, which
// changes updated_at) doesn't render the same clip again. Newest last; the oldest files are removed.
const clipCache = new Map();
const CLIP_CACHE_SIZE = 10;

export async function makeAudiogram(post, url, tagNames, { maxLength = 90 } = {}) {
  const audioUrl = findAudio(post.html, url);
  if (!audioUrl) return null;
  const imageUrl = post.feature_image || findAudioThumb(post.html, url);
  if (!imageUrl) { log('  found audio but no artwork (feature image or audio card thumbnail) - skipping audiogram'); return null; }

  const fromTag = clipFromTags(tagNames);
  const memo = previewStore.getStore()?.draft
    ? JSON.stringify([audioUrl, imageUrl, fromTag, maxLength, CLIP_SECONDS, CLIP_DEFAULT_START]) : null;
  const hit = memo && clipCache.get(memo);
  if (hit && await fs.stat(hit.file).then(() => true, () => false)) {
    clipCache.delete(memo); clipCache.set(memo, hit);
    log('  audio clip: unchanged since the last preview');
    return hit.result;
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'audiogram-'));
  try {
    // fetch the artwork while ffprobe reads the audio's length
    const artwork = downloadArtwork(imageUrl, dir);
    artwork.catch(() => {}); // awaited below; this only stops an early failure being reported as unhandled
    const clip = await clipRange(audioUrl, fromTag, maxLength);
    const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    log(`  rendering audiogram: ${fmt(clip.start)}-${fmt(clip.start + clip.length)}${fromTag ? ' (from tag)' : ''} of ${audioUrl.split('/').pop()}`);
    const t0 = Date.now();
    const file = await renderAudiogram({ audioUrl, imgFile: await artwork, dir, ...clip });
    const size = (await fs.stat(file)).size;
    log(`  audiogram ready in ${((Date.now() - t0) / 1000).toFixed(1)}s (${(size / 1048576).toFixed(1)} MB)`);
    await fs.copyFile(file, path.join(path.dirname(STATE_FILE), 'audiogram-latest.mp4')).catch(() => {});
    const slug = (post.slug || 'clip').replace(/[^a-z0-9-]/gi, '').slice(0, 60) || 'clip';
    const result = await uploadFile(file, `${slug}-clip.mp4`, 'video/mp4');
    if (memo) {
      clipCache.set(memo, { result, file: path.join(PREVIEW_DIR, result.path.slice(DRAFT_BASE.length + 1)) });
      for (const [k, old] of clipCache) {
        if (clipCache.size <= CLIP_CACHE_SIZE) break;
        clipCache.delete(k);
        await fs.rm(old.file, { force: true });
      }
    }
    return result;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// Which part of the audio to use: a short upload whole, else CLIP_SECONDS from CLIP_DEFAULT_START or a #clip tag
async function clipRange(audioUrl, fromTag, maxLength) {
  const duration = await audioDuration(audioUrl);
  let start;
  let length;
  if (!fromTag && duration && duration <= maxLength) {
    // a short clip uploaded to Ghost is used whole
    start = 0;
    length = Math.floor(duration * 10) / 10;
  } else {
    start = fromTag ? fromTag.start : CLIP_DEFAULT_START;
    length = Math.min(fromTag?.length || CLIP_SECONDS, maxLength);
    if (duration && start + length > duration) start = Math.max(0, duration - length);
  }
  return { start, length };
}
