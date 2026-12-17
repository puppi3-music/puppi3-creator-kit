// share/share.mjs: sharing one published post (handlePost): which channels, what media, each caption, auto-post or a
// draft + ntfy for Instagram/TikTok, and recording it. Previews run the same code with everything dry.
// Also GET /upnext.json (upNextDoc): Ghost's scheduled posts and where each will go, by the same rules.

import { CHANNELS, SKIP_TAG, BIG_DROP_TAG, BIG_DROP_AUTO_STORY, MUSIC_MODE, AUTOPOST_TAG, MANUALPOST_TAG, STORY_TAG,
  MANUAL_DRAFTS, DRAFT_TAG, ONLY_PUBLIC, TEXT_SOURCE, INCLUDE_TITLE, EXCERPT_TAG, CUSTOM_CHANNELS, SHARE_VIDEO, GALLERY,
  MAX_IMAGES, TIKTOK_METHOD, TIKTOK_PRIVACY, NTFY_URL, NOTIFY_ERRORS, AUDIOGRAM, INSTAGRAM_IDS, TIKTOK_IDS,
  IMAGE_LIMITS, previewStore, log, isDry, loadState, recordShared, loadCustom, channelKey, DRAFT_BASE, DRAFT_PREVIEWS,
  GHOST_API_URL, SITE_TIMEZONE } from '../config.mjs';
import { postiz, postizChannels, uploadMedia, ghostToken, ghostSiteOrigin } from '../services.mjs';
import { notify, notifyBigDrop, notifyManual, notifyCover, notifyHook, notifyExtras, moveLater, STORY_GAP_MS, ntfySends } from './ntfy.mjs';
import { bodyText, findVideo, findAudio, findGalleryImages, postLinks, findListenLink, chosenListen, splitHashtags,
  channelText, buildLines, buildContent, campaignOf, stickerLink, tagLink, findCoverImages, hookOf, coverOf } from './content.mjs';
import { uploadAsJpeg, fitImages, fitContext, fitVideo, makeAudiogram, POSTABLE, IMAGE_RULES, pathOf } from './media.mjs';

function settingsFor(identifier, { story = false } = {}) {
  // Instagram: video -> Reel automatically; story -> Story (image or video)
  if (INSTAGRAM_IDS.includes(identifier)) return { post_type: story ? 'story' : 'post' };
  if (TIKTOK_IDS.includes(identifier)) {
    return {
      privacy_level: TIKTOK_PRIVACY,
      duet: false,
      stitch: false,
      comment: true,
      autoAddMusic: 'no',
      brand_content_toggle: false,
      brand_organic_toggle: false,
      video_made_with_ai: false,
      content_posting_method: TIKTOK_METHOD,
    };
  }
  return {};
}

// Instagram/TikTok: auto-post, or a draft + ntfy for you to finish in the app (IG_TIKTOK_MODE, #autopost/#manualpost)
export function musicRouting(tags, kind, audiogram) {
  const forceAuto = tags.includes(AUTOPOST_TAG);
  const forceManual = tags.includes(MANUALPOST_TAG);
  const hasSound = kind === 'video';
  const auto = forceManual ? false
    : forceAuto ? true
    : MUSIC_MODE === 'auto' ? true
    : MUSIC_MODE === 'manual' ? false
    : hasSound;
  const why = forceManual ? MANUALPOST_TAG : forceAuto ? AUTOPOST_TAG
    : MUSIC_MODE !== 'audio' ? 'the IG_TIKTOK_MODE setting'
    : hasSound ? (audiogram ? 'post has an audio card' : 'post has a video') : 'post has no sound';
  return { auto, why };
}

// Up next's notes: a link without https:// and www. (query kept: a YouTube link is its ?v=), cut short if very long;
// a time in the site's own zone; a network's own name
const shortLink = (u) => {
  const s = String(u).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return s.length > 48 ? `${s.slice(0, 47)}…` : s;
};
const localTime = (t) => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? t : d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', timeZone: SITE_TIMEZONE });
};
const NET_NAMES = { bluesky: 'Bluesky', threads: 'Threads', instagram: 'Instagram', tiktok: 'TikTok', x: 'X',
  facebook: 'Facebook', linkedin: 'LinkedIn', mastodon: 'Mastodon', youtube: 'YouTube' };
const netName = (c) => NET_NAMES[c] || c[0].toUpperCase() + c.slice(1);

// Up next's Notes: one per line, each with a dot, so they stay apart even where a viewer folds the line breaks
export function upNextNotes({ channels, routing, campaign, custom }) {
  const notes = [];
  if (channels.some((i) => INSTAGRAM_IDS.includes(i.identifier) || TIKTOK_IDS.includes(i.identifier))) {
    notes.push(`Instagram/TikTok: ${routing.auto ? 'post themselves' : 'you post in the app'} (${routing.why})`);
  }
  if (campaign) notes.push(`Campaign: ${campaign}`);
  const own = CUSTOM_CHANNELS.filter((c) => custom[c]);
  if (own.length) notes.push(`Own text for ${own.map(netName).join(', ')}`);
  if (custom.listen) notes.push(`Listen link: ${custom.listen === 'none' ? 'none' : shortLink(custom.listen)}`);
  if (typeof custom.storyLink === 'boolean') notes.push(`Story sticker ${custom.storyLink ? 'on' : 'off'}`);
  if (custom.stickerLink) notes.push(`Sticker link: ${custom.stickerLink === 'none' ? 'none' : shortLink(custom.stickerLink)}`);
  if (custom.sticker) notes.push(`Sticker text: "${custom.sticker}"`);
  if (custom.storyAt) notes.push(`Instagram Story: ${localTime(custom.storyAt)}`);
  if (custom.storyCaption) notes.push('Story caption set');
  for (const [net, name] of [['instagram', 'Instagram'], ['tiktok', 'TikTok']]) {
    if (hookOf(custom, net)) notes.push(`${name} on-screen hook: "${hookOf(custom, net)}"`);
  }
  const extras = (custom.extras || []).filter((x) => x?.text);
  if (extras.length) notes.push(`Extra notifications: ${extras.map((x) => x.label || 'Note').join(', ')}`);
  return notes.map((n) => `• ${n}`).join('\n');
}

