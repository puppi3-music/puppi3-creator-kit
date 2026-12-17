// pages/preview-render.mjs: the Social preview pages: a rough mock-up of each channel's post (the caption as
// the bridge builds it, every image and video it would send, and the platform's basic layout), plus the
// page's styles and script. Rendering only: the bridge collects what a publish would do (a "pv") and
// passes its settings in; this file reads and writes nothing. Not a copy of each app.

// The bridge is part of Puppi3's Creator Kit (AGPL-3.0): its pages link the kit's source, so a site running it
// unchanged offers its visitors the source as the licence asks
const SOURCE_URL = 'https://github.com/puppi3-music/puppi3-creator-kit';
const sourceLink = `<p class="source"><a href="${SOURCE_URL}">Source</a></p>`;

export const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// logo: each app's mark (24x24, filled in its colour; Threads/TikTok use the text colour), shown before its name
const PLATFORMS = {
  bluesky: { name: 'Bluesky', hard: 300, links: true, shortLinks: true, color: '#1185fe',
    logo: '<path d="M5.2 2.8C7.95 4.75 10.9 8.7 12 10.8c1.1-2.1 4.05-6.05 6.8-8 1.98-1.4 5.2-2.48 5.2 1 0 .7-.4 5.8-.63 6.64-.8 2.9-3.75 3.64-6.37 3.2 4.58.78 5.75 3.37 3.23 5.96-4.78 4.9-6.87-1.23-7.4-2.8-.1-.29-.15-.43-.15-.3 0-.13-.05.01-.15.3-.53 1.57-2.62 7.7-7.4 2.8-2.52-2.59-1.35-5.18 3.23-5.96-2.62.44-5.57-.3-6.37-3.2C.4 9.57 0 4.5 0 3.8c0-3.48 3.22-2.4 5.2-1z"/>' },
  threads: { name: 'Threads', hard: 500, links: true, color: 'currentColor',
    logo: '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12.3" r="3.4"/>'
      + '<path d="M15.4 11c0-3.3 4.6-2.6 3.6 1.9-.6 2.9-3.4 3.4-5 2.6M18.3 6.3A8.6 8.6 0 1 0 17.6 18.6"/></g>' },
  instagram: { name: 'Instagram', hard: 2200, fold: 125, color: '#e4405f',
    logo: '<g fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/>'
      + '<circle cx="12" cy="12" r="4.3"/></g><circle cx="17.4" cy="6.6" r="1.3"/>' },
  tiktok: { name: 'TikTok', hard: 2200, fold: 80, color: 'currentColor',
    logo: '<path d="M16.6 1.5c.3 2.6 1.9 4.4 4.9 4.8v3.4c-1.8.1-3.4-.5-4.9-1.5v6.6c0 7.8-8.5 10.2-11.9 4.6-2.2-3.6-.9-9.9 6.2-10.2v3.6c-.5.1-1 .2-1.5.4-1.6.5-2.5 1.5-2.2 3.3.5 3.4 6.4 4.4 5.9-2.3V1.5z"/>' },
};
const logo = (p) => (p.logo ? `<svg class="logo" viewBox="0 0 24 24" aria-hidden="true" style="color:${p.color}" fill="currentColor">${p.logo}</svg>` : '');
PLATFORMS['instagram-standalone'] = PLATFORMS.instagram;
PLATFORMS['tiktok-business'] = PLATFORMS.tiktok;
// The featured link's name without its emoji ("🔗 Featured link" -> "Featured link")
const words = (label) => label.replace(/^\P{L}+/u, '');
export const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

const shortUrl = (u) => {
  const s = u.replace(/^https?:\/\/(www\.)?/, '');
  return s.length > 30 ? s.slice(0, 28) + '…' : s;
};

