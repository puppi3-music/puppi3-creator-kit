# stacks/postiz/ghost-bridge/share/

Sharing a Ghost post to the networks, and the bridge's other messages to the phone. Module paths (`share/…`,
`stats/…`) are from `ghost-bridge/`, as in `docs/bridge-map.md`. The bridge as a whole (modules, routes, Ghost's
webhook, `pages/`): `stacks/postiz/ghost-bridge/CLAUDE.md`; the numbers: `stacks/postiz/ghost-bridge/stats/CLAUDE.md`.
Keep the Posting guide (`kit/docs/posting-guide.html`) current when tags, captions, media rules or notifications
change.

## Sharing posts
- Draft social previews: the theme
  (`post.hbs`) adds a "Social preview" button on Ghost's `/p/<uuid>/` preview pages, linking to
  `https://<SITE_HOST>/ghost/social-preview/<uuid>/` (`DRAFT_BASE`; old `/social-preview/<uuid>/` 301s there),
  which Traefik routes to the bridge (label on the bridge, priority 100). Staff only: under /ghost/ so the browser
  sends Ghost's `ghost-admin-api-session` cookie (path /ghost), which `staffSignedIn` passes to Ghost's
  `/users/me/` with Origin = the site (from `/site/`), cached 1 min; page, media and saves all need it, and saves
  also need Origin = the site. A post's ten saves (not Share again now, not the pages) take instead an Admin API
  token, `Authorization: Ghost <token>` (user asked, 2026-12-18: a posting script sets a draft's Social preview up
  without a browser): `tokenAccepted` passes it to Ghost's `/posts/?limit=1&fields=id`, cached 1 min per token (never
  past its `exp`); no Origin check for those (a browser never sends that header by itself), and a request that sends
  one is judged by it alone. Such a save answers `{ ok }` without redrawing the page (`sendSaved`; cover-upload adds
  `src`, the picture's address in Ghost, so a script uploads once and picks it for the other network). The bridge reads the draft via the Admin API (`GHOST_API_URL` = Ghost on
  `http://website-puppi3:2368` over the `proxy` network, `GHOST_ADMIN_API_KEY` in the postiz `.env`, e.g. the "Postiz" integration's
  key; a key Ghost turns down (401) gets a page and a start-up log WARNING (`checkGhostKey`) naming
  `GHOST_ADMIN_API_KEY` and how to fix it, plus "staging has its own keys" on a DRY_RUN bridge), runs the publish logic fully dry (never posts or notifies), caches per a hash of the post Ghost sends (not `updated_at`: a tag-only save can leave it as it was). Draws run one at a time; each logs its time, how long it waited for another, and when over 5 s its longest step (`slowestStep`: the biggest gap between its log lines, which the page's Bridge log shows with their seconds since the draw began, `logAt`; user saw "Waiting for <site>" on some loads, 2026-12-03). Each card has
  a "Modify text for <channel>" checkbox + textarea: saved via `POST /ghost/social-preview/<uuid>/custom` to
  `data/custom.json` (post id -> channel -> text), used instead of the post text on publish. A featured-link menu above the cards (`FEATURED_LABEL`
  after `FEATURED_LINE`'s first emoji: the kit's "🔗 Featured link", puppi3's "🎧 Listen link"; `POST .../listen`, `listen` in
  `custom.json`: '' auto, 'none' or any address) overrides the automatic one: `postLinks` (a hrefs + YouTube embeds)
  -> `findListenLink`, preferring the earliest service in `FEATURED_DOMAINS` (puppi3's YouTube, SoundCloud, Mixcloud; the
  kit's default adds Vimeo, Spotify, Apple Podcasts/Music, Bandcamp, Twitch). Its caption lines are `FEATURED_LINE`
  (Bluesky/Threads) and `FEATURED_BIO_LINE` (Instagram/TikTok), `[name]`/`[url]` filled in (`featuredLine`); puppi3's
  wording ("🎧 Listen: …", "🎧 Full set on …") is in her own instance profile, the neutral defaults in the compose files
  (`[…]`, not `{…}`: compose's defaults and settings_reference's parser end at `}`). Every Instagram Story posted by hand (#bigdrop's own Story, a #story by
  hand) has a "Sticker" checkbox, a "Sticker link" menu (Automatic / every link in the post, as the Listen link offers them / "The post" / No link / Another address…; user asked: the Listen link's options, picked apart from it, 2026-12-11; `stickerPost` the post's address) and a "Sticker text"
  box (`POST .../sticker` {on, link, text}; `storyLink` true/false, `stickerLink` 'none'/address and `sticker` in
  `custom.json`, `STICKER_TEXT_MAX` [60]; user asked: change the sticker's link and text, choose whether there's a
  sticker, and a sticker with no link). Unset = on only for #bigdrop. The link: Automatic = `stickerLink()` (the
  featured link, else the post), an address is `tagLink`ed for Instagram when it's on the site; No link = text only
  (added with Aa in the app, since a link sticker needs a link). On with neither link nor text = nothing to add, as if
  off (`stickerOn`). Off: a plain Story (`notifyBigDrop` without the sticker steps; `notifyManual` without the line).
  Text: shown on the card, and since the API can't set it, the reminders give it with "Copy sticker text" (in place of
  `notifyBigDrop`'s Open link button; first with no link). Stories the bridge posts itself can't have one.
- `posted.json` also keeps the Story's caption (`storyCaption`, as it was when shared) for the numbers (`stats/story-match.mjs`).
- An Instagram Story's caption (user asked: set a caption for the Story): every Story card on the Social preview has a
  "Story caption" box (`POST .../story-caption` {text}, saved on leaving it; `storyCaption` in `custom.json`, '' removes it,
  `STORY_CAPTION_MAX` [250]). Instagram's Graph API takes no text with a Story (no caption on STORIES media), so it's for a
  Story posted by hand: the card's caption (where Instagram's "Add a caption" puts it, live as you type: at the bottom above
  the reply bar, left-aligned, like a comment; user: it goes in a standard spot, 2026-12-03, after it was drawn as Aa text
  mid-screen, which first sat over the sticker; the sticker alone in the middle, `.story-mid`; and in the line under it;
  user saw "No caption" there with one set, 2026-12-03), the reminder's "Caption:" lines + "Copy caption" + "Paste its caption in Add a caption" (`notifyManual`
  for a #story by hand, `notifyBigDrop` for #bigdrop's; its buttons then: sticker link, sticker text, caption, Open
  Instagram, Open link, first 3). A Story Postiz posts (#story #autopost, `BIG_DROP_AUTO_STORY`) still goes with `''`; its
  card says the caption isn't used and names `MANUALPOST_TAG`.
- A Reel/TikTok cover (user asked: change the cover image; not a frame in front of the video, which flashes as it
  plays and loops): each its own (user asked: separate covers; a pick on one card showed on both while there was one
  `cover`, 2026-12-03): a video post's Instagram and TikTok cards on the Social preview each have a "Cover" row, the post's
  own images (`findCoverImages`: feature image, image/gallery cards, the video card's thumbnail, audio artwork; no
  bookmark icons) or "First frame" (`POST .../cover` {network, src}; `covers.{instagram,tiktok}` in `custom.json`, '' removes
  that one; `coverOf` reads it, an older single `cover` counting for both), or "Upload…", a
  picture of her own (user asked: must be able to upload one): `POST .../cover-upload` sends the file itself (JPEG, PNG,
  WebP, up to 20 MB), which `ghostUploadImage` puts in Ghost's images (Admin API `images/upload/`, so ntfy can attach it
  from the site; `X-Network` says which card) and picks it there, and adds it to `coverUploads` (the newest 8), offered on
  both cards and kept after another is picked (user saw an upload vanish once she picked the post's own, 2026-12-03). The row
  shows even when the post has no images. A pick ticks and shows as the poster at once; the save (and an upload) answers
  with the page re-rendered, whose cover cards (`.cover-ed`, `.mock`) and notifications the page swaps in, only the last
  answer of several (user asked why changing it took so long, 2026-12-03: each pick reloaded the page, which waited for a
  full dry run of the post and then every image and the video again). The bridge sends no cover through Postiz (v2.30.1: Instagram's
  Reels now take a picture, the media item's `thumbnail` -> `cover_url`, not used yet; TikTok only a frame,
  `thumbnailTimestamp`), so the video goes as it is and `notifyCover` sends each picture last (one notification per picture: "Instagram cover"/"TikTok cover" when they differ, one "Cover" for both when the same), with the steps: Instagram's Edit cover after it's up (or as you post it),
  TikTok's Select cover -> Upload in the inbox (`TIKTOK_METHOD=UPLOAD`) or by hand. Left out where it didn't go, for an
  Instagram Story (no feed post), and for a TikTok posted straight away (`DIRECT_POST`: its cover can't be changed after).
  Real videos only: an audio clip's cover is its artwork. The cards show it as the video's poster.
- Extra notifications (user asked: anything extra the editor wants to send whoever posts, to copy, e.g. a YouTube first
  comment, 2026-12-03): the Social preview's "Extra notifications" list (`custom.extras` [{label, text}], up to
  `EXTRAS_MAX` 10, names `EXTRA_LABEL_MAX` 60, texts `EXTRA_TEXT_MAX` 2000; `POST .../extras {items}` saves them all, as
  you type, and answers with the page, whose notifications replace the old). `notifyExtras` sends each with text as
  "📋 <name> for "<title>"" and a Copy button, last, on a full share (not one sharing only some cards again). Up next's
  notes name them.
- On-screen hook (`custom.hooks.{instagram,tiktok}`, each its own, up to `HOOK_MAX` 100, one line; `hookOf` reads it,
  an older single `custom.hook` counting for both): set in the Social preview's Instagram/TikTok feed cards
  (`POST .../hook {network, text}`), shown over each card's mock-up as the apps draw text with its white background on
  (each line its own box hugging it, ~6% of the width, `cqw`; user asked if it looked right, 2026-12-03: it was one
  rectangle at a fixed 15px), 18% down, clear of each app's buttons and caption. Never burned into the video, by choice (her creativity, every format works): after
  sharing, `notifyHook` sends each network's own with a Copy button and the in-app steps (Instagram's Aa as you post the Reel, TikTok's
  Text). Only where a step is left to add it: by hand, or TikTok's inbox; a Reel Postiz posted and a TikTok posted
  straight away (`DIRECT_POST`) can't take it, so they're left out. Shown in the share's notes.