// ---------- main handler ----------
// again: shared even though posted.json has it (the Social queue page's "Share again now"); the new entry keeps
// the earlier shares in `earlier`. only: just these, by the Social preview's card labels (a channel's identifier for its
// feed post, `<identifier>:story` for its Story, the #bigdrop one by hand included); the others' results are kept as they were
export async function handlePost(post, { again = false, only = null } = {}) {
  const wants = (label) => !only || only.includes(label);
  const id = post.id;
  const title = (post.title || '').trim();
  const url = post.url;
  const excerpt = (post.custom_excerpt || post.excerpt || '').replace(/\s+/g, ' ').trim();
  const tags = (post.tags || []).map((t) => (t.name || '').toLowerCase());
  const useExcerpt = TEXT_SOURCE === 'excerpt' || (tags.includes(EXCERPT_TAG) && excerpt);
  const fullBody = bodyText(post.html);
  const body = useExcerpt ? '' : fullBody;
  // with #useexcerpt, keep the hashtags from the end of your post text
  const bodyTags = splitHashtags(fullBody).hashtags;
  const excerptText = useExcerpt && bodyTags.length && !excerpt.includes('#')
    ? `${excerpt}\n\n${bodyTags.join(' ')}` : excerpt;
  // the words used in captions: your post text (or the Excerpt with #useexcerpt), else the excerpt, else the title
  const text = body || excerptText || (INCLUDE_TITLE ? '' : title);

  log(`Received "${title}" (${id})`);
  log(`  caption text: ${body ? 'post text' : excerpt ? `excerpt${useExcerpt && TEXT_SOURCE !== 'excerpt' ? ` (${EXCERPT_TAG})` : ''}` : 'title'}`);

  const draftPreview = previewStore.getStore()?.draft === true;
  if (post.status && post.status !== 'published' && !draftPreview) return log('  skip: not published');
  if (ONLY_PUBLIC && post.visibility && post.visibility !== 'public')
    return log(`  skip: visibility is ${post.visibility}`);
  if (tags.includes(SKIP_TAG)) return log(`  skip: has tag ${SKIP_TAG}`);
  if (!url || !title) return log('  skip: missing title or url');

  const custom = (await loadCustom())[id] || {};
  const customFor = (idf) => custom[channelKey(idf)] || '';
  const say = (idf) => ({ title, text: customFor(idf) || text, url, listen, campaign, custom: !!customFor(idf) });
  const own = CUSTOM_CHANNELS.filter((c) => custom[c]);
  if (own.length) log(`  modified text for: ${own.join(', ')}`);
  if (custom.frames) log(`  instagram framing set for ${Object.keys(custom.frames).length} photo(s)`);
  const stickerText = custom.sticker || '';
  // the Instagram Story's own caption (Social preview): Instagram's API takes no text with a Story, so it's for one
  // posted by hand (the reminder gives it to copy)
  const storyCaption = custom.storyCaption || '';
  if (storyCaption) log('  Story caption set on the Social preview');
  if (previewStore.getStore()) Object.assign(previewStore.getStore(), { custom });

  const state = await loadState();
  if (state[id] && !draftPreview && !again) return log(`  skip: already shared on ${state[id].at}`);
  if (state[id] && again) log(`  sharing again (first shared on ${state[id].at})`);
  if (state[id] && draftPreview) previewStore.getStore().shared = state[id].at;

  log('  looking up Postiz channels...');
  const all = await postizChannels();
  log(`  Postiz channels: ${all.map((i) => `${i.identifier}${i.disabled ? ' (disabled)' : ''}`).join(', ') || 'none'}`);
  const integrations = all.filter((i) => CHANNELS.includes(i.identifier) && !i.disabled && (!only || only.some((l) => l.split(':')[0] === i.identifier)));
  if (only) log(`  only: ${only.join(', ')}`);
  if (!integrations.length) return log(only ? '  none of those channels is connected' : '  no matching Postiz channels found - check CHANNELS');

  const bigDrop = tags.includes(BIG_DROP_TAG);
  const asStory = tags.includes(STORY_TAG);
  if (bigDrop) log(`  big drop (${BIG_DROP_TAG})`);
  // an Instagram Story you post by hand gets a sticker: #bigdrop's does, unless the Social preview says otherwise
  const storyLink = typeof custom.storyLink === 'boolean' ? custom.storyLink : bigDrop;
  if (typeof custom.storyLink === 'boolean') log(`  sticker ${storyLink ? 'on' : 'off'} (picked on the Social preview)`);
  if (stickerText) log(`  sticker text "${stickerText}"`);
  if (asStory) log(`  ${STORY_TAG}: Instagram gets a Story instead of a feed post`);
  const campaign = campaignOf(tags);
  if (campaign) log(`  campaign: links carry utm_campaign=${campaign}`);
  const links = postLinks(post.html, url);
  const autoListen = findListenLink(links);
  const listen = custom.listen ? chosenListen(custom.listen) : autoListen;
  if (previewStore.getStore()) Object.assign(previewStore.getStore(), { listen: { auto: autoListen, links, chosen: custom.listen || '' } });
  if (custom.listen) log(`  listen link picked on the Social preview: ${listen ? listen.url : 'none'}`);
  else if (listen) log(`  found ${listen.name} link: ${listen.url}`);
  // the sticker's link: the featured link, else the post; or picked on the Social preview: 'none' (a sticker of
  // text only) or any address (tagged when it's on the site, like the post's own)
  const autoSticker = stickerLink(listen, url, campaign);
  const onSite = (link) => { try { return new URL(link).host === new URL(url).host; } catch { return false; } };
  const chosenSticker = custom.stickerLink || '';
  const igSticker = chosenSticker === 'none' ? null : !chosenSticker ? autoSticker
    : onSite(chosenSticker) ? tagLink(chosenSticker, 'instagram', campaign) : chosenSticker;
  if (chosenSticker) log(`  sticker link: ${igSticker || 'none'} (picked on the Social preview)`);
  // the Instagram Story's own time, set on the Social preview (custom.storyAt, ISO): Postiz schedules a Story it posts
  // then, and the reminder for one you post by hand comes then. Gone by when the post is shared (or under a minute
  // after) = with the post; a draft preview of a scheduled post compares it with the post's own time
  const storyAtSet = custom.storyAt ? Date.parse(custom.storyAt) : NaN;
  const shareAt = Math.max(Date.now(), draftPreview && post.status === 'scheduled' ? Date.parse(post.published_at) || 0 : 0);
  const storyAt = storyAtSet > shareAt + 60_000 ? storyAtSet : null;
  if (custom.storyAt) log(storyAt ? `  Instagram Story at ${new Date(storyAt).toISOString()} (set on the Social preview)`
    : `  Instagram Story time ${custom.storyAt} has gone by: it goes with the post`);
  // postAt: the post's own time in Ghost (scheduled or published; a draft has none yet), the Story's by default
  // storyShared: a draft preview of a shared post, 'later' while its Story is still to come (a new time moves it:
  // moveStory), else 'out'
  const storyTime = { storyAt: custom.storyAt || '', storyLate: !!custom.storyAt && !storyAt,
    postAt: post.status === 'scheduled' || post.status === 'published' ? post.published_at || '' : '',
    storyShared: draftPreview && state[id] ? (storyToCome(state[id], custom) ? 'later' : 'out') : '' };
  // on, with something to add: a link, or (no link) its text
  const stickerOn = storyLink && !!(igSticker || stickerText);
  const stickerInfo = { stickerOn, stickerUrl: igSticker, stickerAuto: autoSticker, stickerPost: url, stickerChosen: chosenSticker, stickerText,
    stickerPicked: storyLink };
  // each channel's starting text for the preview's "Modify text" box (link addresses only where they can be tapped)
  if (previewStore.getStore()) {
    previewStore.getStore().autoText = Object.fromEntries(CUSTOM_CHANNELS.map((key) => [key, channelText(text, key, { url, listen, campaign })]));
  }

  // Pick the media: Ghost video > Ghost audio card (rendered clip) > feature image + gallery images
  let media = null;
  let images = []; // all the images, when the post shares images (media is the first)
  let kind = null;
  let audiogram = false;
  const videoUrl = SHARE_VIDEO ? findVideo(post.html, url) : null;
  if (videoUrl) {
    log(`  found video: ${videoUrl}`);
    // a video a network can't take (4K, FLAC audio, a camera's data track...) goes as a copy made to fit them all
    let fitted = null;
    try { fitted = await fitVideo(videoUrl, post.slug, { title: post.title, uuid: post.uuid }); }
    catch (e) { log(`  WARNING: couldn't make the video fit every network (${e.message}), so it goes as it is`); }
    if (fitted) { media = fitted; kind = 'video'; }
    else {
      try { media = await uploadMedia(videoUrl, 'video'); kind = 'video'; }
      catch (e) { log(`  WARNING: video upload failed: ${e.message}`); }
    }
  }
  // the Reel's and the TikTok's covers picked on the Social preview (coverOf: each its own): the video goes as it is
  // (neither API takes a cover image through Postiz), and notifyCover sends the picture to set in the app
  const covers = media ? { instagram: coverOf(custom, 'instagram'), tiktok: coverOf(custom, 'tiktok') } : { instagram: '', tiktok: '' };
  if (previewStore.getStore()) {
    // the pictures you uploaded for it join the post's images (custom.coverUploads: they stay to pick again, on either
    // card), and a picked one that's neither (an older upload) too, so it shows as picked
    const uploads = custom.coverUploads || [];
    const options = [...new Set([...findCoverImages(post.html, url, post.feature_image), ...uploads,
      ...[coverOf(custom, 'instagram'), coverOf(custom, 'tiktok')].filter(Boolean)])];
    previewStore.getStore().coverPick = { video: !!media, chosen: { instagram: coverOf(custom, 'instagram'), tiktok: coverOf(custom, 'tiktok') }, options, uploads };
  }
  if (!media && AUDIOGRAM && findAudio(post.html, url)) {
    try {
      // Instagram Stories take up to 60s of video
      const clip = await makeAudiogram(post, url, tags, { maxLength: asStory ? 60 : 90 });
      if (clip) { media = clip; kind = 'video'; audiogram = true; }
    } catch (e) {
      log(`  WARNING: couldn't make the audio clip: ${e.message}`);
    }
  }
  if (!media) {
    // the same image twice (e.g. the feature image in the gallery too) only counts once
    const same = (u) => u.replace(/\/size\/w\d+(h\d+)?\//, '/').split('?')[0];
    const gallery = GALLERY ? findGalleryImages(post.html, url) : [];
    const urls = [post.feature_image, ...gallery].filter(Boolean)
      .filter((u, i, all) => all.findIndex((v) => same(v) === same(u)) === i);
    if (gallery.length) log(`  found ${gallery.length} gallery image${gallery.length === 1 ? '' : 's'}`);
    if (urls.length > MAX_IMAGES) log(`  using the first ${MAX_IMAGES} of ${urls.length} images (MAX_IMAGES)`);
    // Postiz downloads each image during its request: up to 4 at a time, kept in order
    const todo = urls.slice(0, MAX_IMAGES);
    const done = new Array(todo.length);
    const conv = fitContext(); // for photos made into JPEGs here
    const label = (i) => (i === 0 && post.feature_image ? 'feature image' : `image ${i + 1}`);
    // a photo Postiz refuses, or uploads but can't post (AVIF/BMP/TIFF), goes as a JPEG made here instead
    const asJpeg = async (i, why) => {
      try { return await uploadAsJpeg(todo[i], conv, i); } catch (e) {
        log(`  WARNING: ${label(i)} left out: ${why}, and making it a JPEG failed too (${e.message})`);
        return null;
      }
    };
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
      while (next < todo.length) {
        const i = next++;
        try {
          done[i] = await uploadMedia(todo[i], 'image');
          if (!POSTABLE.test(pathOf(done[i].path))) done[i] = await asJpeg(i, `Postiz can't post ${pathOf(todo[i]).split('/').pop()}`);
        } catch (e) {
          log(`  ${label(i)}: Postiz refused it (${e.message.slice(0, 160)}), so it goes as a JPEG`);
          done[i] = await asJpeg(i, 'Postiz refused it');
        }
      }
    })).finally(conv.done);
    images = done.filter(Boolean);
    if (images.length) { media = images[0]; kind = 'image'; }
  }
  // Each platform's photos, up to its limit, made to fit its rules (IMAGE_RULES): Instagram's feed photos
  // also cropped to one shape at your framing, a Story only the first photo, uncropped
  const uses = (ids) => integrations.some((i) => ids.includes(i.identifier));
  const fit = fitContext();
  const [igFeed, igStory, threadsImages, tiktokImages] = kind !== 'image' ? [[], [], [], []] : await Promise.all([
    uses(INSTAGRAM_IDS) ? fitImages(images.slice(0, IMAGE_LIMITS.instagram), IMAGE_RULES.instagram, fit, { shape: 'first', frames: custom.frames || {} }) : [],
    uses(INSTAGRAM_IDS) && (asStory || bigDrop) ? fitImages(images.slice(0, 1), IMAGE_RULES.instagram, fit) : [],
    uses(['threads']) ? fitImages(images.slice(0, IMAGE_LIMITS.threads), IMAGE_RULES.threads, fit) : [],
    uses(TIKTOK_IDS) ? fitImages(images.slice(0, IMAGE_LIMITS.tiktok), IMAGE_RULES.tiktok, fit) : [],
  ]).finally(fit.done);
  const imagesFor = (idf, story) => {
    if (INSTAGRAM_IDS.includes(idf)) return story ? igStory : igFeed;
    if (idf === 'threads') return threadsImages;
    if (TIKTOK_IDS.includes(idf)) return tiktokImages;
    return images.slice(0, story ? 1 : IMAGE_LIMITS[idf] ?? 4);
  };
  const coverFor = (idf, story) => (story ? '' : INSTAGRAM_IDS.includes(idf) ? covers.instagram : TIKTOK_IDS.includes(idf) ? covers.tiktok : '');
  const mediaFor = (idf, story) => (kind === 'image' ? imagesFor(idf, story) : media ? [media] : []);

  // Instagram/TikTok: auto-post only with sound, unless a tag says otherwise
  const { auto: musicAuto, why } = musicRouting(tags, kind, audiogram);
  const pv = previewStore.getStore();
  if (pv) Object.assign(pv, { media: media && { kind, url: media.path, audiogram, count: images.length || 1, ...((media.fixed || media.state) && { fixed: media.fixed, fitState: media.state }) }, bigDrop, asStory });
  const addPreview = (integ, label, status, extra = {}) => pv?.entries.push({
    label, idf: integ.identifier, name: integ.name, picture: integ.picture,
    handle: integ.profile || integ.display || '', status,
    media: status === 'skip' ? [] : mediaFor(integ.identifier, label.endsWith(':story')).map((m) => ({ kind, url: m.path, src: m.src, ...(coverFor(integ.identifier, label.endsWith(':story')) && { cover: coverFor(integ.identifier, label.endsWith(':story')) }) })),
    ...extra,
  });
  const captionFor = (idf, story) => (story ? storyCaption : buildLines(idf, say(idf)).join('\n'));

  const hasMusicChannels = integrations.some((i) => INSTAGRAM_IDS.includes(i.identifier) || TIKTOK_IDS.includes(i.identifier));
  if (hasMusicChannels) log(`  Instagram/TikTok: ${musicAuto ? 'auto-post' : 'draft + ntfy'} - ${why}`);
  if (!musicAuto && hasMusicChannels && !NTFY_URL) log('  WARNING: NTFY_URL is not set - you will not be told to post on Instagram/TikTok');

  const manual = []; // [{ platform, idf, drafted }] - platforms you'll finish yourself
  const results = {};
  let storyJob = null;
  // at: a time for it (ms): a post to go now is scheduled for then instead, a draft dated then
  const post_ = (integ, content, settings, type = 'now', postTags = [], story = false, at = null) => ({
    type: at && type === 'now' ? 'schedule' : type,
    date: new Date(at || Date.now()).toISOString(),
    shortLink: false,
    tags: postTags,
    posts: [{
      integration: { id: integ.id },
      // only what Postiz takes: src (the Ghost image, for framing) stays here
      value: [{ content, image: mediaFor(integ.identifier, story).map((m) => ({ id: m.id, path: m.path })) }],
      settings,
    }],
  });

  const mediaLabel = (body) => {
    const n = body.posts[0].value[0].image.length;
    return audiogram ? 'audio clip' : kind === 'image' && n > 1 ? `${n} images` : kind || 'no media';
  };

  for (const integ of integrations) {
    const idf = integ.identifier;
    const isIG = INSTAGRAM_IDS.includes(idf);
    const isTT = TIKTOK_IDS.includes(idf);
    const settings = settingsFor(idf, { story: isIG && asStory });

    if ((isIG || isTT) && !musicAuto) {
      if (!wants(isIG && asStory ? `${idf}:story` : idf)) continue;
      const entry = { platform: isIG ? 'Instagram' : 'TikTok', idf, drafted: false };
      if (!manual.some((m) => m.platform === entry.platform)) manual.push(entry);
      results[isIG && asStory ? `${idf}:story` : idf] = 'manual';
      log(`  ${idf}: draft + ntfy - finish it in the app`);
      addPreview(integ, isIG && asStory ? `${idf}:story` : idf, 'manual', { caption: captionFor(idf, isIG && asStory), why,
        ...(isIG && asStory ? { ...stickerInfo, ...storyTime } : {}) });
      if (MANUAL_DRAFTS) {
        const draft = post_(integ, isIG && asStory ? '' : buildContent(idf, say(idf)), settings, 'draft',
          DRAFT_TAG ? [{ value: DRAFT_TAG, label: DRAFT_TAG }] : [], isIG && asStory, isIG && asStory ? storyAt : null);
        if (isDry()) log(`  [dry run] ${idf} draft (${integ.name})`);
        else {
          try { await postiz('POST', '/posts', draft); entry.drafted = true; log(`  saved ${idf} draft in Postiz (${integ.name}) - it won't publish`); }
          catch (e) { log(`  WARNING: couldn't save the ${idf} draft in Postiz: ${e.message}`); }
        }
      }
      continue;
    }
    if (isIG) {
      if (!media) {
        log(`  skip ${idf}: Instagram needs a video or image`);
        addPreview(integ, idf, 'skip', { why: 'Instagram needs a video or image' });
        continue;
      }
    }
    if (isTT && !media) {
      log(`  skip ${idf}: TikTok needs a video or image`);
      addPreview(integ, idf, 'skip', { why: 'TikTok needs a video or image' });
      continue;
    }
    if ((isIG || isTT) && kind === 'image' && !imagesFor(idf, isIG && asStory).length) {
      log(`  skip ${idf}: none of the photos could be made to fit`);
      addPreview(integ, idf, 'skip', { why: 'none of the photos could be made to fit (see the log)' });
      continue;
    }

    // Stories have no caption (and the API can't add link stickers)
    const content = isIG && asStory ? '' : buildContent(idf, say(idf));
    const jobs = [[isIG && asStory ? `${idf}:story` : idf, post_(integ, content, settings, 'now', [], isIG && asStory, isIG && asStory ? storyAt : null)]];
    if (bigDrop && BIG_DROP_AUTO_STORY && isIG && !asStory) {
      jobs.push([`${idf}:story`, post_(integ, '', settingsFor(idf, { story: true }), 'now', [], true, storyAt)]);
    }

    for (const [label, body] of jobs.filter(([label]) => wants(label))) {
      // a Story Postiz posts goes without the caption (Instagram's API takes none)
      addPreview(integ, label, 'auto', { caption: label.endsWith(':story') ? '' : captionFor(idf, false), ...(label.endsWith(':story') ? storyTime : {}) });
      if (isDry()) {
        log(`  [dry run] ${label} (${integ.name}) with ${mediaLabel(body)}:\n${JSON.stringify(body, null, 2)}`);
        results[label] = 'dry-run';
        continue;
      }
      try {
        const made = await postiz('POST', '/posts', body);
        log(`  ${body.type === 'schedule' ? `scheduled for ${body.date}` : 'queued'} on ${label} (${integ.name}) with ${mediaLabel(body)}`);
        results[label] = 'ok';
        // a Story Postiz holds for later: its id and what was sent, so a new time can make it again (moveStory)
        if (label.endsWith(':story') && body.type === 'schedule') storyJob = { label, id: made?.[0]?.postId || null, body };
      } catch (e) {
        log(`  ERROR on ${label}: ${e.message}`);
        results[label] = 'error';
      }
    }
  }

  // #bigdrop: the (link-sticker) Story you add by hand (the API can't add stickers)
  const ig = integrations.find((i) => INSTAGRAM_IDS.includes(i.identifier));
  const storyWanted = !!ig && wants(`${ig.identifier}:story`);
  if (pv && bigDrop && ig && media && !asStory && storyWanted && !pv.entries.some((e) => e.label === `${ig.identifier}:story`)) {
    addPreview(ig, `${ig.identifier}:story`, 'manual', { caption: storyCaption, ...stickerInfo, ...storyTime,
      note: stickerOn ? `${BIG_DROP_TAG}: you add this Story in the app with ${igSticker ? 'a link sticker' : 'its text'} (your ntfy reminder has the media and ${igSticker ? 'link' : 'text'})`
        : `${BIG_DROP_TAG}: you add this Story in the app (your ntfy reminder has the media)` });
  }

  // the first photo shared (a gallery-only post has no feature image)
  const attachment = kind === 'video' ? (media?.path?.startsWith('http') ? media.path : null)
    : kind === 'image' ? images[0]?.src || post.feature_image : null;
  // Stories come in first. #bigdrop: the link Story's own reminder. Not when Instagram's post by hand is a
  // Story (#story): that notification (sent first below) covers it, and not without an Instagram channel.
  // The photo is Instagram's Story version (uncropped).
  const igStoryByHand = asStory && manual.some((m) => m.platform === 'Instagram');
  const failed = Object.entries(results).filter(([, r]) => r === 'error').map(([k]) => k);
  // more to come after a Story notification: wait STORY_GAP_MS so the Story arrives first (only when they really go)
  const storyGap = async (more) => { if (more && STORY_GAP_MS && ntfySends()) await new Promise((r) => setTimeout(r, STORY_GAP_MS)); };
  // shared again with only the Story ticked: the reminder is all there is to send
  if (bigDrop && ig && !igStoryByHand && storyWanted && (manual.length || (only && !asStory) || Object.values(results).some((r) => r === 'ok' || r === 'dry-run'))) {
    if (!isDry() && !results[`${ig.identifier}:story`]) results[`${ig.identifier}:story`] = 'manual';
    if (await notifyBigDrop({ title, url, listen, campaign, stickerUrl: igSticker, stickerText, stickerOn, caption: storyCaption, kind, isClip: audiogram, at: storyAt, key: id,
      attachment: kind === 'image' && String(igStory[0]?.path).startsWith('http') ? igStory[0].path : attachment })) await storyGap(manual.length || (failed.length && NOTIFY_ERRORS));
  }

  if (manual.length) {
    // one notification per platform, each with what that app needs; an Instagram Story (#story) first
    const storyFirst = (m) => (m.platform === 'Instagram' && asStory ? 0 : 1);
    const ordered = [...manual].sort((a, b) => storyFirst(a) - storyFirst(b));
    for (const [n, m] of ordered.entries()) {
      const sent = await notifyManual({
        platform: m.platform, drafted: m.drafted,
        title, url, listen, campaign, stickerUrl: igSticker, stickerText, bigDrop, stickerOn, story: m.platform === 'Instagram' && asStory, kind, audiogram, at: storyAt, key: id,
        attachment: m.platform === 'Instagram' && !asStory && igFeed[0] && igFeed[0] !== images[0] && igFeed[0].path.startsWith('http')
          ? igFeed[0].path : attachment,
        count: kind === 'image' ? imagesFor(m.idf, m.platform === 'Instagram' && asStory).length : 1,
        // each photo as that app gets it (Instagram's cropped and scaled), for the extra notifications
        photos: kind === 'image' && !(m.platform === 'Instagram' && asStory)
          ? imagesFor(m.idf, false).map((p) => (String(p.path).startsWith('http') ? p.path : p.src)) : [],
        caption: m.platform === 'Instagram' && asStory ? storyCaption || null : buildLines(m.idf, say(m.idf)).join('\n'),
      });
      if (sent && !storyFirst(m)) await storyGap(n < ordered.length - 1 || (failed.length && NOTIFY_ERRORS));
    }
  }

  // the covers, last: for each Reel/TikTok that went (or waits for you), unless TikTok posted it straight away
  // (TIKTOK_METHOD=DIRECT_POST: a posted TikTok's cover can't be changed); one notification per picture
  {
    const went = (r) => r === 'ok' || r === 'manual' || r === 'dry-run';
    const on = integrations.filter((i) => coverFor(i.identifier, false) && went(results[i.identifier])
      && !(TIKTOK_IDS.includes(i.identifier) && results[i.identifier] !== 'manual' && TIKTOK_METHOD === 'DIRECT_POST'))
      .map((i) => ({ platform: INSTAGRAM_IDS.includes(i.identifier) ? 'Instagram' : 'TikTok', auto: results[i.identifier] !== 'manual', cover: coverFor(i.identifier, false) }));
    const byCover = new Map();
    for (const o of on) byCover.set(o.cover, [...(byCover.get(o.cover) || []), o]);
    for (const [cover, nets] of byCover) {
      await storyGap(manual.length);
      await notifyCover({ title, cover, on: nets, only: byCover.size > 1 ? nets[0].platform : '' });
    }
  }

  // the on-screen hook: to add as text in the app, for each Instagram/TikTok feed post that went or waits for you
  // (Postiz posting a Reel, or TikTok with DIRECT_POST, leaves no step to add it: those are left out)
  {
    const waits = (i) => results[i.identifier] === 'manual' || results[i.identifier] === 'dry-run'
      || (TIKTOK_IDS.includes(i.identifier) && results[i.identifier] === 'ok' && TIKTOK_METHOD !== 'DIRECT_POST');
    const on = integrations.filter((i) => (INSTAGRAM_IDS.includes(i.identifier) || TIKTOK_IDS.includes(i.identifier)) && waits(i))
      .map((i) => ({ ig: INSTAGRAM_IDS.includes(i.identifier), auto: results[i.identifier] !== 'manual' }))
      .map(({ ig, auto }) => ({ platform: ig ? 'Instagram' : 'TikTok', auto, hook: hookOf(custom, ig ? 'instagram' : 'tiktok') }))
      .filter((h) => h.hook);
    if (on.length) { await storyGap(manual.length); await notifyHook({ title, on }); }
  }

  // the extra notifications set on the Social preview (custom.extras: a YouTube first comment...), last, on a full
  // share (one sharing only some cards again already sent them)
  const extras = (custom.extras || []).filter((x) => x?.text);
  if (extras.length && !only) { await storyGap(manual.length); await notifyExtras({ title, extras }); }

  if (failed.length && NOTIFY_ERRORS) {
    await notify({
      title: `⚠️ Postiz: "${title}" failed on ${failed.join(', ')}`,
      message: `The bridge couldn't queue the post on ${failed.join(', ')}. Check: docker logs postiz-ghost-bridge`,
      tags: ['warning'],
      priority: 4,
      click: url,
    });
  }

  if (!isDry() && Object.values(results).some((r) => r === 'ok' || r === 'manual')) {
    const before = state[id];
    const earlier = before ? [...(before.earlier || []), { at: before.at, results: before.results,
      ...(before.storyAt && { storyAt: before.storyAt }), ...('storyCaption' in before && { storyCaption: before.storyCaption }) }] : undefined;
    const kept = only && before ? Object.fromEntries(Object.entries(before.results || {}).filter(([label]) => !only.includes(label))) : {};
    // a Story at its own later time (Postiz's schedule, or the reminder in later.json): the Social queue page says it's to come.
    // Shared again without the Story: the earlier share's time stays
    const storyShared = Object.keys(results).some((label) => label.endsWith(':story'));
    const storyLater = storyShared ? (storyAt ? new Date(storyAt).toISOString() : undefined) : before?.storyAt;
    const jobLater = storyShared ? storyJob : before?.storyJob;
    // what the Story said, for the numbers (story-match.mjs): the preview can change after this
    const captionKept = storyShared ? storyCaption : before?.storyCaption;
    await recordShared(id, { title, url, at: new Date().toISOString(), media: audiogram ? 'audio-clip' : kind, results: { ...kept, ...results },
      ...(storyLater && { storyAt: storyLater }), ...(storyLater && jobLater && { storyJob: jobLater }),
      ...(captionKept !== undefined && { storyCaption: captionKept }), earlier });
  }
}