// Links clickable where the platform makes them clickable; hashtags and @mentions highlighted
function richText(text, { links = false, shortLinks = false } = {}) {
  return esc(text).replace(/(https?:\/\/[^\s<"]+)|([#@][\p{L}\p{N}_.]*[\p{L}\p{N}_])/gu, (m, u) => {
    if (!u) return `<span class="tag">${m}</span>`;
    if (!links) return `<span class="deadlink" title="Links aren't clickable here">${m}</span>`;
    return `<a href="${u}" target="_blank" rel="noopener">${shortLinks ? esc(shortUrl(u)) : m}</a>`;
  });
}

// Instagram/TikTok only show the start of a caption until you tap "more"
function foldedText(text, fold, opts) {
  const chars = Array.from(text);
  const nl = text.indexOf('\n');
  const cut = Math.min(fold, nl >= 0 ? Array.from(text.slice(0, nl)).length : Infinity);
  if (cut >= chars.length) return richText(text, opts);
  // Spans, not <details>: a <details> puts the rest on a line of its own, splitting the word at the cut
  return `<span class="fold" onclick="this.classList.add('open')">${richText(chars.slice(0, cut).join(''), opts)}`
    + `<span class="more"> … more</span><span class="rest">${richText(chars.slice(cut).join(''), opts)}</span></span>`;
}

function avatar(e) {
  const letter = esc(Array.from(e.name || e.handle || '?')[0].toUpperCase());
  const img = e.picture ? `<img src="${escAttr(e.picture)}" alt="" onerror="this.remove()">` : '';
  return `<span class="avatar">${letter}${img}</span>`;
}

// Each app's icons, drawn only so the mock-up looks like the app (nothing to click)
const ICONS = {
  heart: '<path d="M12 20.5s-7.6-4.6-9.2-9.6C1.8 7.7 3.9 4.8 7 4.8c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.1 0 5.2 2.9 4.2 6.1-1.6 5-9.2 9.6-9.2 9.6z"/>',
  comment: '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.7 7.4L3.5 20l1.2-4.1a8.5 8.5 0 1 1 15.8-4.4z"/>',
  repost: '<path d="M17 3l3.5 3.5L17 10M20.5 6.5H8a4 4 0 0 0-4 4V12M7 21l-3.5-3.5L7 14M3.5 17.5H16a4 4 0 0 0 4-4V12"/>',
  send: '<path d="M21.5 3L10 14.5M21.5 3l-7 18.5-4.5-7-7-4.5z"/>',
  bookmark: '<path d="M6 3.5h12v17l-6-4.5-6 4.5z"/>',
  share: '<path d="M14 4.5l7.5 7-7.5 7v-4c-5 0-8.8 1.6-11 5.5.8-5.4 4-10.3 11-11.2z"/>',
  dots: '<circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/>',
};
const icons = (...names) => names.map((n) => (n === '|' ? '<span class="grow"></span>'
  : `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`)).join('');

// One image (opens full size) or video (with the browser's controls)
// With frames (Instagram), a photo sits where it was placed; pan = it can be dragged there (no link then)
function mediaTag(m, cls = '', { frames = null, pan = false } = {}) {
  if (!m?.url) return '';
  // a picked cover (m.cover) shows until it plays, as it will once you've set it in the app
  if (m.kind === 'video') return `<video class="${cls}" src="${escAttr(m.url)}${m.cover ? `" poster="${escAttr(m.cover)}` : '#t=0.1'}" controls playsinline preload="metadata"></video>`;
  const at = frames?.[m.src || m.url];
  const img = `<img class="${cls}" src="${escAttr(m.url)}" alt="" loading="lazy" draggable="false"`
    + `${frames ? ` data-src="${escAttr(m.src || m.url)}"` : ''}${at ? ` style="object-position:${at[0]}% ${at[1]}%"` : ''}>`;
  return pan ? img : `<a href="${escAttr(m.url)}" target="_blank" rel="noopener">${img}</a>`;
}

// Several images: Bluesky's grid, or a carousel (swipe, scroll or the arrows; a counter shows where you are)
function mediaSet(list, { grid = false, cls = '', ...opts } = {}) {
  if (list.length <= 1) return mediaTag(list[0], cls, opts);
  if (grid) return `<div class="mgrid n${list.length}">${list.map((m) => mediaTag(m)).join('')}</div>`;
  return `<div class="swipe"><div class="strip ${cls}">${list.map((m) => mediaTag(m, '', opts)).join('')}</div>`
    + '<button type="button" class="nav prev" data-dir="-1" aria-label="Previous photo" hidden>‹</button>'
    + '<button type="button" class="nav next" data-dir="1" aria-label="Next photo">›</button>'
    + `<span class="counter"><span class="i">1</span> / ${list.length}</span></div>`;
}

function previewCard(e, pv, s) {
  const { LIMITS, IMAGE_LIMITS, INSTAGRAM_IDS, TIKTOK_IDS, NO_LINK_IDS, CUSTOM_CHANNELS, CUSTOM_MAX, STICKER_TEXT_MAX, MANUAL_DRAFTS,
    channelKey, STORY_CAPTION_MAX = 250, HOOK_MAX = 100 } = s;
  const p = PLATFORMS[e.idf] || { name: e.idf, hard: 500 };
  const story = e.label.endsWith(':story');
  const isIG = INSTAGRAM_IDS.includes(e.idf);
  const isTT = TIKTOK_IDS.includes(e.idf);
  const who = esc(e.handle || e.name);
  const len = Array.from(e.caption || '').length;
  const budget = LIMITS[e.idf];
  const list = e.media || [];
  const n = list.length;
  const format = story ? 'Story' : isIG && pv.media?.kind === 'video' ? 'Reel'
    : isTT && pv.media?.kind === 'image' ? `Photo post${n > 1 ? ` (${n})` : ''}`
    : pv.media ? (pv.media.audiogram ? 'Audio clip' : pv.media.kind === 'video' ? 'Video'
      : n > 1 ? (e.idf === 'bluesky' ? `${n} images` : `Carousel (${n})`) : 'Image') : 'Text';
  const status = e.note ? [e.status, e.note] : e.status === 'auto' ? ['auto', 'Posts automatically']
    : e.status === 'manual' ? ['manual', MANUAL_DRAFTS ? `Postiz draft + ntfy: you post it in the app (${e.why})` : `ntfy only: you post it in the app (${e.why})`]
    : ['skip', `Not posted: ${e.why}`];

  const video = list[0]?.kind === 'video' ? ' has-video' : '';
  // Instagram feed photos: placed as saved; on a draft preview they can be dragged
  const frames = isIG && !story && list[0]?.kind === 'image' ? pv.custom?.frames || {} : null;
  const pan = !!(frames && pv.draft);
  // the on-screen hook (pv.custom.hook) over an Instagram/TikTok feed post, as you'd add it with text in the app (with the
  // white background on: each line its own box hugging it, as both apps draw it, ~6% of the width; user asked if it
  // looked right, 2026-12-03: it was one rectangle round every line at a fixed 15px); on a
  // draft it's always there (hidden while empty) so typing in the hook box shows it live
  const hookNet = isIG ? 'instagram' : 'tiktok';
  const hookText = !story && (isIG || isTT) ? hookOf(pv.custom, hookNet) : '';
  const hookOver = !story && (isIG || isTT) && (hookText || pv.draft)
    ? `<div class="hook-over"><span data-hook-over="${hookNet}"${hookText ? '' : ' hidden'}>${esc(hookText)}</span></div>` : '';

  // a Story's caption (custom.storyCaption, for one posted by hand: e.caption), where Instagram's "Add a caption" puts it
  // (user: it goes in a standard spot, 2026-12-03): at the bottom, above the reply bar, like a comment (not Aa text in
  // the middle, as it was, over the sticker); on a draft it's always there (hidden while empty) so typing shows it live
  const storyCap = story ? e.caption || '' : '';
  const storyCapOver = story && (storyCap || (pv.draft && e.status !== 'auto'))
    ? `<div class="story-cap" data-story-cap-over${storyCap ? '' : ' hidden'}>${esc(storyCap)}</div>` : '';

  let body;
  if (e.status === 'skip') {
    body = '<div class="skipped">Nothing goes to this channel.</div>';
  } else if (story) {
    body = `<div class="phone${video}">${mediaSet(list, { cls: 'fill' }) || '<div class="nomedia">No media</div>'}
      ${storyCapOver}<div class="story-mid">${e.stickerOn ? `<div class="sticker${e.stickerUrl ? '' : ' plain'}">${e.stickerUrl ? '🔗 ' : ''}${esc(e.stickerText || shortUrl(e.stickerUrl))}</div>` : ''}</div><div class="bars"></div><div class="over top">${avatar(e)}<b>${who}</b><span class="soft">now</span></div>
      <div class="over reply"><span class="field">Send message</span><span class="icons">${icons('heart', 'send')}</span></div></div>
      <div class="dim small">${storyCap ? `Caption: "<span data-story-cap-line>${esc(storyCap)}</span>" (Add a caption, as you post it).` : 'No caption.'}
        ${e.stickerOn && e.stickerUrl ? `The sticker links to ${esc(e.stickerUrl)}${e.stickerText ? ` and says "${esc(e.stickerText)}"` : ''}.`
        : e.stickerOn ? `Its sticker's text, with no link: "${esc(e.stickerText)}".`
        : e.stickerPicked ? 'The sticker has no link and no text, so there\'s nothing to add.'
        : 'stickerAuto' in e ? 'No sticker.'
        : 'Add a link sticker in the app.'}</div>`;
  } else if (isTT) {
    body = `<div class="phone${video}">${mediaSet(list, { cls: 'fill' }) || '<div class="nomedia">No media</div>'}${hookOver}
      <div class="rail">${avatar(e)}<span class="icons col">${icons('heart', 'comment', 'bookmark', 'share')}</span></div>
      <div class="over bottom"><b>@${who}</b><div class="cap">${foldedText(e.caption, p.fold, p)}</div>
      <div class="soft">♫ ${pv.media?.audiogram ? 'original sound - your audio clip' : pv.media?.kind === 'video' ? 'original sound' : 'Add a sound in the app'}</div></div></div>`;
  } else if (isIG) {
    body = `<header class="who">${avatar(e)}<b>${who}</b><span class="grow"></span><span class="icons">${icons('dots')}</span></header>
      <div class="square${pv.media?.kind === 'video' ? ' reel' : `" data-fit="1${pan ? '" data-pan="1' : ''}`}">${mediaSet(list, { cls: 'fill', frames, pan })}${hookOver}</div>
      ${pan ? '<div class="pan-note">Drag a photo to line it up in the frame (double-click centres it). It\'s cropped like this when it posts.</div>' : ''}
      <div class="icons bar">${icons('heart', 'comment', 'send', '|', 'bookmark')}</div>
      <div class="cap"><b>${who}</b> ${foldedText(e.caption, p.fold, p)}</div><div class="dim small">Just now</div>`;
  } else {
    const bsky = e.idf === 'bluesky';
    body = `<header class="who">${avatar(e)}<div class="grow"><b>${esc(bsky ? e.name : who)}</b>
      ${bsky && e.handle ? `<span class="dim">@${esc(e.handle)}</span>` : ''} <span class="dim">· now</span></div><span class="icons">${icons('dots')}</span></header>
      <div class="cap">${richText(e.caption, p)}</div>${mediaSet(list, { grid: bsky, cls: 'media' })}
      <div class="icons bar ${bsky ? 'spread' : ''}">${bsky ? icons('comment', 'repost', 'heart', 'dots') : icons('heart', 'comment', 'repost', 'send')}</div>`;
  }
  const total = pv.media?.kind === 'image' ? pv.media.count : 0;
  const fewer = e.status !== 'skip' && total > n ? `<div class="count">${n} of the post's ${total} images`
    + `${story ? ' (a Story takes one)' : n === IMAGE_LIMITS[e.idf] ? ` (${p.name}'s limit)` : ' (the rest couldn\'t be made to fit; see the log)'}</div>` : '';
  const count = fewer + (e.status === 'skip' || story ? '' : `<div class="count ${len > p.hard ? 'over' : ''}">${len} characters`
    + ` · bridge budget ${budget ?? '?'} · ${p.name} limit ${p.hard}</div>`);
  const key = channelKey(e.idf);
  const own = pv.custom?.[key] || '';
  const auto = (typeof pv.autoText === 'string' ? pv.autoText : pv.autoText?.[key]) || ''; // a string in older saved previews
  // Draft previews, a Story posted by hand (e.stickerAuto set): its sticker, on or off (e.stickerPicked), its link
  // (e.stickerChosen: '' automatic, 'none' or an address) and its text. The link offers what the Listen link does
  // (every link in the post, pv.listen.links) and the post itself, picked apart from it (user asked, 2026-12-11)
  const chosen = e.stickerChosen || '';
  const stickerLinks = [...(pv.listen?.links || []).map((l) => ({ url: l.url, label: `${l.name}: ${l.url}` })),
    ...(e.stickerPost ? [{ url: e.stickerPost, label: `The post: ${e.stickerPost}` }] : [])];
  const otherLink = !!chosen && chosen !== 'none' && !stickerLinks.some((l) => l.url === chosen);
  const linkOpt = (value, label, on) => `<option value="${escAttr(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  const stickerEditor = !pv.draft || !story || !('stickerAuto' in e) ? ''
    : `<div class="editor"><label class="toggle"><input type="checkbox" data-sticker-on${e.stickerPicked ? ' checked' : ''}> Sticker</label>`
      + `<span class="lsaved ssaved" aria-live="polite"></span><div class="box"${e.stickerPicked ? '' : ' hidden'}>`
      + `<label for="sticker-link">Sticker link</label><select id="sticker-link" data-sticker-link>`
      + linkOpt('', `Automatic: ${e.stickerAuto}`, !chosen) + stickerLinks.map((l) => linkOpt(l.url, l.label, l.url === chosen)).join('')
      + linkOpt('none', 'No link: text only', chosen === 'none')
      + linkOpt('other', 'Another address…', otherLink) + `</select>`
      + `<input type="url" data-sticker-other placeholder="https://…" value="${escAttr(otherLink ? chosen : '')}"${otherLink ? '' : ' hidden'}>`
      + `<div class="hint">Its own pick, apart from the ${esc(words(s.FEATURED_LABEL))} above: Automatic follows that, else the post.`
      + ` An address on the site is tagged for Instagram like the post's.</div>`
      + `<label for="sticker-text">Sticker text</label>`
      + `<input id="sticker-text" data-sticker maxlength="${STICKER_TEXT_MAX}" value="${escAttr(e.stickerText || '')}"`
      + ` placeholder="${escAttr(e.stickerUrl ? shortUrl(e.stickerUrl) : 'what it says')}">`
      + `<div class="hint">${e.stickerUrl ? 'Empty = Instagram shows the address. ' : 'With no link, add it with Aa in the app. '}`
      + `Instagram's API can't add stickers, so your reminder gives the link and text to copy${e.stickerUrl
        ? ': in the app, tap "Customize sticker text" after adding the link' : ''}.</div></div></div>`;
  // Draft previews, any Instagram Story: a time of its own (e.storyAt, ISO; shown and typed in SITE_TIMEZONE)
  const tz = s.SITE_TIMEZONE || 'Etc/UTC';
  // unset: it shows the post's own time in Ghost (none for a draft: it goes when you publish)
  const local = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(' ', 'T').slice(0, 16) : '');
  const localAt = local(e.storyAt) || local(e.postAt);
  const timeEditor = !pv.draft || !story ? ''
    : `<div class="editor"><label class="toggle" for="story-at">Post the Story at</label>`
      + `<input id="story-at" type="datetime-local" data-story-at data-tz="${escAttr(tz)}" value="${escAttr(localAt)}">`
      + `${e.storyAt ? ' <button type="button" class="linkish" data-story-now>With the post</button>' : ''}`
      + `<span class="lsaved tsaved" aria-live="polite"></span>`
      + `<div class="hint">${esc(tz)} time. ${e.storyAt ? '' : e.postAt ? 'The same time as the post in Ghost, until you change it. '
        : 'The same time as the post: when you publish it, until you set a time. '}${e.status === 'auto' ? 'Postiz posts it then.'
        : 'Your reminder for it comes then.'}${e.storyShared === 'later' ? ` <b>Shared, its Story still to come: a new time moves it${e.storyAt
        ? ', and "With the post" sends it now' : ''}.</b>` : e.storyShared === 'out' ? ' <b>Its Story went out already: a time here is for'
        + ' "Share again now" with only the Story ticked.</b>' : e.storyLate ? ' <b>That time comes before the post goes out, so the Story goes with the post.</b>' : ''}</div></div>`;
  // Draft previews, any Instagram Story: its caption (pv.custom.storyCaption), saved on leaving the box. Instagram's
  // API takes no text with a Story, so it's for one you post by hand: the reminder gives it to copy
  const storyCaption = pv.custom?.storyCaption || '';
  const captionEditor = !pv.draft || !story ? ''
    : `<div class="editor"><label class="toggle" for="story-caption">Story caption</label>`
      + `<span class="lsaved csaved" aria-live="polite"></span><div class="box">`
      + `<textarea id="story-caption" class="short" data-story-caption rows="2" maxlength="${STORY_CAPTION_MAX}" spellcheck="true"`
      + ` placeholder="Text for the Story (optional)">${esc(storyCaption)}</textarea>`
      + `<div class="hint">${e.status === 'auto' ? `<b>Postiz posts this Story, and Instagram's API takes no text with a Story,`
        + ` so this isn't used.</b> Add ${esc(s.MANUALPOST_TAG || '#manualpost')} to post it yourself with it.`
        : 'Instagram\'s API can\'t put text on a Story, so your reminder gives it to copy: paste it in Add a caption as you post it.'}`
      + ' Saves when you click away.</div></div></div>';
  // Draft previews, a video's Instagram/TikTok feed post: its own cover (pv.coverPick.chosen[network]), one of the
  // post's images or a picture uploaded for it (offered on both cards), or none
  const cp = pv.coverPick;
  const coverNow = cp?.chosen?.[hookNet] || '';
  const coverEditor = !pv.draft || story || e.status === 'skip' || !(isIG || isTT) || !cp?.video ? ''
    : `<div class="editor cover-ed"><span class="toggle">Cover</span><span class="lsaved vsaved" aria-live="polite"></span>`
      + `<div class="covers" role="radiogroup" aria-label="${isIG ? 'Instagram' : 'TikTok'} cover">`
      + ['', ...cp.options].map((u) => `<label class="cover${coverNow === u ? ' on' : ''}"`
        + ` title="${escAttr(u ? u.split('/').pop() : 'The first frame of the video')}"><input type="radio" name="cover-${escAttr(e.label)}"`
        + ` data-cover="${hookNet}" value="${escAttr(u)}"${coverNow === u ? ' checked' : ''}>`
        + (u ? `<img src="${escAttr(u)}" alt="" loading="lazy">` : '<span class="cic">▶</span><span>First<br>frame</span>') + '</label>').join('')
      + '<label class="cover up" title="A picture of your own (JPEG, PNG or WebP; 1080×1920 fits a Reel and a TikTok)">'
      + `<input type="file" accept="image/jpeg,image/png,image/webp" data-cover-upload="${hookNet}"><span class="cic">+</span><span>Upload</span></label>`
      + `</div><div class="hint">Just for ${isIG ? 'Instagram' : 'TikTok'}. ${coverNow ? 'The video goes as it is, and a notification brings this picture for you to set as'
        + ` the cover in the app (${isIG ? (e.status === 'manual' ? 'Edit cover as you post the Reel' : 'once the Reel is up: ⋯ → Edit → Edit cover')
        : e.status === 'manual' || s.TIKTOK_METHOD !== 'DIRECT_POST' ? 'Select cover → Upload before you post it' : '<b>not on TikTok: it posts straight away'
        + ' (TIKTOK_METHOD=DIRECT_POST), and a posted TikTok\'s cover can\'t be changed</b>'}).`
        : 'The network uses the video\'s first frame. Pick a picture and a notification brings it to set as the cover in the app.'}`
      + ' Pictures you upload stay to pick again, on either card. Their APIs can\'t set a cover image.</div></div>';
  // Draft previews, an Instagram/TikTok feed post: the optional on-screen hook (hookOf: each its own), saved on
  // leaving the box. Only a reminder: you add it as text in the app, so the video goes as it is
  const hook = hookText;
  const hookEditor = !pv.draft || story || e.status === 'skip' || !(isIG || isTT) ? ''
    : `<div class="editor"><label class="toggle" for="hook-${escAttr(e.label)}">On-screen hook</label>`
      + `<span class="lsaved hsaved" aria-live="polite"></span><div class="box">`
      + `<input type="text" class="line" id="hook-${escAttr(e.label)}" data-hook="${hookNet}" maxlength="${HOOK_MAX}" spellcheck="true"`
      + ` placeholder="Text to put on screen (optional)" value="${escAttr(hook)}">`
      + `<div class="hint">Just for ${isIG ? 'Instagram' : 'TikTok'}. It isn't put on the video: a notification brings it to copy, and you`
      + ' add it as text in the app, with its fonts and timing. Saves when you click away.</div></div></div>';
  // Draft previews: the channel's own text, behind a checkbox (saved as you type)
  const editor = !pv.draft ? '' : story ? timeEditor + captionEditor + stickerEditor : e.status === 'skip' || !CUSTOM_CHANNELS.includes(key) ? coverEditor + hookEditor
    : coverEditor + hookEditor + `<div class="editor"><label class="toggle"><input type="checkbox" data-custom="${key}"${own ? ' checked' : ''}>`
      + ` Modify text for ${esc(p.name)}</label><div class="box"${own ? '' : ' hidden'}>`
      + `<textarea data-channel="${key}" data-auto="${escAttr(auto)}" rows="5" maxlength="${CUSTOM_MAX}" spellcheck="true">${esc(own || auto)}</textarea>`
      + `<div class="emeta"><span class="len"></span><span class="saved" aria-live="polite">${own ? 'Saved' : ''}</span></div>`
      + `<div class="hint">${NO_LINK_IDS.includes(e.idf) ? 'Used instead of the post text here. The "link in bio" line is still added.'
        : `Used instead of the post text here. The post link (and ${esc(words(s.FEATURED_LABEL))}) are added after it, unless your text has them.`}`
      + ` Hashtags at the end are dropped first if it's too long.</div></div></div>`;
  return `<section class="card" data-url="${escAttr(pv.post.url || '')}" data-label="${escAttr(e.label)}" data-channel="${key}">
    <h2>${logo(p)}${esc(p.name)} <span class="dim">${esc(e.name || '')} · ${esc(format)}${own ? ' · modified text' : ''}</span></h2>
    <div class="status ${status[0]}">${esc(status[1])}</div>${editor}<div class="mock">${body}</div><div class="counts">${count}</div></section>`;
}