- An Instagram Story's own time (user asked: post the Story at a different time): every Story card on the Social
  preview has "Post the Story at" (datetime-local in `SITE_TIMEZONE`; `POST .../story-at` {at}, `zonedTime` turns it
  into a time, refused when gone by or more than a year away; `storyAt` ISO in `custom.json`; "With the post" clears
  it). Unset, the box shows the post's own time in Ghost (`postAt`: a scheduled or published post's `published_at`;
  user asked: default to the Ghost post's time), and nothing is saved until it's changed, so a rescheduled post moves
  the Story with it; a draft's box is empty (it goes when you publish), and opening it fills in today, in `SITE_TIMEZONE`, at the next quarter hour (user asked: default to today's date, 2026-12-11; `min` today); left untouched it empties again and nothing is saved, Enter saves it as it is. The box saves (and reloads the page) only once you're done with it: 3 s after the last
  change while it isn't focused, on leaving it, or on Enter (user asked: saving on the first change closed the date
  picker). On publish: a Story Postiz posts (#story #autopost, `BIG_DROP_AUTO_STORY`) goes as `type: 'schedule'` at that
  `date` (the hand-posted #story's Postiz draft is dated then too); the reminder for one by hand (#bigdrop's,
  #story's Instagram one) comes then, starting "⏰ The time you set for it: …" (`notifyAt`). Gone by when the post
  is shared (a draft preview of a scheduled post compares with its time) = with the post, and the card says so
  (`storyLate`). The bridge keeps those reminders itself in `data/later.json` (`startLaterNotices`, every 30 s,
  a restart sends what came due; ntfy down = tried again, dropped a day late), not ntfy's delay: ntfy keeps a
  delayed message only in its cache and for at most 3 days, and a server with no cache file loses it on a restart.
  A new time once the post is shared (user saw: changing it after publishing did nothing, as only custom.json changed):
  `saveStoryAt` on a published post calls `moveStory` first. Its Story still to come (`storyToCome`: posted.json's
  `storyAt` ahead, or the old custom.json reading) = moved: later.json's reminder (`moveLater`; items carry `key` = the
  post id, older ones found by `"<title>"` in theirs) gets the new time and ⏰ line, and a Story Postiz holds is
  `DELETE /posts/<id>` then `POST /posts` again with the new date (Postiz's public API can't change a date; delete stops
  its Temporal job). handlePost keeps that Postiz id + body as posted.json's `storyJob` (from `POST /posts`' `[{ postId }]`).
  "With the post" ('') sends/queues it now. The new one refused after the delete = 502 saying share again with only the
  Story ticked, `storyAt` dropped; a Postiz Story from before `storyJob` = 409 "move it in Postiz's calendar", nothing
  saved. Gone out already = saved, nothing moved, for "Share again now". The box's hint says which (`storyShared`
  'later'/'out'). On the Instagram
  card you drag photos within the frame (`POST .../frame`, saved as `frames` in `custom.json`); on publish
  the bridge crops Instagram's feed photos (ffmpeg) to the first photo's shape (4:5-1.91:1) at that framing
  (centred otherwise). It also fits every channel's photos to what Postiz and the platform accept (`IMAGE_RULES`:
  Postiz posts only png/jpg/gif/webp; Instagram JPEG <=1440 wide; Threads JPEG/PNG; TikTok JPEG/WebP, shorter
  side <=1080): ffmpeg converts only the ones that don't fit and uploads them; the rest go as they are.
  A video gets the same (`fitVideo`, `VIDEO_RULES`, the strictest network's: <=1920 on the long side, <=60 fps, H.264
  8-bit 4:2:0 (HEVC re-encoded too: Threads failed a 1080p HEVC copy, hev1-tagged by ffmpeg, as only "UNKNOWN",
  2026-11-20), AAC <=48 kHz, one video + one audio track; user saw Threads refuse a 4K HEVC clip with FLAC audio and two
  data tracks as only "UNKNOWN" after the upload, 2026-11-06): ffprobe first; one that breaks a rule becomes one copy
  for every network (the bridge shares no YouTube, so no network loses the original), re-encoding only what breaks a
  rule (H.264 CRF 20 fitted in 1920x1920 after rotation, AAC 256k), uploaded with `upload`; ffprobe's answer is kept per
  address (`probeOnce`: Ghost gives every upload its own, so a re-rendered Social preview doesn't read the video again; one read at
  a time per video, shared by loads meanwhile; shown in the corner popover). A draft's Social preview waits for a first read only
  `videoTools.probeWaitMs` [5 s], then draws without it ("still being read", `fitState` 'checking', not cached; user saw loads
  wait out ffprobe's 2 minutes, again each time, 2026-12-03). The site's own files (video, audio card, photos, artwork) are read
  from Ghost directly (`readFrom`: `GHOST_API_URL` + the path, `X-Forwarded-Proto: https`), not through the CDN, which held an
  uncached video until it had fetched the whole file; Postiz still gets public addresses (it fetches them itself). A video ffprobe can't
  read, or a failed conversion, goes as it is. Made ahead (user asked: while the post is a draft, not when it's shared,
  2026-12-03): `startVideoPrep` checks Ghost's drafts and scheduled posts (not #nosocial) every `VIDEO_PREP_MINUTES`
  [5; 0 = only when shared], and opening a draft's Social preview starts it too; one ffmpeg at a time, into
  `data/videos/<key>.mp4` (+ `.json`; key = the video's address). The share uploads that copy (waiting for one still
  being made), then removes it (a dry run keeps it); one no share used goes 7 days after the last check that wanted
  it, half-made ones at the next check. The preview's Media line says "being made now" / "made, ready to share" (a
  page whose copy is still being made isn't cached). 10-bit HDR becomes 8-bit
  without tone mapping (a bit flat).
- Social queue (user asked: share a post again from a page, not by editing posted.json; reached from Ghost Admin
  without opening a post; called Shared posts until 2026-12-03, renamed since it lists drafts and scheduled posts too): `GET /ghost/social-preview/` (same sign-in as the Social preview, same Traefik route) lists,
  on its first page, the scheduled posts (soonest first) and drafts (last edited first; 20 of each; user asked to see
  what's coming), each opening its Social preview; then the site's published posts (Admin API, 30 a page, `?page=`) with posted.json's results per network (`earlier`: the
  shares before) or "Being shared now" (ghost-bridge.mjs's `sharing`). A Story at its own later time (user asked: the
  post out, its Story not yet) is "not yet, posts itself <time>" (Postiz scheduled it) or "not yet, your reminder comes
  <time>" (by hand) until then: posted.json's `storyAt`, written when a Story was shared at a later time (kept when
  shared again without the Story). A #story by hand is noted as `<identifier>:story`, like the others. A post shared before the bridge noted either (`withStoryAt` in preview-routes.mjs) takes the time set on the Social preview (custom.json's `storyAt`) when it's after the share and the post has #story or #bigdrop (user saw no note on one): #bigdrop's Story by hand added, #story's Instagram entry read as its Story. Each opens its Social preview, which for a
  published post has "Share again now" (or "Share now" if never shared) with a box per card it would post,
  all ticked (user asked: share again on just one or two, and Instagram's Story apart from its feed post): a
  channel's identifier for its feed post, `<identifier>:story` for its Story (#story's, #bigdrop's auto one, and
  #bigdrop's by-hand reminder, which is also noted in posted.json's results as `<identifier>:story: manual`; with
  only the Story ticked, the reminder is all that's sent). A confirm naming the ticked ones, then `POST .../share`
  {networks: [those labels]} (Origin = the site, like the saves;
  published only, 409 while it's being shared, 400 for none or a bad name; no list = all) runs the post as Ghost has
  it through the webhook's own path with `handlePost(post, { again: true, only })`: past posted.json's check, only
  those cards (and only their notifications), same tags, saved texts and framing; the new entry replaces the old
  one, keeps it in `earlier`, and keeps the networks left out at their old results. Answers 202 at once. It can't take down what was posted before (posted.json has no Postiz post ids) and
  Ghost's newsletter isn't sent again; the page says both. A DRY_RUN bridge (staging) writes a dry-run preview instead.
  The kit's theme adds a "Social queue" button inside Ghost Admin's View site (`kit/theme/CLAUDE.md`; a site's own theme can too).
- The corner popover (user asked: a signal that the bridge is doing something, 2026-12-03), on the Social queue and
  every Social preview (not dry-run previews): `activity.mjs` keeps what runs now (a share, from the webhook or Share
  again now; a video read or made to fit, ahead or at share time; a Social preview being drawn; a save) and its history
  (a share with the networks that failed, every save with its post's title, a run of the same within a minute as one
  line; a preview drawn isn't kept): the newest 200 within 30 days, in `data/activity.json` (read back at start-up).
  Closed, a grey "History" stays in the corner (and in its head; user asked: a notification history to scroll):
  `activity.json?history=1`, 30 at a time (`limit`, `before` = the last one's time), the next as it's scrolled to the
  end; times as "… ago" under an hour, else the date. Saves show there, not among the popover's finished (the page says
  its own). The page polls
  `GET <DRAFT_BASE>/activity.json` (staff, like the page) every 2 s while something runs, else 10 s, not while the tab
  is hidden; it lists them with how long, an Open link to another post's Social preview, and the finished ones that
  ended while the page was open (or 2 minutes before); with nothing running, what's done goes 5 s later, a failure stays until × (user asked, 2026-12-03), which clears them all. A Social preview leaves out its own re-draw and
  adds its own saves instead (`window.bridgeBusy`: "Saving…" once one takes over 0.6 s, so typing doesn't flash it, and "… saved" for every save, the last one per kind (user asked: the popover says when the page saves, 2026-12-03); a
  save that reloads says "Drawing the preview again…" until the new page comes; a failed one stays with why).
- Captions (`bodyText`): bullets "• ", numbered lists "1. ", quotes in “ ”; links in the text become "text (address)" on
  Bluesky/Threads only when the whole caption still fits (`buildLines` -> `fitLines`), else link text only (always on
  IG/TikTok); the preview's "Modify text" box starts from each channel's version (`autoText` per channel key).
- `TAG_LINKS` (default true): `tagLink()` turns site links in captions (`buildLines`, `withLinks`) and the Instagram
  link-sticker link (`stickerLink()`) into short tagged links `https://<site>/<b|t|i|k>/<path>` (`SHORT_LINK_PREFIX`:
  bluesky, threads, instagram, tiktok; must match the theme's redirects.yaml (which also has `/d/` Discord and `/y/` YouTube, shared by hand), which 302s them to
  `/<path>/?utm_source=<network>&utm_medium=social`; Ghost's redirects can't copy the slug into the query, so no
  utm_campaign: the landing page tells the post). Other networks, or links with a #fragment, get the long query form
  (featured links untouched; a link already carrying utm_source is kept). Growth's "Tagged links" table reads it back.
  The redirects themselves: `kit/redirects.yaml`.
- Internal tag `#campaign-<name>` (`CAMPAIGN_TAG`, `campaignOf`): that post's site links and IG sticker get the long
  form plus `&utm_campaign=<name>` (even with TAG_LINKS off), for Growth's Campaigns table.
- Instagram/TikTok notifications with several photos get an "All N photos" button (instead of "Open Postiz") to
  `https://<site>/social-preview/photos/<id>/` (already routed to the bridge; no sign-in, random 24-char id, saved in
  `data/photos.json`, `PHOTO_PAGE_DAYS` [14]; not made for draft previews): each photo as that app gets it, served
  through the bridge (site images via `GHOST_API_URL`), "Share all" (`navigator.share` files: https + phone browser)
  and "Save" (one photo per tap: browsers allow one download per tap). If it can't be saved, the old one-notification-per-photo fallback is used. `#story` sends IG one
  photo, so no page. Story notifications come in first (the #bigdrop one, then an IG #story one, then the rest; queue failures last), each followed by a `NTFY_STORY_GAP` [2 s] pause when more follow, so the phone gets them in that order; only when they really go (`ntfySends`): a draft Social preview, or a dry run without DRY_RUN_NTFY, doesn't wait (user asked why saving a cover took so long, 2026-12-03: each re-draw of a video post slept ~4-8 s on these). #bigdrop gets its own link-Story notification when an IG channel exists (`notifyBigDrop`: first photo uncropped via
  `igStory[0]`, or the video; Copy sticker link / Open Instagram / Open the featured link or post, or Copy sticker text when set; with the sticker off, Open Instagram / Open the link or post), except #story + #bigdrop by
  hand, where the IG Story notification carries the sticker link (as it does for any #story by hand with the sticker on).
- `GET /upnext.json` (`upNextDoc`: Admin API `status:scheduled`, then handlePost's rules without uploading: `musicRouting` shared with handlePost, media kind, channels
  -> Posts itself to / You post in the app / Left out, link to the Social preview; 1-min cache; not routed by Traefik):
  Ghost's scheduled posts, for Social's "Up next". Its Notes (`upNextNotes`): one per line, each starting "• " (kept
  apart even where Grafana folds the breaks), links less `https://www.`, query kept, cut at 48 (`shortLink`), the Story time in `SITE_TIMEZONE`.

## Seasonal profile pictures
- `share/pfp.mjs` (`startSeasonalPfp`, `PFP_SEASONS` [true]; user asked: the site's seasonal outfits on the social
  profile pictures too, as a phone reminder for every network, Bluesky included: nothing changed by API). The theme is
  the source: `npm run dev:pfp` there writes `assets/images/pfp/<season>.png` (1000×1000) + `seasons.json` (puppies.js's
  SEASONS), shipped in the zip; the bridge reads seasons.json from Ghost (`GHOST_API_URL` + `/assets/images/pfp/`,
  `X-Forwarded-Proto: https`), so no mount and staging gets staging's theme. 20 s after start, then hourly: today in
  `SITE_TIMEZONE` (`PFP_TODAY` YYYY-MM-DD/MM-DD pretends, staging only), matched like puppies.js (month*100+day, last match
  wins; newyear's two entries = one season by name). A seasons.json it can't read changes nothing; none at all (404:
  a theme without the pictures, like the kit's) is logged once and means no reminders.
- On a change (state `data/pfp.json`: season, since, from, notified; saved after each step, so restarts repeat nothing; an
  unsent reminder is retried hourly; no NTFY_URL or DRY_RUN without DRY_RUN_NTFY counts as sent): "🐶 <Season> puppy pfp"
  with the PNG (site's public URL from `ghostSiteOrigin`) attached + Save picture, or "🐶 Back to the usual pfp" when it
  ends, with the theme's `usual.png` attached the same way when it has one (`hasUsual`: a HEAD via `GHOST_API_URL`;
  so it's at hand to put back; none = the text alone, as with the kit's theme). Both list `PFP_NETWORKS` (comma list, default bluesky, instagram, threads, tiktok, youtube, soundcloud, mixcloud, discord; the
  user's per-network on/off: remove one to stop it), its first two known ones get "Open <network>" buttons (`NETWORKS`
  in pfp.mjs has the names and addresses; an unknown name is listed as written). Empty = off.

## Weekly summary
- `share/weekly.mjs` (`startWeeklySummary`, `WEEKLY_SUMMARY` [true]; user asked: how the week went, on the phone, without
  opening Grafana). Every 15 min (first ~3 min after start, after the collectors' first polls, since the Ghost one fills in
  Tinybird's site_uuid): `lastDue` = the latest `WEEKLY_SUMMARY_AT` [`Mon 09:00`, "<weekday> HH:MM", bad = default] in
  `SITE_TIMEZONE`; state `data/weekly.json` `{ sent: <local date> }`, saved after a send (first run: set without sending;
  a missed one is sent at the next check, only the latest; no NTFY_URL or DRY_RUN without DRY_RUN_NTFY counts as sent).
- `weekDoc(due)` = the 7 local days before `due`, read only: site visitors (+ % on the week before) and new members from
  ghost.json's `daily` (UTC days); followers gained per network (`ACCOUNT_KEYS[n][0]`, stats.db account checks: the last
  before the week, else its first, to the last in it; ghost left out); posts made that week and the best 3 judged
  (`performanceDoc`); top 3 pages (`tbPipe` `api_top_pages`, titles from ghost.json's posts); live shows (live.json).
  `weekMessage` writes it as short lines with emoji; title "📊 Your week on <SITE_NAME> (<from> – <to>)", "Open Grafana"
  to Overview (`<ID_PREFIX>-overview`) at `GRAFANA_URL` (`-staging` uid under DRY_RUN). A part that fails is left out and logged.
  `WEEKLY_SUMMARY_NOW=true` sends last week's once ~3 min after start (staging, to try it).