// ---------- a shared post's Story, still to come, at a new time ----------
// When a shared post's Story is still to come (ms), or 0: posted.json's storyAt, or for a share from before it was
// noted, the time set on the Social preview when it was after the share (as the Social queue page reads it)
export function storyToCome(entry, custom = {}) {
  const set = Date.parse(entry?.storyAt || '') || (Date.parse(custom.storyAt || '') > Date.parse(entry?.at || '') + 60_000
    ? Date.parse(custom.storyAt) : 0);
  return set > Date.now() ? set : 0;
}
// The Social preview's new time for a shared post's Story (at: ms; null = now): its reminder in later.json moves (one
// kept before reminders had the post's id: by the post's title), and one Postiz holds is deleted there and made again
// for then (Postiz can't change a post's date). Answers '' when it moved, else why not
export async function moveStory(post, at) {
  const entry = (await loadState())[post.id];
  if (!entry) return '';
  if (!storyToCome(entry, (await loadCustom())[post.id])) return 'gone';
  const iso = at ? new Date(at).toISOString() : undefined;
  const moved = await moveLater((item) => (item.key ? item.key === post.id : String(item.msg?.title || '').includes(`"${entry.title}"`)), at);
  let { storyJob } = entry;
  if (storyJob?.id) {
    await postiz('DELETE', `/posts/${storyJob.id}`);
    const body = { ...storyJob.body, type: at ? 'schedule' : 'now', date: iso || new Date().toISOString() };
    try {
      const made = await postiz('POST', '/posts', body);
      storyJob = at ? { ...storyJob, id: made?.[0]?.postId || null, body } : undefined;
      log(`  ${storyJob ? `rescheduled for ${body.date}` : 'queued now'}: ${storyJob?.label || 'the Story'} of "${entry.title}"`);
    } catch (e) {
      // the old one is gone already: the page says to share the Story again
      await recordShared(post.id, { ...entry, storyAt: undefined, storyJob: undefined });
      throw new Error(`Postiz took the old Story down but didn't take the new one (${e.message}): share again with only the Story ticked`);
    }
  } else if (!moved) return entry.results && Object.entries(entry.results).some(([l, r]) => l.endsWith(':story') && r === 'ok')
    ? 'postiz' : 'none';
  await recordShared(post.id, { ...entry, storyAt: iso, storyJob: at ? storyJob : undefined });
  return '';
}