const PREVIEW_CSS = `
:root{--bg:#f4f4f6;--card:#fff;--text:#16161a;--dim:#6b6b76;--line:#e2e2e8;--link:#1d6ff2;--tag:#1d6ff2;
--auto:#1f7a3f;--auto-bg:#e3f4e8;--manual:#8a5a00;--manual-bg:#fdf1d8;--skip:#9b1c1c;--skip-bg:#fbe4e4}
@media (prefers-color-scheme:dark){:root{--bg:#111114;--card:#1c1c21;--text:#ececf1;--dim:#9a9aa6;--line:#2e2e36;
--link:#6ea8ff;--tag:#6ea8ff;--auto:#7bd69a;--auto-bg:#15301f;--manual:#f2c46b;--manual-bg:#352a12;--skip:#f19a9a;--skip-bg:#3a1a1a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);
font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:1300px;margin:0 auto;padding:24px 16px 48px}
.source{margin:0 auto;padding:0 16px 24px;text-align:center;font-size:12px}.source a{color:var(--dim)}
h1{font-size:22px;margin:0 0 4px}a{color:var(--link)}.dim{color:var(--dim);font-weight:400}.small{font-size:12px;margin-top:6px}
.meta{color:var(--dim);margin-bottom:20px}.meta span{margin-right:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px;align-items:start}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;min-width:0}
.card h2{font-size:16px;margin:0 0 8px}
.card h2 .logo{width:18px;height:18px;vertical-align:-3px;margin-right:7px}
.status{font-size:13px;padding:6px 10px;border-radius:8px;margin-bottom:12px}
.status.auto{color:var(--auto);background:var(--auto-bg)}.status.manual{color:var(--manual);background:var(--manual-bg)}
.status.skip{color:var(--skip);background:var(--skip-bg)}
.who{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.avatar{position:relative;flex:none;width:36px;height:36px;border-radius:50%;background:var(--line);
display:grid;place-items:center;font-weight:600;overflow:hidden}
.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cap{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}.tag{color:var(--tag)}
.deadlink{text-decoration:underline dotted;color:inherit}
.fold{cursor:pointer}.fold.open{cursor:auto}.fold .rest,.fold.open .more{display:none}.fold.open .rest{display:inline}.more{color:var(--dim)}
img,video{display:block;max-width:100%}.media{width:100%;border-radius:10px;border:1px solid var(--line)}
.fill{width:100%;height:100%;object-fit:cover}
.strip img,.strip video{flex:0 0 100%;width:100%;height:100%;object-fit:cover;scroll-snap-align:start}
.phone img,.phone video{object-fit:contain}
[data-pan] img{cursor:grab;touch-action:none;user-select:none}[data-pan] img:active{cursor:grabbing}
.pan-note{font-size:12px;color:var(--dim);margin:6px 0 0}
.square{position:relative;container-type:inline-size;aspect-ratio:4/5;background:#000;margin:0 -14px}
.story-mid{position:absolute;left:6%;right:6%;top:50%;transform:translateY(-50%);z-index:2;display:flex;flex-direction:column;
align-items:center;pointer-events:none}
.story-cap{position:absolute;left:12px;right:12px;bottom:64px;z-index:2;text-align:left;color:#fff;font-size:14px;line-height:1.3;
white-space:pre-wrap;overflow-wrap:anywhere;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.hook-over{position:absolute;left:10%;right:10%;top:18%;z-index:2;text-align:center;pointer-events:none;
font:600 6cqw/1.3 system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}
.hook-over span{background:#fff;color:#16161a;padding:.16em .4em;border-radius:.3em;-webkit-box-decoration-break:clone;
box-decoration-break:clone;white-space:pre-line;overflow-wrap:anywhere}.square.reel{aspect-ratio:9/16}
.square>a,.phone>a,.strip>a{display:contents}
.swipe{position:relative;height:100%}.strip{display:flex;height:100%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}
.strip::-webkit-scrollbar{display:none}
.nav{position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:32px;height:32px;border-radius:50%;border:0;
background:rgba(255,255,255,.9);color:#111;font-size:22px;line-height:1;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.nav[hidden]{display:none}.nav.prev{left:8px}.nav.next{right:8px}.phone .nav.next{right:58px}
.counter{position:absolute;top:10px;right:10px;z-index:3;background:rgba(0,0,0,.6);color:#fff;font-size:12px;
padding:3px 8px;border-radius:999px}.phone .counter{top:auto;bottom:auto;top:44px}
.strip.media{height:auto;aspect-ratio:4/5;border:0}.strip.media img{height:100%;width:100%;object-fit:cover;border-radius:10px}
.mgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px;border-radius:10px;overflow:hidden}
.mgrid img{width:100%;height:100%;aspect-ratio:1;object-fit:cover}.mgrid.n3 a:first-child{grid-row:span 2}
.mgrid.n3 a:first-child img{aspect-ratio:auto}
.nomedia{display:grid;place-items:center;height:100%;color:#aaa}
.grow{flex:1}.icons{display:inline-flex;gap:14px;align-items:center;color:var(--text)}
.icons svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.icons.bar{display:flex;margin:10px 0 4px}.icons.bar.spread{justify-content:space-between;color:var(--dim);padding-right:30%}
.phone{position:relative;container-type:inline-size;aspect-ratio:9/16;background:#000;border-radius:12px;overflow:hidden;color:#fff}
.sticker{background:#fff;color:#1d6ff2;font-weight:600;
font-size:14px;padding:8px 14px;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.35);white-space:nowrap;max-width:85%;
overflow:hidden;text-overflow:ellipsis}.sticker.plain{color:#16161a}
.phone .over{position:absolute;left:0;right:0;padding:12px;z-index:2;pointer-events:none;text-shadow:0 1px 3px rgba(0,0,0,.7)}
.phone .over .fold,.phone .over a{pointer-events:auto}.phone .cap{margin:4px 0}.phone .tag{color:#fff;font-weight:600}
.phone .soft,.phone .more{color:rgba(255,255,255,.8);font-size:13px}.phone .deadlink{color:#fff}
.over.top{top:10px;display:flex;gap:8px;align-items:center;background:linear-gradient(rgba(0,0,0,.35),transparent)}
.over.bottom{bottom:0;right:56px;background:linear-gradient(transparent,rgba(0,0,0,.6));padding-top:40px}
.has-video .over.bottom,.has-video .rail{bottom:44px}.has-video .over.reply{display:none}
.over.reply{bottom:0;display:flex;gap:10px;align-items:center}.over.reply .icons{color:#fff}
.field{flex:1;border:1px solid rgba(255,255,255,.7);border-radius:999px;padding:8px 14px;font-size:14px}
.bars{position:absolute;top:8px;left:8px;right:8px;height:3px;border-radius:2px;background:rgba(255,255,255,.4);z-index:2}
.rail{position:absolute;right:8px;bottom:16px;z-index:2;display:flex;flex-direction:column;align-items:center;gap:14px;pointer-events:none}
.rail .avatar{border:2px solid #fff}.icons.col{flex-direction:column;gap:18px;color:#fff}
.icons.col svg{width:30px;height:30px;fill:#fff;stroke:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))}
.skipped{color:var(--dim);padding:24px 0;text-align:center}
.count{font-size:12px;color:var(--dim);margin-top:10px}.count.over{color:var(--skip);font-weight:600}
.editor{margin:0 0 12px}.toggle{display:flex;gap:8px;align-items:center;font-size:14px;cursor:pointer}
.box{margin-top:8px}.box textarea,.box input.line{width:100%;min-height:110px;resize:vertical;border:1px solid var(--line);border-radius:8px;
background:var(--bg);color:var(--text);font:inherit;font-size:14px;padding:8px 10px}
.box textarea.short{min-height:0}.box input.line{min-height:0}
.box textarea:focus,.box input.line:focus{outline:2px solid var(--link);outline-offset:-1px}
.emeta{display:flex;justify-content:space-between;font-size:12px;color:var(--dim);margin-top:4px}.saved.err{color:var(--skip)}
.hint{font-size:12px;color:var(--dim);margin-top:4px}.card.busy .mock{opacity:.6;transition:opacity .2s}
.editor .box label[for]{display:block;margin-top:8px;font-weight:600}
.linkish{font:inherit;background:none;border:0;color:var(--link);cursor:pointer;padding:0 4px;text-decoration:underline}
.covers{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;margin-top:8px}
.cover{position:relative;flex:0 0 auto;width:56px;aspect-ratio:9/16;border:2px solid var(--line);border-radius:8px;overflow:hidden;cursor:pointer;
display:flex;flex-direction:column;gap:2px;align-items:center;justify-content:center;font-size:10px;line-height:1.2;text-align:center;color:var(--dim)}
.cover:hover{border-color:var(--dim)}.cover.on{border-color:var(--link)}
.cover.on::after{content:'✓';position:absolute;top:3px;right:3px;width:16px;height:16px;border-radius:50%;background:var(--link);color:#fff;
font-size:10px;line-height:16px;font-weight:700}
.cover input{position:absolute;opacity:0;pointer-events:none}.cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cover .cic{font-size:16px;line-height:1}
.cover.up{border-style:dashed;margin-left:6px}.cover.up:hover{color:var(--link);border-color:var(--link)}
.cover:focus-within{outline:2px solid var(--link);outline-offset:1px}
#story-at,#sticker-link,#sticker-text,[data-sticker-other]{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:5px 8px;width:100%;margin-top:6px}
.listen{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin:0 0 20px}
.listen label{font-weight:600;margin-right:8px}.listen select,.listen input{font:inherit;color:inherit;background:var(--bg);
border:1px solid var(--line);border-radius:8px;padding:5px 8px;max-width:100%}.listen input{width:32em;margin-top:6px}
.lsaved{font-size:12px;color:var(--dim);margin-left:8px}.lsaved.err{color:var(--skip)}
.banner{background:var(--manual-bg);color:var(--text);border-radius:10px;padding:10px 14px;margin:-6px 0 20px}
.extras{margin-top:28px}.extras h2{font-size:16px;display:inline}.xrow{display:grid;gap:6px;margin-top:10px;padding:10px;
background:var(--card);border:1px solid var(--line);border-radius:10px}.xrow input,.xrow textarea{font:inherit;color:inherit;background:var(--bg);
border:1px solid var(--line);border-radius:8px;padding:5px 8px;width:100%;box-sizing:border-box}.xrow input{font-weight:600}
.xremove,.xadd{font:inherit;font-size:13px;color:var(--link);background:none;border:0;padding:4px 0;cursor:pointer;justify-self:start}
.xadd{margin-top:8px}
.notes,.log{margin-top:28px}.notes h2,.log summary{font-size:16px}
.note{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:8px 0;white-space:pre-wrap}
.note .buttons{display:block;margin-top:8px;font-size:13px;color:var(--dim);white-space:normal}
pre{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;overflow-x:auto;font-size:12px}
ul.list{list-style:none;padding:0}ul.list li{background:var(--card);border:1px solid var(--line);border-radius:10px;
padding:10px 14px;margin:8px 0}
ul.list .how{display:block;font-size:13px;margin-top:3px}.how .error{color:var(--skip)}.how .later{color:var(--manual)}
.again{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;margin-top:28px}
.again h2{font-size:16px;margin:0 0 6px}.again p{margin:0 0 12px}
.again button{font:inherit;font-weight:600;padding:10px 18px;border-radius:10px;border:1px solid #1d6ff2;background:#1d6ff2;
color:#fff;cursor:pointer}.again button:disabled{opacity:.6;cursor:default}.again .said{margin-left:10px}
.again .said.err{color:var(--skip)}
main>h2{font-size:17px;margin:24px 0 4px}.again .nets{display:flex;flex-wrap:wrap;gap:8px 18px;margin:0 0 14px}.again .nets label{cursor:pointer}.pages{margin-top:16px}`;

// The corner popover on the Social queue and Social preview pages: what the bridge is doing (polls activity.json,
// the bridge's activity.mjs: shares, videos made to fit, previews being drawn), what it finished while the page was
// open (or just before), and the page's own saves (window.bridgeBusy: "Saving…" once one takes over 0.6 s, so typing
// doesn't flash it; "… saved" always, user asked, 2026-12-03). Polls every
// 2 s while something runs, else every 10 s, and not while the tab is hidden. With nothing running, what's done goes
// after 5 s; a failure stays until × (user asked, 2026-12-03), which clears every finished one. Closed, it leaves a grey
// "History" in the corner (also in its head): the bridge's history (activity.json?history=1: shares, videos, failures,
// every save), newest first, 30 at a time, the next as it's scrolled to the end (user asked, 2026-12-03).
const ACTIVITY_CSS = `
.activity{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:50;
width:min(340px,calc(100vw - 32px));max-height:50vh;overflow-y:auto;background:var(--card);color:var(--text);
border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.18);font-size:13px}
.activity .ahead{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 12px;cursor:pointer;position:sticky;top:0;
background:var(--card);border-radius:12px 12px 0 0}
.activity .ahead b{flex:1}
.activity .ax{border:0;background:none;font:inherit;font-size:18px;line-height:1;color:var(--dim);cursor:pointer;padding:2px 6px}
.activity ul{list-style:none;margin:0;padding:0 12px 10px;display:grid;gap:6px}
.activity.closed ul{display:none}
.activity li{display:flex;gap:8px;align-items:baseline}
.activity .at{flex:1;min-width:0;overflow-wrap:anywhere}
.activity .awhen{color:var(--dim);white-space:nowrap;font-size:12px}
.activity .anote{display:block;color:var(--dim);font-size:12px}
.activity .aicon{flex:none;width:12px;text-align:center;font-weight:600}
.activity .ok .aicon,.activity .ahead .ok{color:var(--auto)}.activity .err .aicon,.activity .ahead .err{color:var(--skip)}
.aspin{display:inline-block;flex:none;width:9px;height:9px;border:2px solid var(--line);border-top-color:var(--link);
border-radius:50%;animation:aspin .8s linear infinite}
@keyframes aspin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.aspin{animation-duration:3s}}
.activity .ahbtn{border:0;background:none;font:inherit;font-size:12px;color:var(--dim);cursor:pointer;padding:2px 4px}
.activity .ahbtn:hover,.activity-pill:hover{color:var(--text)}
.activity.history ul{padding-bottom:12px}.activity .aempty{color:var(--dim);padding:0 0 4px}
.activity-pill{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:49;font:inherit;
font-size:12px;color:var(--dim);background:var(--card);border:1px solid var(--line);border-radius:999px;padding:4px 12px;
cursor:pointer;opacity:.8}`;
const ACTIVITY_JS = `(function () {
var box = document.getElementById('activity'); if (!box) return;
var url = box.getAttribute('data-url'), here = box.getAttribute('data-uuid') || '', base = url.replace(/[^/]*$/, '');
var opened = Date.now(), local = [], seen = { at: 0, running: [], recent: [] }, gone = {}, known = {}, closed = false;
var timer = null, off = false, n = 0, idle = null, history = null; // history: the list shown while it's open
var more = false, loading = false; // the history comes HISTORY_PAGE at a time, the next as it's scrolled to the end
var HISTORY_PAGE = 30;
var pill = document.createElement('button');
pill.type = 'button'; pill.className = 'activity-pill'; pill.textContent = 'History'; pill.hidden = true;
box.after(pill);
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function ago(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 3600) + ' h'; }
function icon(state) { return state === 'run' ? '<span class="aspin" aria-hidden="true"></span>' : '<span class="aicon ' + state + '" aria-hidden="true">' + (state === 'ok' ? '✓' : '!') + '</span>'; }
function row(state, text, note, when, uuid) {
  var open = uuid && uuid !== here ? ' <a href="' + esc(base + uuid + '/') + '">Open</a>' : '';
  return '<li class="' + state + '">' + icon(state) + '<span class="at">' + esc(text) + open
    + (note ? '<span class="anote">' + esc(note) + '</span>' : '') + '</span>' + (when ? '<span class="awhen">' + when + '</span>' : '') + '</li>';
}
// a finished one's time in the history: how long ago under an hour, else when (in this browser's time zone)
function when(i) {
  var ms = seen.at - i.done;
  if (ms < 3600000) return ago(ms) + ' ago';
  return new Date(Date.now() - ms).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
// finished on the bridge: shown when it ended while this page was open, or in the 2 minutes before
function fresh(i) { return !gone[i.id] && seen.at - i.done <= Date.now() - opened + 120000; }
function drawHistory() {
  var rows = seen.running.filter(function (i) { return !(i.kind === 'preview' && i.uuid === here); })
    .map(function (i) { return row('run', i.text, '', ago(seen.at - i.since), i.uuid); })
    .concat(history.map(function (i) { return row(i.ok ? 'ok' : 'err', i.text, i.note, when(i), i.uuid); }));
  box.hidden = false; pill.hidden = true; box.setAttribute('aria-live', 'off'); // a list to read, not news
  box.classList.add('history'); box.classList.remove('closed');
  box.innerHTML = '<div class="ahead"><b>History</b><button type="button" class="ax" data-a-close aria-label="Close the history">×</button></div>'
    + '<ul>' + rows.join('') + (more || loading ? '<li class="aempty">Loading…</li>' : rows.length ? '' : '<li class="aempty">Nothing yet.</li>') + '</ul>';
  // a page that doesn't fill the box yet: the next one now (no scrolling would ask for it)
  if (more && !loading && box.scrollHeight <= box.clientHeight + 40) loadHistory();
}
function draw() {
  if (history) return drawHistory();
  box.classList.remove('history'); box.setAttribute('aria-live', 'polite');
  var rows = [], running = 0, failed = 0, done = 0;
  local.forEach(function (l) {
    if (!l.shown) return;
    if (l.state === 'run') running++; else if (l.state === 'err') failed++; else done++;
    rows.push(row(l.state, l.text, l.note, '', ''));
  });
  seen.running.forEach(function (i) {
    if (i.kind === 'preview' && i.uuid === here) return; // this page's own re-draw: its save says so
    running++; rows.push(row('run', i.text, '', ago(seen.at - i.since), i.uuid));
  });
  seen.recent.forEach(function (i) {
    if (!fresh(i) || i.kind === 'save') return; // saves: the page says its own at once; all of them are in the history
    if (!i.ok) failed++; else done++;
    rows.push(row(i.ok ? 'ok' : 'err', i.text, i.note, ago(seen.at - i.done) + ' ago', i.uuid));
  });
  box.hidden = !rows.length; pill.hidden = !!rows.length;
  // nothing running: what's done goes 5 s later (anything starting again keeps it); a failure stays until ×
  if (running || !done) { clearTimeout(idle); idle = null; } else if (!idle) idle = setTimeout(function () { clearDone(false); }, 5000);
  if (!rows.length) return;
  var head = running ? 'The bridge is working' + (running > 1 ? ' on ' + running + ' things' : '…')
    : failed ? "Something didn't work" : 'Done';
  box.classList.toggle('closed', closed && !!running);
  box.innerHTML = '<div class="ahead" data-a-toggle>' + icon(running ? 'run' : failed ? 'err' : 'ok') + '<b>' + head + '</b>'
    + '<button type="button" class="ahbtn" data-a-history>History</button>'
    + '<button type="button" class="ax" data-a-close aria-label="Close">×</button></div><ul>' + rows.join('') + '</ul>';
}
function busyHere() { return local.some(function (l) { return l.state === 'run'; }); }
function poll() {
  clearTimeout(timer);
  if (off || document.hidden) return;
  fetch(url, { cache: 'no-store', credentials: 'same-origin' })
    .then(function (r) { if (r.status === 401 || r.status === 404) off = true; if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      var added = false;
      d.running.forEach(function (i) { if (!known[i.id]) { known[i.id] = 1; added = true; } });
      if (added) closed = false;
      seen = d;
      if (history) {
        var have = {}; history.forEach(function (i) { have[i.id] = 1; });
        history = d.recent.filter(function (i) { return !have[i.id]; }).concat(history);
      }
      draw();
    })
    .catch(function () {})
    .then(function () { if (!off) timer = setTimeout(poll, seen.running.length || busyHere() ? 2000 : 10000); });
}
// the finished ones (all: failures too, for ×)
function clearDone(all) {
  idle = null;
  seen.recent.forEach(function (i) { if (all || i.ok) gone[i.id] = 1; });
  local = local.filter(function (l) { return l.state === 'run' || (!all && l.state === 'err'); });
  draw();
}
// the next page of the history: those finished before the last one shown
function loadHistory() {
  if (loading || !history) return;
  loading = true;
  var last = history.length ? history[history.length - 1].done : 0;
  fetch(url + '?history=1&limit=' + HISTORY_PAGE + (last ? '&before=' + last : ''), { cache: 'no-store', credentials: 'same-origin' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      if (!history) return;
      var have = {}; history.forEach(function (i) { have[i.id] = 1; });
      history = history.concat(d.recent.filter(function (i) { return !have[i.id]; }));
      more = !!d.more; seen.at = d.at;
    })
    .catch(function () { more = false; })
    .then(function () { loading = false; draw(); });
}
function openHistory() { history = []; more = true; box.scrollTop = 0; draw(); }
pill.addEventListener('click', openHistory);
box.addEventListener('scroll', function () {
  if (history && more && box.scrollTop + box.clientHeight >= box.scrollHeight - 60) loadHistory();
});
box.addEventListener('click', function (e) {
  if (e.target.closest('[data-a-history]')) openHistory();
  else if (history && e.target.closest('[data-a-close]')) { history = null; clearDone(true); }
  else if (e.target.closest('[data-a-close]')) { closed = true; clearDone(true); } else if (e.target.closest('[data-a-toggle]') && !e.target.closest('a')) { closed = !closed; draw(); }
});
document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
// the page's own saves: work = bridgeBusy('Saving the cover…'); then work.say(text), work.done(text), work.fail(text, why)
window.bridgeBusy = function (text) {
  var l = { id: ++n, text: text, state: 'run', shown: false };
  local.push(l);
  setTimeout(function () { if (l.state === 'run' && !l.shown) { l.shown = true; closed = false; draw(); } }, 600);
  return {
    say: function (t) { l.text = t; l.shown = true; closed = false; draw(); },
    // always said once done (user asked: the popover says when the page saves), the same line from before replaced
    done: function (t) {
      if (l.state !== 'run') return;
      l.state = 'ok'; if (t) l.text = t; l.shown = true;
      local = local.filter(function (x) { return x === l || x.state !== 'ok' || x.text !== l.text; });
      draw(); poll();
    },
    fail: function (t, why) { l.state = 'err'; l.text = t; l.note = why || ''; l.shown = true; closed = false; draw(); },
  };
};
poll();
})();`;