// ---------- Ghost's scheduled posts and where they'll go (GET /upnext.json, Social dashboard's "Up next") ----------
// The bridge shares a post when Ghost publishes it, so Ghost's schedule is the social schedule. For each scheduled
// post: the channels it goes to by itself, the ones you finish in the app, and what's left out, by the same rules
// handlePost follows (tags, media, the connected Postiz channels), without uploading or rendering anything. So a
// photo that can't be made to fit only shows at publish time (and on the post's Social preview, which does it all).
const NETWORK_NAMES = { bluesky: 'Bluesky', threads: 'Threads', instagram: 'Instagram', 'instagram-standalone': 'Instagram',
  tiktok: 'TikTok', 'tiktok-business': 'TikTok' };
let upNext = { at: 0, doc: null };
export async function upNextDoc() {
  if (upNext.doc && Date.now() - upNext.at < 60_000) return upNext.doc;
  const doc = { updatedAt: new Date().toISOString(), posts: [], errors: [] };
  if (!DRAFT_PREVIEWS) {
    doc.errors.push('needs GHOST_API_URL and GHOST_ADMIN_API_KEY (to read the scheduled posts from Ghost)');
    return doc;
  }
  const q = new URLSearchParams({ filter: 'status:scheduled', formats: 'html', include: 'tags', order: 'published_at asc', limit: '50' });
  const res = await fetch(`${GHOST_API_URL}/ghost/api/admin/posts/?${q}`, {
    headers: { Authorization: `Ghost ${ghostToken()}`, 'Accept-Version': 'v6.0', 'X-Forwarded-Proto': 'https' },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Ghost Admin API -> ${res.status}`);
  const posts = (await res.json()).posts || [];
  let channels = [];
  if (posts.length) {
    try { channels = (await postizChannels()).filter((i) => CHANNELS.includes(i.identifier) && !i.disabled); }
    catch (e) { doc.errors.push(`Postiz channels: ${e.message}`); }
    if (!channels.length && !doc.errors.length) doc.errors.push('no matching Postiz channels (check CHANNELS)');
  }
  const origin = posts.length ? await ghostSiteOrigin().catch(() => '') : '';
  const state = await loadState();
  const customs = await loadCustom();
  const names = (list) => [...new Set(list)].join(', ');
  for (const post of posts) {
    const tags = (post.tags || []).map((t) => (t.name || '').toLowerCase());
    const row = { time: Date.parse(post.published_at) || null, title: (post.title || '').trim(), auto: '', inApp: '', leftOut: '',
      media: '', notes: '', previewText: 'Social preview ›', preview: origin ? `${origin}${DRAFT_BASE}/${post.uuid}/` : '' };
    doc.posts.push(row);
    const skip = ONLY_PUBLIC && post.visibility && post.visibility !== 'public' ? `${post.visibility} post (ONLY_PUBLIC)`
      : tags.includes(SKIP_TAG) ? SKIP_TAG : state[post.id] ? `already shared on ${state[post.id].at.slice(0, 10)}`
        : !post.title ? 'no title' : '';
    if (skip) { Object.assign(row, { leftOut: `everything: ${skip}`, previewText: '', preview: '' }); continue; }

    // the media handlePost would pick: a Ghost video, else an audio card (made into a clip), else the photos
    const url = post.url || origin;
    let kind = null;
    let audiogram = false;
    if (SHARE_VIDEO && findVideo(post.html, url)) { kind = 'video'; row.media = 'video'; }
    else if (AUDIOGRAM && findAudio(post.html, url)) { kind = 'video'; audiogram = true; row.media = 'audio clip'; }
    else {
      const n = new Set([post.feature_image, ...(GALLERY ? findGalleryImages(post.html, url) : [])].filter(Boolean)).size;
      if (n) { kind = 'image'; row.media = `${Math.min(n, MAX_IMAGES)} photo${n === 1 ? '' : 's'}`; } else row.media = 'none';
    }
    const asStory = tags.includes(STORY_TAG);
    const bigDrop = tags.includes(BIG_DROP_TAG);
    const routing = musicRouting(tags, kind, audiogram);
    const auto = [];
    const inApp = [];
    const out = [];
    for (const integ of channels) {
      const idf = integ.identifier;
      const isIG = INSTAGRAM_IDS.includes(idf);
      const isTT = TIKTOK_IDS.includes(idf);
      const name = `${NETWORK_NAMES[idf] || idf}${isIG && asStory ? ' Story' : ''}`;
      if ((isIG || isTT) && !routing.auto) inApp.push(name);
      else if ((isIG || isTT) && !kind) out.push(`${name} (needs a video or photo)`);
      else {
        auto.push(name);
        if (isIG && bigDrop && !asStory && BIG_DROP_AUTO_STORY) auto.push('Instagram Story');
      }
    }
    if (bigDrop && kind && !asStory && channels.some((i) => INSTAGRAM_IDS.includes(i.identifier))) inApp.push(`Instagram link Story (${BIG_DROP_TAG})`);
    Object.assign(row, { auto: names(auto), inApp: names(inApp), leftOut: names(out) });
    row.notes = upNextNotes({ channels, routing, campaign: campaignOf(tags), custom: customs[post.id] || {} });
  }
  upNext = { at: Date.now(), doc };
  return doc;
}