// Carousels (arrows, counter, pausing videos you scroll away from) and, on draft previews, "Modify text"
const PREVIEW_JS = `(function () {
// a save shown in the corner popover when it takes a moment (ACTIVITY_JS; dry-run previews have none)
function work(text) { return window.bridgeBusy ? window.bridgeBusy(text) : { say: function () {}, done: function () {}, fail: function () {} }; }
function fit(img) {
  var box = img.closest('[data-fit]'); if (!box || box.querySelector('img') !== img || !img.naturalWidth) return;
  box.style.aspectRatio = String(Math.min(1.91, Math.max(0.8, img.naturalWidth / img.naturalHeight)));
}
function fitAll() {
  document.querySelectorAll('[data-fit] img').forEach(function (i) {
    if (i.complete) fit(i); else i.addEventListener('load', function () { fit(i); });
  });
}
fitAll();
// Instagram framing (draft previews): drag a photo within the frame, saved when you let go
var base = location.pathname.replace(/[/]?$/, '/'), drag = null;
document.addEventListener('pointerdown', function (e) {
  var img = e.target.closest('[data-pan] img'); if (!img || !img.naturalWidth) return;
  e.preventDefault();
  var b = img.getBoundingClientRect(), r = img.naturalWidth / img.naturalHeight, br = b.width / b.height;
  var pos = (img.style.objectPosition || '50% 50%').split(' ').map(parseFloat);
  // how far the photo reaches past the frame: only that direction moves
  drag = { img: img, x: e.clientX, y: e.clientY, px: pos[0], py: pos[1], moved: false,
    ox: r > br ? b.height * r - b.width : 0, oy: r < br ? b.width / r - b.height : 0 };
  try { img.setPointerCapture(e.pointerId); } catch (x) { /* drag still works without it */ }
});
document.addEventListener('pointermove', function (e) {
  if (!drag) return;
  var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
  var px = drag.ox ? Math.min(100, Math.max(0, drag.px - dx / drag.ox * 100)) : 50;
  var py = drag.oy ? Math.min(100, Math.max(0, drag.py - dy / drag.oy * 100)) : 50;
  drag.img.style.objectPosition = px.toFixed(1) + '% ' + py.toFixed(1) + '%';
});
document.addEventListener('pointerup', function () {
  var d = drag; drag = null;
  if (d && d.moved) saveFrame(d.img, false);
});
document.addEventListener('dblclick', function (e) {
  var img = e.target.closest('[data-pan] img'); if (!img) return;
  img.style.objectPosition = ''; saveFrame(img, true);
});
function saveFrame(img, centre) {
  var p = (img.style.objectPosition || '50% 50%').split(' ').map(parseFloat);
  var note = img.closest('.card').querySelector('.pan-note'), w = work('Saving the framing…');
  fetch(base + 'frame', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ src: img.dataset.src, x: centre ? null : p[0], y: centre ? null : p[1] }) })
    .then(function (r) { if (!r.ok) throw new Error(r.status); w.done('Framing saved'); if (note) note.textContent = centre ? 'Centred again. Saved.' : 'Framing saved. It is cropped like this when it posts.'; })
    .catch(function (e) { w.fail("Couldn't save the framing", e.message); if (note) note.textContent = "Couldn't save the framing."; });
}
document.addEventListener('click', function (e) {
  var b = e.target.closest('.swipe .nav'); if (!b) return;
  var s = b.parentElement.querySelector('.strip');
  s.scrollBy({ left: Number(b.dataset.dir) * s.clientWidth, behavior: 'smooth' });
});
document.addEventListener('scroll', function (e) {
  var s = e.target; if (!s.classList || !s.classList.contains('strip')) return;
  var w = s.parentElement, n = s.querySelectorAll('img,video').length, i = Math.round(s.scrollLeft / s.clientWidth);
  w.querySelector('.i').textContent = i + 1;
  w.querySelector('.prev').hidden = i === 0; w.querySelector('.next').hidden = i >= n - 1;
  s.querySelectorAll('video').forEach(function (v, k) { if (k !== i) v.pause(); });
}, true);
var timers = {}, chain = Promise.resolve();
function lenOf(ta) {
  var n = Array.from(ta.value.trim()).length, l = ta.closest('.editor').querySelector('.len');
  if (l) l.textContent = n + ' characters';
}
function status(ch, text, err) {
  document.querySelectorAll('.card[data-channel="' + ch + '"] .saved').forEach(function (s) { s.textContent = text; s.classList.toggle('err', !!err); });
}
// Text that's the same as the post text isn't saved: a copy of it would stop later edits in Ghost reaching this channel
function save(ch, text, ta) {
  var same = ta && text.trim() === (ta.dataset.auto || '').trim();
  if (same) text = '';
  var url = location.pathname.replace(/[/]?$/, '/') + 'custom';
  document.querySelectorAll('.card[data-channel="' + ch + '"]').forEach(function (c) { c.classList.add('busy'); });
  chain = chain.then(function () {
    var w = work('Saving the text…');
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel: ch, text: text }) })
      .then(function (r) {
        return r.text().then(function (t) {
          if (r.ok) return t;
          var msg = r.status; try { msg = JSON.parse(t).error || msg; } catch (e) {} throw new Error(msg);
        });
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('.card[data-channel="' + ch + '"]').forEach(function (nc) {
          var oc = document.querySelector('.card[data-label="' + nc.dataset.label + '"]'); if (!oc) return;
          ['.mock', '.counts', 'h2'].forEach(function (sel) { var a = oc.querySelector(sel), b = nc.querySelector(sel); if (a && b) a.replaceWith(b); });
          fitAll();
        });
        var n = document.querySelector('.notes'), nn = doc.querySelector('.notes');
        if (n && nn) n.replaceWith(nn); else if (n) n.remove();
        status(ch, text ? 'Saved' : same ? 'Same as the post text, so it follows the post' : 'Using the post text');
        w.done('Text saved');
      })
      .catch(function (e) { status(ch, "Couldn't save: " + e.message, true); w.fail("Couldn't save the text", e.message); })
      .then(function () { document.querySelectorAll('.card[data-channel="' + ch + '"]').forEach(function (c) { c.classList.remove('busy'); }); });
  });
}
document.addEventListener('change', function (e) {
  var cb = e.target.closest('[data-custom]'); if (!cb) return;
  var box = cb.closest('.editor').querySelector('.box'), ta = box.querySelector('textarea');
  box.hidden = !cb.checked; clearTimeout(timers[cb.dataset.custom]);
  if (cb.checked) { ta.focus(); lenOf(ta); }
  save(cb.dataset.custom, cb.checked ? ta.value : '', cb.checked ? ta : null);
});
document.addEventListener('input', function (e) {
  if (e.target.matches('[data-hook]')) {
    var o = e.target.closest('.card').querySelector('[data-hook-over]');
    if (o) { o.textContent = e.target.value.trim(); o.hidden = !o.textContent; }
  }
  if (e.target.matches('[data-story-caption]')) {
    var c = e.target.closest('.card'), so = c.querySelector('[data-story-cap-over]');
    if (so) { so.textContent = e.target.value.trim(); so.hidden = !so.textContent; }
  }
  var ta = e.target.closest('textarea[data-channel]'); if (!ta) return;
  var ch = ta.dataset.channel; lenOf(ta); status(ch, 'Saving…');
  clearTimeout(timers[ch]); timers[ch] = setTimeout(function () { save(ch, ta.value, ta); }, 700);
});
document.querySelectorAll('textarea[data-channel]').forEach(lenOf);
// The Listen link (draft previews): saved, then the page reloads, since every card and notification uses it
function saveListen(url) {
  saveMore('listen', { url: url }, document.querySelector('.listen .lsaved'));
}
document.addEventListener('click', function (e) {
  if (e.target.matches('[data-story-now]')) saveMore('story-at', { at: '' }, document.querySelector('.tsaved'));
});
// The Story's time: saved (and the page reloaded) only once you're done with it, so a change part-way through
// doesn't close the date picker: 3 s after the last change while the box isn't in use, when you leave it, or on Enter
var storyAt = document.querySelector('[data-story-at]'), storyWait = null, storyFill = '';
// An empty box (a draft with no time: the Story goes with the post) opens on today (user asked, 2026-12-11), in the
// site's time zone, at the next quarter hour; left as it was, it empties again and nothing is saved
function storyToday() {
  var t = new Date(Math.ceil(Date.now() / 900000) * 900000);
  try {
    return t.toLocaleString('sv-SE', { timeZone: storyAt.dataset.tz || undefined, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(' ', 'T').slice(0, 16);
  } catch (e) { return ''; }
}
function saveStoryAt(enter) {
  clearTimeout(storyWait);
  if (!storyAt) return;
  if (storyFill && storyAt.value === storyFill && !enter) { storyAt.value = ''; storyFill = ''; return; }
  storyFill = '';
  if (storyAt.value === storyAt.defaultValue) return;
  saveMore('story-at', { at: storyAt.value }, document.querySelector('.tsaved'));
}
function storyAtLater() {
  clearTimeout(storyWait);
  storyWait = setTimeout(function () { if (document.activeElement === storyAt) storyAtLater(); else saveStoryAt(); }, 3000);
}
if (storyAt) {
  var said = document.querySelector('.tsaved');
  ['input', 'change'].forEach(function (ev) {
    storyAt.addEventListener(ev, function () {
      storyFill = '';
      if (said && storyAt.value !== storyAt.defaultValue) { said.textContent = 'Saves when you click away (or press Enter)'; said.classList.remove('err'); }
      storyAtLater();
    });
  });
  storyAt.addEventListener('focus', function () {
    if (!storyAt.value && (storyFill = storyToday())) { storyAt.value = storyFill; storyAt.min = storyFill.slice(0, 10) + 'T00:00'; }
  });
  storyAt.addEventListener('blur', function () { saveStoryAt(false); });
  storyAt.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveStoryAt(true); } });
}
// Share again now (a published post): on the networks ticked, asking once and naming them; the share itself takes minutes
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-share]'); if (!b) return;
  var said = document.querySelector('.again .said');
  var ticked = [].slice.call(document.querySelectorAll('[data-share-on]:checked'));
  if (!ticked.length) { said.textContent = 'Tick at least one network.'; said.classList.add('err'); return; }
  var names = ticked.map(function (t) { return t.getAttribute('data-name'); }).join(', ');
  if (!confirm(b.getAttribute('data-confirm').replace('{networks}', names))) return;
  b.disabled = true; said.textContent = 'Starting…'; said.classList.remove('err');
  var w = work('Starting the share…');
  fetch(location.pathname.replace(/[/]?$/, '/') + 'share', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ networks: ticked.map(function (t) { return t.value; }) }) })
    .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); }, function () { if (!r.ok) throw new Error(r.status); }); })
    .then(function () { said.innerHTML = b.getAttribute('data-done'); w.done('Share started'); })
    .catch(function (err) { b.disabled = false; said.textContent = "Couldn't share it: " + err.message; said.classList.add('err'); w.fail("Couldn't share it", err.message); });
});
// A cover picked or uploaded: the answer is the page re-rendered, whose cover cards (each card's covers, its mock-up)
// and notifications replace these, so the page isn't reloaded (a reload waited for every image and the video again)
var coverChain = Promise.resolve(), coverWaiting = 0; // (only the last answer is swapped in: an earlier one would untick a later pick)
function coverSave(what, init, label) {
  // (the card's own covers row: the one there when the answer comes)
  function say(t, err) { var said = document.querySelector('.card[data-label="' + label + '"] .vsaved'); if (said) { said.textContent = t; said.classList.toggle('err', !!err); } }
  say(what === 'cover' ? 'Saving…' : 'Uploading…');
  var w = work(what === 'cover' ? 'Saving the cover…' : 'Uploading your picture…');
  coverWaiting++;
  coverChain = coverChain.then(function () {
    return fetch(location.pathname.replace(/[/]?$/, '/') + what, init)
      .then(function (r) {
        return r.text().then(function (t) {
          if (r.ok) return t;
          var msg = r.status; try { msg = JSON.parse(t).error || msg; } catch (e) {} throw new Error(msg);
        });
      })
      .then(function (html) {
        w.done(what === 'cover' ? 'Cover saved' : 'Picture uploaded');
        if (--coverWaiting) return;
        var doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('.card .cover-ed').forEach(function (ne) {
          var nc = ne.closest('.card'), oc = document.querySelector('.card[data-label="' + nc.dataset.label + '"]'); if (!oc) return;
          ['.cover-ed', '.mock'].forEach(function (sel) { var a = oc.querySelector(sel), b = nc.querySelector(sel); if (a && b) a.replaceWith(b); });
        });
        fitAll();
        var n = document.querySelector('.notes'), nn = doc.querySelector('.notes');
        if (n && nn) n.replaceWith(nn); else if (n) n.remove();
        say('Saved');
      })
      .catch(function (e) { coverWaiting--; say("Couldn't save: " + e.message, true); w.fail("Couldn't save the cover", e.message); });
  });
}
// one of the pictures: ticked and shown as the video's poster straight away, then saved
function pickCover(input) {
  var card = input.closest('.card');
  card.querySelectorAll('.cover-ed .cover').forEach(function (l) { l.classList.toggle('on', l.contains(input)); });
  var v = card.querySelector('.mock video');
  if (v) { if (input.value) v.poster = input.value; else v.removeAttribute('poster'); }
  coverSave('cover', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ network: input.dataset.cover, src: input.value }) }, card.dataset.label);
}
// an uploaded cover: the picture itself goes, and the bridge puts it in Ghost's images
function uploadCover(input) {
  var file = input.files[0], said = input.closest('.card').querySelector('.vsaved');
  if (file.size > 20 * 1024 * 1024) { said.textContent = "Couldn't save: the picture is over 20 MB"; said.classList.add('err'); return; }
  coverSave('cover-upload', { method: 'POST',
    headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name), 'X-Network': input.dataset.coverUpload }, body: file }, input.closest('.card').dataset.label);
}
// Saves that change the cards and notifications: then the page reloads
function saveMore(what, body, said) {
  function say(t, err) { if (said) { said.textContent = t; said.classList.toggle('err', !!err); } }
  say('Saving…');
  var w = work('Saving…');
  fetch(location.pathname.replace(/[/]?$/, '/') + what, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body) })
    .then(function (r) {
      if (r.ok) { w.say('Saved. Drawing the preview again…'); return location.reload(); }
      return r.json().then(function (j) { throw new Error(j.error || r.status); }, function () { throw new Error(r.status); });
    })
    .catch(function (e) { say("Couldn't save: " + e.message, true); w.fail("Couldn't save", e.message); });
}
document.addEventListener('change', function (e) {
  var other = document.querySelector('[data-listen-other]');
  if (e.target.matches('[data-listen]')) {
    if (e.target.value === 'other') { other.hidden = false; other.focus(); if (other.value.trim()) saveListen(other.value.trim()); return; }
    other.hidden = true; saveListen(e.target.value);
  } else if (e.target === other && other.value.trim()) saveListen(other.value.trim());
  else if (e.target.matches('[data-sticker-on]')) {
    e.target.closest('.editor').querySelector('.box').hidden = !e.target.checked;
    saveMore('sticker', { on: e.target.checked }, document.querySelector('.ssaved'));
  } else if (e.target.matches('[data-sticker-link]')) {
    var addr = document.querySelector('[data-sticker-other]');
    if (e.target.value === 'other') { addr.hidden = false; addr.focus(); if (addr.value.trim()) saveMore('sticker', { link: addr.value.trim() }, document.querySelector('.ssaved')); return; }
    addr.hidden = true; saveMore('sticker', { link: e.target.value }, document.querySelector('.ssaved'));
  } else if (e.target.matches('[data-sticker-other]') && e.target.value.trim()) saveMore('sticker', { link: e.target.value.trim() }, document.querySelector('.ssaved'));
  else if (e.target.matches('[data-sticker]')) saveMore('sticker', { text: e.target.value.trim() }, document.querySelector('.ssaved'));
  else if (e.target.matches('[data-cover]')) pickCover(e.target);
  else if (e.target.matches('[data-cover-upload]') && e.target.files[0]) uploadCover(e.target);
  else if (e.target.matches('[data-hook]')) {
    saveMore('hook', { network: e.target.dataset.hook, text: e.target.value.trim() }, e.target.closest('.editor').querySelector('.hsaved'));
  } else if (e.target.matches('[data-story-caption]')) saveMore('story-caption', { text: e.target.value.trim() }, document.querySelector('.csaved'));
});
// Extra notifications: all of them saved together, in order, as you type (and on adding or removing one); the
// answer is the page re-rendered, whose notifications replace these
var xChain = Promise.resolve(), xTimer = null;
function extrasSave() {
  clearTimeout(xTimer);
  var box = document.querySelector('.extras'); if (!box) return;
  var said = box.querySelector('.xsaved');
  var items = [].map.call(box.querySelectorAll('.xlist .xrow'), function (r) {
    return { label: r.querySelector('[data-x-label]').value, text: r.querySelector('[data-x-text]').value };
  });
  said.textContent = 'Saving…'; said.classList.remove('err');
  xChain = xChain.then(function () {
    var w = work('Saving the extra notifications…');
    return fetch(location.pathname.replace(/[/]?$/, '/') + 'extras', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items }) })
      .then(function (r) {
        return r.text().then(function (t) {
          if (r.ok) return t;
          var msg = r.status; try { msg = JSON.parse(t).error || msg; } catch (e) {} throw new Error(msg);
        });
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var n = document.querySelector('.notes'), nn = doc.querySelector('.notes');
        if (n && nn) n.replaceWith(nn); else if (nn) box.after(nn); else if (n) n.remove();
        said.textContent = 'Saved'; w.done('Extra notifications saved');
      })
      .catch(function (e) { said.textContent = "Couldn't save: " + e.message; said.classList.add('err'); w.fail("Couldn't save the extra notifications", e.message); });
  });
}
document.addEventListener('input', function (e) {
  if (!e.target.closest('.extras .xrow')) return;
  var said = document.querySelector('.xsaved'); said.textContent = 'Saving…'; said.classList.remove('err');
  clearTimeout(xTimer); xTimer = setTimeout(extrasSave, 900);
});
document.addEventListener('click', function (e) {
  var box = e.target.closest('.extras'); if (!box) return;
  var list = box.querySelector('.xlist'), add = box.querySelector('[data-x-add]');
  if (e.target.matches('[data-x-add]')) {
    list.appendChild(box.querySelector('template[data-x-row]').content.cloneNode(true));
    list.lastElementChild.querySelector('[data-x-label]').focus();
  } else if (e.target.matches('[data-x-remove]')) {
    var row = e.target.closest('.xrow'), empty = !row.querySelector('[data-x-label]').value.trim() && !row.querySelector('[data-x-text]').value.trim();
    row.remove();
    if (!empty) extrasSave();
  } else return;
  add.hidden = list.children.length >= Number(box.dataset.max);
});
})();`;

// activity: the address of the bridge's activity.json, for the corner popover (the staff pages only); uuid: the post
// this page is about (its own re-draw isn't listed: its save says so)
export const previewPage = (title, inner, { activity, uuid } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${PREVIEW_CSS}${activity ? ACTIVITY_CSS : ''}</style></head><body><main>${inner}</main>${sourceLink}${activity
  ? `<div id="activity" class="activity" data-url="${escAttr(activity)}"${uuid ? ` data-uuid="${escAttr(uuid)}"` : ''} role="status" aria-live="polite" hidden></div><script>${ACTIVITY_JS}</script>`
  : ''}<script>${PREVIEW_JS}</script></body></html>`;

// A notification's buttons: links for "view" ones (a draft's photo page isn't made yet, so it's just named)
const noteButtons = (n) => (n.actions?.length ? `<span class="buttons">Buttons: ${n.actions.map((a) =>
  (a.action === 'view' && !a.url.includes('<') ? `<a href="${escAttr(a.url)}" target="_blank" rel="noopener">${esc(a.label)}</a>` : esc(a.label))).join(' · ')}</span>` : '');

// The photo page a notification links for several photos: all of them in order, "Share all" (the phone's share
// sheet, which can hand them straight to Instagram or TikTok) and "Save" (one photo per tap). The photos are fetched first, so
// the tap shares at once (a share must follow a tap within seconds). Sharing files needs https and a phone
// browser (Chrome on Android, Safari on iPhone); elsewhere only saving is offered.
export function photosPage({ platform, title, photos, base }) {
  const ext = (u) => (/\.(jpe?g|png|gif|webp|avif|heic)$/i.exec(String(u).split('?')[0])?.[0] || '.jpg').toLowerCase();
  const shots = photos.map((u, i) => `<a href="${base}${i + 1}" download="photo-${i + 1}${ext(u)}">`
    + `<img src="${base}${i + 1}" alt="Photo ${i + 1}"><span class="n">${i + 1}</span></a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(`${platform} photos`)}</title>
<style>${PREVIEW_CSS}
main{max-width:640px}.acts{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}
.acts button{font:inherit;font-weight:600;padding:12px 18px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--text);cursor:pointer}
.acts button.main{background:#1d6ff2;border-color:#1d6ff2;color:#fff;flex:1}.acts button:disabled{opacity:.6;cursor:default}
.shots{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.shots a{position:relative;display:block}
.shots img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;display:block;background:var(--line)}
.shots .n{position:absolute;top:6px;left:6px;background:rgba(0,0,0,.6);color:#fff;font-size:12px;padding:1px 7px;border-radius:999px}
.shots a.done::after{content:"✓";position:absolute;top:6px;right:6px;background:#1f7a3f;color:#fff;font-size:12px;padding:1px 7px;border-radius:999px}
#msg:empty{display:none}#msg{margin:0 0 12px}</style></head><body><main>
<h1>${esc(platform)}: ${esc(title || '(no title)')}</h1>
<div class="meta">${photos.length} photos, in order${/instagram/i.test(platform) ? ', cropped for Instagram' : ''}. Copy the caption from the notification first.</div>
<div class="acts"><button type="button" class="main" id="share" disabled>Loading photos…</button><button type="button" id="save">Save</button></div>
<p id="msg" class="dim"></p>
<div class="shots">${shots}</div>
<p class="dim small">The Save button takes one photo per tap, in order. Or tap a photo to save just that one.</p></main>${sourceLink}
<script>(function () {
var share = document.getElementById('share'), save = document.getElementById('save'), msg = document.getElementById('msg');
var links = [].slice.call(document.querySelectorAll('.shots a')), files = null;
function say(t) { msg.textContent = t; }
Promise.all(links.map(function (a, i) {
  return fetch(a.href).then(function (r) {
    if (!r.ok) throw new Error('photo ' + (i + 1) + ': ' + r.status);
    return r.blob();
  }).then(function (b) { return new File([b], a.getAttribute('download'), { type: b.type }); });
})).then(function (list) {
  files = list;
  if (navigator.canShare && navigator.canShare({ files: list })) {
    share.disabled = false; share.textContent = 'Share all ' + list.length + ' photos';
  } else {
    share.hidden = true;
    say('This browser can’t share photos from here (it needs https, on a phone), so save them instead.');
  }
}).catch(function (e) { share.hidden = true; say('Couldn’t load the photos (' + e.message + '). Tap each one to open it.'); });
share.addEventListener('click', function () {
  navigator.share({ files: files }).catch(function (e) { if (e.name !== 'AbortError') say('Couldn’t share: ' + e.message); });
});
// One photo per tap, in order: browsers let a tap start one download (Firefox on Android drops the rest,
// Chrome asks first), so the button saves the next one each time and says which
var nextSave = 0;
function saveLabel() {
  save.textContent = nextSave < links.length ? 'Save photo ' + (nextSave + 1) + ' of ' + links.length : 'All ' + links.length + ' saved ✓';
}
save.addEventListener('click', function () {
  if (nextSave >= links.length) nextSave = 0; // tapped again after the last: start over
  links[nextSave].click();
  links[nextSave].classList.add('done');
  nextSave++;
  saveLabel();
});
saveLabel();
})();</script></body></html>`;
}

// Draft previews: which link becomes the featured link's line (found automatically, another link in the post,
// any address, or none), saved for the post by POST .../listen
function listenPicker(pv, s) {
  const { auto = null, links = [], chosen = '' } = pv.listen || {};
  const opt = (value, label, on) => `<option value="${escAttr(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  const listed = links.some((l) => l.url === chosen);
  const other = !!chosen && chosen !== 'none' && !listed;
  const label = words(s.FEATURED_LABEL);
  const options = [
    opt('', auto ? `Automatic: ${auto.name} (${auto.url})` : 'Automatic: none found in the post', !chosen),
    ...links.map((l) => opt(l.url, `${l.name}: ${l.url}`, l.url === chosen)),
    opt('none', `None: no ${label}`, chosen === 'none'),
    opt('other', 'Another address…', other),
  ];
  // the settings' lines as the posts show them, and the services in the order Automatic prefers them
  const shown = (line) => line.replace(/\s*\[url\]\s*/g, ' ').replace(/\[name\]/g, '…').trim();
  const names = [...new Set(s.FEATURED_DOMAINS.map((d) => s.SERVICE_NAMES[d] || d))];
  const order = names.length > 1 ? `${names[0]} first, then ${names.slice(1).join(', ')}` : names[0] || 'nothing';
  return `<div class="listen"><label for="listen-pick">${esc(s.FEATURED_LABEL)}</label>
    <select id="listen-pick" data-listen>${options.join('')}</select>
    <input type="url" data-listen-other placeholder="https://…" value="${escAttr(other ? chosen : '')}"${other ? '' : ' hidden'}>
    <span class="lsaved" aria-live="polite"></span>
    <div class="hint">Bluesky and Threads get a "${esc(shown(s.FEATURED_LINE))}" line with it, Instagram and TikTok
    "${esc(shown(s.FEATURED_BIO_LINE))}", and a #bigdrop's link sticker points to it (unless its Story card says otherwise). Automatic picks ${esc(order)}
    (the order of FEATURED_DOMAINS).</div></div>`;
}

// Draft previews: the extra notifications (pv.custom.extras: [{label, text}]), each sent with a Copy button after the
// share, for anything else whoever posts needs (a YouTube first comment...); saved as you type
function extrasEditor(pv, s) {
  const { EXTRAS_MAX = 10, EXTRA_LABEL_MAX = 60, EXTRA_TEXT_MAX = 2000 } = s;
  const items = pv.custom?.extras || [];
  const row = (x = {}) => `<div class="xrow"><input type="text" class="line" data-x-label maxlength="${EXTRA_LABEL_MAX}" spellcheck="true"`
    + ` placeholder="What it is (e.g. YouTube first comment)" aria-label="What it is" value="${escAttr(x.label || '')}">`
    + `<textarea data-x-text rows="3" maxlength="${EXTRA_TEXT_MAX}" spellcheck="true" placeholder="The text to copy" aria-label="The text to copy">${esc(x.text || '')}</textarea>`
    + '<button type="button" class="xremove" data-x-remove>Remove</button></div>';
  return `<div class="extras" data-max="${EXTRAS_MAX}"><h2>Extra notifications</h2><span class="lsaved xsaved" aria-live="polite"></span>
    <div class="hint">Anything else to send whoever posts: each comes as its own notification with a Copy button, after the
    post's other notifications (a YouTube first comment, a comment to pin, a reply…). Saves as you type.</div>
    <div class="xlist">${items.map(row).join('')}</div><template data-x-row>${row()}</template>
    <button type="button" class="xadd" data-x-add${items.length >= EXTRAS_MAX ? ' hidden' : ''}>+ Add a notification</button></div>`;
}

// s: the bridge's settings the cards show (limits, channel ids, tags...), see PREVIEW_SETTINGS there
// a network's on-screen hook: custom.hooks[network], or an older custom.hook (one text for both); share/content's
// hookOf is the same (this file imports nothing of the bridge's)
function hookOf(custom, network) {
  const h = custom?.hooks;
  return h && network in h ? h[network] : custom?.hook || '';
}

// a draft's video copy, made in the background (share/media.mjs's prepareVideo)
const FIT_STATE = { ready: '; made, ready to share', making: '; being made now, in the background',
  failed: '; making it ahead failed, so it\'s made when shared' };
export function renderPreview(pv, s) {
  const { BIG_DROP_TAG, STORY_TAG } = s;
  const post = pv.post;
  const m = pv.media;
  const flags = [
    m ? `Media: ${m.audiogram ? 'audio clip (rendered from the audio card)' : m.kind === 'image' && m.count > 1 ? `${m.count} images` : m.kind}${m.fixed ? ` (made to fit every network: ${m.fixed}${FIT_STATE[m.fitState] || ''})` : m.fitState === 'checking' ? ' (still being read, in the background: reload in a minute to see whether it needs making to fit)' : ''}` : 'Media: none',
    pv.bigDrop && `${BIG_DROP_TAG}`, pv.asStory && `${STORY_TAG}`,
    pv.listen && !pv.draft && `${words(s.FEATURED_LABEL)}: ${(pv.listen.chosen ? 'picked: ' : '') + (pv.listen.chosen === 'none' ? 'none'
      : pv.listen.chosen ? pv.listen.chosen : pv.listen.auto ? `${pv.listen.auto.name}` : 'none')}`,
  ].filter(Boolean);
  const cards = pv.entries.map((e) => previewCard(e, pv, s)).join('')
    || '<p>Nothing would be posted. The log below says why.</p>';
  const notes = pv.notes.length ? `<div class="notes"><h2>ntfy notifications you'd get</h2>${pv.notes.map((n) =>
    `<div class="note"><b>${esc(n.title || '')}</b>\n${richText(n.message || '', { links: true })}${noteButtons(n)}</div>`).join('')}</div>` : '';
  const status = { draft: 'a draft', scheduled: 'scheduled', published: 'published' }[post.status] || post.status;
  const published = pv.draft && post.status === 'published';
  const when = (t) => esc(new Date(t).toLocaleString('en-GB', { timeZone: s.SITE_TIMEZONE, dateStyle: 'medium', timeStyle: 'short' }));
  const banner = !pv.draft ? '' : published
    ? `<div class="banner">Nothing has been posted. This is what the bridge would post if you shared this post again now
      (as Ghost has it).${pv.shared ? ` It was shared on ${when(pv.shared)}.` : ' The bridge hasn\'t shared it.'}
      <a href="">Refresh</a> after saving changes in Ghost.</div>`
    : `<div class="banner">Nothing has been posted. This is what the bridge would do if this post (${esc(status)},
      as last saved) were published now.${pv.shared ? ` It was already shared on ${when(pv.shared)},
      so publishing it again wouldn't post it again.` : ''} <a href="">Refresh</a> after saving changes in Ghost.</div>`;
  // what it would post, a box for each card (a channel's feed post, and its Story apart), all ticked
  const going = [...new Map(pv.entries.filter((e) => e.status !== 'skip').map((e) => [e.label,
    `${(PLATFORMS[e.idf] || { name: e.idf }).name}${e.label.endsWith(':story') ? ' Story' : ''}`]))];
  const boxes = going.map(([idf, name]) => `<label><input type="checkbox" data-share-on value="${escAttr(idf)}" data-name="${escAttr(name)}" checked> ${esc(name)}</label>`).join('');
  const again = !published || !going.length ? '' : `<div class="again"><h2>${pv.shared ? 'Share it again' : 'Share it'}</h2>
    <p>${s.DRY_RUN ? 'This bridge is a dry run: it writes a preview and posts nothing. ' : ''}Posts it now on the networks ticked,
    as shown above, and sends their notifications. ${pv.shared ? 'What it posted before stays up: delete that on each network first. ' : ''}Ghost's
    email newsletter isn't sent again.</p>
    <div class="nets">${boxes}</div>
    <button type="button" data-share data-confirm="${escAttr(`Share "${post.title || 'this post'}" ${pv.shared ? 'again ' : ''}on {networks} now?`)}"
      data-done="${escAttr(`Sharing it now. It takes a few minutes; the bridge's notifications come as usual. <a href="../">Back to the Social queue</a>`)}">${pv.shared ? 'Share again now' : 'Share now'}</button><span class="said"></span></div>`;
  const openLink = pv.draft ? pv.ghostPreview : post.url;
  return previewPage(`${pv.draft ? 'Social preview' : 'Preview'}: ${post.title || 'post'}`, `
    <h1>${esc(post.title || '(no title)')}</h1>
    <div class="meta"><span>${esc(pv.at.toLocaleString('en-GB'))}</span>
    ${openLink ? `<span><a href="${escAttr(openLink)}" target="_blank" rel="noopener">Open the post</a></span>` : ''}
    ${flags.map((f) => `<span>${esc(f)}</span>`).join('')}<span><a href="${pv.draft ? '../' : './'}">${pv.draft ? 'Social queue' : 'All previews'}</a></span></div>
    ${banner}${pv.draft && pv.listen ? listenPicker(pv, s) : ''}<div class="grid">${cards}</div>${pv.draft ? extrasEditor(pv, s) : ''}${notes}${again}
    <details class="log"><summary>Bridge log</summary><pre>${esc(pv.log.map((l, i) => (pv.logAt?.[i] != null
      ? `${(pv.logAt[i] / 1000).toFixed(1).padStart(5)}s  ` : '') + l).join('\n'))}</pre></details>`,
  pv.draft && pv.base ? { activity: `${pv.base}/activity.json`, uuid: post.uuid } : {});
}

// The Social queue page (/ghost/social-preview/): the site's published posts, newest first, and what the bridge did with
// each on every network (posted.json's results; `earlier` for the shares before). Each opens the post's Social preview,
// which has "Share again now". Above them, on the first page, the scheduled posts and drafts, each opening its Social
// preview. d: { posts: [{ uuid, title, url, published_at, shared, sharing }], scheduled, drafts: [{ uuid, title,
// published_at, updated_at }], page, next, dryRun, timeZone, activity (activity.json's address: the corner popover) }
const DID = { ok: 'posted', manual: 'in the app', error: 'error', 'dry-run': 'dry run' };
export function sharedPage(d) {
  const when = (t) => esc(new Date(t).toLocaleString('en-GB', { timeZone: d.timeZone, dateStyle: 'medium', timeStyle: 'short' }));
  const now = d.now ?? Date.now();
  // a Story set for its own time that hasn't come yet: still to go out (Postiz's schedule) or to post (your reminder then)
  const how = (results = {}, storyAt) => Object.entries(results).map(([label, r]) => {
    const [idf, story] = label.split(':');
    const name = `${(PLATFORMS[idf] || { name: idf }).name}${story ? ' Story' : ''}`;
    const later = story && storyAt && Date.parse(storyAt) > now && (r === 'ok' || r === 'manual');
    const did = later ? (r === 'ok' ? `not yet, posts itself ${when(storyAt)}` : `not yet, your reminder comes ${when(storyAt)}`) : esc(DID[r] || r);
    return `<span class="${r === 'error' ? 'error' : later ? 'later' : ''}">${esc(name)}: ${did}</span>`;
  }).join(', ');
  const items = d.posts.map((p) => {
    const sh = p.shared;
    const state = p.sharing ? 'Being shared now…'
      : sh ? `Shared ${when(sh.at)}${sh.earlier?.length ? ` (shared ${sh.earlier.length + 1} times in all)` : ''}: ${how(sh.results, sh.storyAt)}`
      : 'Not shared by the bridge';
    return `<li><a href="${escAttr(p.uuid)}/">${esc(p.title || '(no title)')}</a>
      <span class="dim"> · published ${when(p.published_at)}</span><span class="how dim">${state}</span></li>`;
  });
  const coming = (posts, label, at) => (posts?.length ? `<h2>${label}</h2><ul class="list">${posts.map((p) =>
    `<li><a href="${escAttr(p.uuid)}/">${esc(p.title || '(no title)')}</a><span class="dim"> · ${at(p)}</span></li>`).join('')}</ul>` : '');
  const ahead = coming(d.scheduled, 'Scheduled', (p) => `goes out ${when(p.published_at)}`)
    + coming(d.drafts, 'Drafts', (p) => `last edited ${when(p.updated_at)}`);
  const pages = [d.page > 1 && `<a href="?page=${d.page - 1}">Newer posts</a>`, d.next && `<a href="?page=${d.next}">Older posts</a>`]
    .filter(Boolean).join(' · ');
  return previewPage('Social queue', `<h1>Social queue</h1>
    <div class="meta">What the bridge will post and what it posted on each network${d.dryRun ? ' (this bridge is a dry run: it posts nothing)' : ''}.
    Open a post for its Social preview: what a scheduled post or a draft will post, or a published one, to share it again. <a href="boosts/">Boosts</a> (what paid posts cost) · <a href="/ghost/">Ghost Admin</a></div>
    ${ahead}${ahead ? '<h2>Published</h2>' : ''}
    ${items.length ? `<ul class="list">${items.join('')}</ul>` : '<p>No published posts yet.</p>'}
    ${pages ? `<div class="pages">${pages}</div>` : ''}`, { activity: d.activity });
}
