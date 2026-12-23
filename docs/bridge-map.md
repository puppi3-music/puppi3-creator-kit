# Bridge module map

For Claude: which file of `stacks/postiz/ghost-bridge/` has what, so you can open the right one or two instead of all
~6,500 lines. Paths are relative to that folder.
Not deployed and not a guide. Kept current by the pre-commit hook (`.githooks/bridge-check.mjs`): every module needs
a `### \`<path>\`` heading here, and every name on an `- Exports:` line must still be exported. Update this file when
you add, move or rename a module or an export it lists. No line numbers here: they'd go stale on every edit.
The tests are beside the folder, in `stacks/postiz/ghost-bridge-test/` (`stacks/postiz/ghost-bridge-test/CLAUDE.md` says what each covers).

## Where to look

| Topic | File |
|---|---|
| Env vars, defaults, the log, `previewStore`, posted.json / custom.json | `config.mjs` |
| Start-up, every HTTP route, Ghost's webhook (signature, 8 MB limit, one share per post), SIGTERM | `ghost-bridge.mjs` |
| Postiz API (posts, uploads, channels), Postiz alerts -> ntfy, Postiz's Postgres (channel tokens), Ghost Admin API | `services.mjs` |
| What gets shared where (`handlePost`), `musicRouting`, #bigdrop / #story / #autopost rules, `/upnext.json` | `share/share.mjs` |
| Reading the post (`bodyText`, video, audio card, gallery, `postLinks`, `findListenLink`), #clip | `share/content.mjs` |
| Captions (`buildLines`, `fitLines`, `withLinks`), short tagged links (`tagLink`, `SHORT_LINK_PREFIX`), `#campaign-` | `share/content.mjs` |
| `IMAGE_RULES`, fitting photos per platform, Instagram crop / frames, `VIDEO_RULES` (a video made to fit every network; made ahead for drafts: `startVideoPrep`, data/videos/), audiogram (ffmpeg) | `share/media.mjs` |
| ntfy notifications (IG/TikTok "post in the app", #bigdrop Story, extra notifications to copy, take-off notice, `NTFY_STORY_GAP`, a Story's own time: later.json) | `share/ntfy.mjs` |
| Seasonal profile pictures (ntfy reminder per season, data/pfp.json) | `share/pfp.mjs` |
| Weekly summary on the phone (`WEEKLY_SUMMARY_AT`, `weekDoc`, data/weekly.json) | `share/weekly.mjs` |
| Preview page HTML/CSS/JS (draws only; reads and writes nothing), the corner popover (`ACTIVITY_JS`) | `pages/preview-render.mjs` |
| What the bridge is busy with now and its history (`busy`, `activityNow`, `keepActivity`: shares, videos read / made to fit, previews drawn, saves; data/activity.json) for the popover | `activity.mjs` |
| Dry-run previews, "All N photos" pages (photos.json), draft Social preview + its saves, `staffSignedIn` (and a script's saves: `tokenAccepted`), the Social queue page + Share again now | `pages/preview-routes.mjs` |
| Starting collectors (`collector()`), `/account.json`, `/metrics` text, `*_STATS_MINUTES` | `stats/stats.mjs` |
| stats.db history (`trackPosts`, `trackEarly`, `readHistory`), a count back at 0 kept at its last (`keepLastOverZero`), `NETWORKS`, `POST_KIND`, take-offs (`surgingRefs`) | `stats/history.mjs` |
| Shared stats helpers: dates, JSON files, `archive()`, IG/Threads insights (`askLearned`), `withHistory`, `siteLinks`, Tinybird (`tbPipe`) | `stats/history.mjs` |
| "vs your usual" / "vs industry" verdicts (`SIGNALS`, `INDUSTRY`, `judge`), `/performance.json` (`performanceDoc`) | `stats/performance.mjs` |
| When to post (`fitModel`, `numbersByAge`, `SPREAD_GRID`), `/timing.json` | `stats/timing.mjs` |
| One post up close: `/post.json`, `guessPage`, `pageFor`, `compareWithOthers`, `compareOptions` | `stats/post.mjs` |
| Every post about one site page: `/page.json`, visitors by network (`SOURCE_RULES`) | `stats/post.mjs` |
| SQL / tables of stats.db, backups | `stats/store.mjs` |
| Which share an Instagram Story came from, by time (`matchStories`) | `stats/story-match.mjs` |
| Instagram / YouTube / SoundCloud numbers (each starts itself) | `stats/instagram.mjs`, `stats/youtube.mjs`, `stats/soundcloud.mjs` |
| Bluesky, Threads, TikTok, Mixcloud numbers | `stats/social.mjs` |
| The site as a network (Ghost + Tinybird, `ghostPostDays`), Cloudflare, Search Console | `stats/site.mjs` |
| Boosts: Instagram's from Meta's Marketing API, TikTok Promote typed in on `/ghost/social-preview/boosts/`, `boosted` on posts (`withBoosts`) | `stats/ads.mjs` |
| Live shows (TinyIce), link clicks / LIVE NOW plays (`/.puppy/click`, or the kit's `/.site/click`), puppy pets (`/.puppy/pets`) | `stats/live.mjs` |

## Import rules (no cycles that break loading)

- `config.mjs` imports nothing of the bridge's; everything may import it.
- `stats/history.mjs` holds the helpers every stats module uses; no stats module imports `stats/stats.mjs`
  (it imports them all), so helpers never go there.
- `share/ntfy.mjs` must not import `services.mjs` (services' Postiz alerts import ntfy).
- `activity.mjs`, `pages/preview-render.mjs`, `stats/store.mjs` and `stats/story-match.mjs` import nothing of the bridge's.
- ESM allows the remaining cycle (ntfy -> pages/previews -> share/share -> ntfy) because none of them uses an
  import while loading; keep top-level code free of imported calls. The pre-commit load check catches a break.

## Files

### `ghost-bridge.mjs`
Start-up (alerts, pets, collectors), the HTTP server and every route, Ghost's webhook, stopping on SIGTERM.
- Exports: `receiveWebhook`, `sharing` (exported, used only here)
- Imports: config, activity, services, share/share, share/media (`startVideoPrep`), share/ntfy, share/pfp, share/weekly, pages/previews, stats/stats, stats/instagram, stats/youtube,
  stats/soundcloud, stats/live
- Routes: `GET /health`; `POST <HOOK_PATH>` (webhook); `GET /post.json`, `/page.json`, `/performance.json`, `/timing.json`,
  `/account.json` (handed to stats/); `GET /upnext.json`; `GET /<name>.json` (numbers files); `POST /.puppy/pets`,
  `POST /.puppy/click` (or `/.site/click`), `GET /pets.json`, `GET /metrics`; `GET <PHOTOS_BASE>/...`; `GET|POST /(ghost/)social-preview/...`;
  `GET /previews/...` (DRY_RUN previews)

### `activity.mjs`
What the bridge is doing right now and what it finished, for the corner popover on the Social queue and Social preview
pages (`GET <DRAFT_BASE>/activity.json`, served by pages/preview-routes: the last 15 minutes, or `?history=1` a page of
the history, `limit`/`before`): a share (ghost-bridge.mjs, with the networks that failed), a video read or made to fit
(share/media's `probeOnce`, `makeCopy`), a Social preview being drawn (pages/preview-routes, `quiet`: not kept once
done), each save (pages/preview-routes). The history: the newest 200 within 30 days, in data/activity.json
(`keepActivity`, at start-up in ghost-bridge.mjs).
- Exports: `busy`, `activityNow`, `keepActivity`
- Imports: nothing of the bridge's

### `config.mjs`
Every setting from the environment (UPPER_CASE exports, one per variable or derived list such as `LIMITS`,
`IMAGE_LIMITS`, `INSTAGRAM_IDS`, `TIKTOK_IDS`), the log, and posted.json / custom.json.
- Exports: `env`, `log`, `isDry`, `previewStore`, `loadState`, `recordShared`, `loadCustom`, `editCustom`, `setCustom`, `setFrame`, `channelKey`
- Exports: `SITE_HOST`, `SITE_NAME`, `ID_PREFIX`, `METRIC_PREFIX`, `SITE_HOSTS`, `LIVE_HOSTS`, `PETS`, `networkOn`, `GRAFANA_URL` (the site's
  values from its instance profile; neutral defaults, `GRAFANA_URL` empty = no buttons: kit step A4)
- Imports: nothing of the bridge's

### `services.mjs`
Postiz's public API and its notifications passed on to ntfy; a minimal Postgres client for Postiz's database; Ghost's
Admin API (JWT from `GHOST_ADMIN_API_KEY`).
- Exports: `postiz`, `postizChannels`, `uploadMedia`, `uploadFile`, `startPostizAlerts`, `PG`, `pgQuery`, `ghostToken`, `GHOST_KEY_FIX`, `ghostPostByUuid`, `ghostSiteOrigin`, `ghostAdmin`, `ghostUploadImage`, `ghostMembers`, `checkGhostKey`, `ghostPublished`
- Imports: config, share/ntfy

### `share/share.mjs`
`handlePost`: channels, media, captions, auto-post vs draft + ntfy, recording (`again`: past posted.json, earlier shares kept; `only`: just those cards, a Story apart from its feed post); `musicRouting` (IG/TikTok mode);
`upNextDoc` for `/upnext.json` (same rules, nothing uploaded); `moveStory`: a shared post's Story still to come, at a new time.
- Exports: `handlePost`, `musicRouting`, `upNextDoc`, `upNextNotes`, `storyToCome`, `moveStory`
- Imports: config, services, share/content, share/media, share/ntfy

### `share/content.mjs`
Reading Ghost's HTML, then each channel's caption fitted to its limits, the featured link's line (`featuredLine`), tagged links.
- Exports: `bodyText`, `LINK_RE`, `findVideo`, `findCoverImages`, `findAudio`, `findAudioThumb`, `findGalleryImages`, `clipFromTags`, `cleanLink`, `postLinks`, `findListenLink`, `chosenListen`, `featuredLine`, `splitHashtags`, `channelText`, `buildLines`, `buildContent`, `tagLink`, `campaignOf`, `stickerLink`, `hookOf`, `coverOf`
- Imports: config, pages/preview (`esc`)

### `share/media.mjs`
Photos converted only where a platform needs it (`IMAGE_RULES`, `POSTABLE`), Instagram's crop at the saved framing,
the video made to fit every network when it doesn't (`VIDEO_RULES`, `fitVideo`; made ahead in the background for drafts
and scheduled posts into data/videos/: `startVideoPrep`, `prepareVideo`), the audiogram clip.
- Exports: `IMAGE_RULES`, `POSTABLE`, `fitImages`, `fitContext`, `uploadAsJpeg`, `VIDEO_RULES`, `videoFixes`, `videoArgs`, `videoTools`, `fitVideo`, `makeAudiogram`, `pathOf`
- Exports: `VIDEO_DIR`, `prepareVideo`, `prepareVideos`, `cleanVideos`, `startVideoPrep`
- Imports: config, activity (`busy`), services (`uploadFile`, `ghostAdmin`), share/content

### `share/ntfy.mjs`
Sending to ntfy (4096-byte cut), the "finish in the app" and #bigdrop Story notifications, take-off notices, and
notifications kept for a time (a Story's own: later.json, sent when due).
- Exports: `notify`, `notifyManual`, `notifyBigDrop`, `notifyCover`, `notifyHook`, `notifyExtras`, `fitMessage`, `STORY_GAP_MS`, `ntfySends`, `startTakeOffNotices`, `notifyAt`, `moveLater`, `sendDueLater`, `startLaterNotices`, `whenText`
- Imports: config, pages/previews (`photoPage`), share/content (`stickerLink`), stats/history

### `share/pfp.mjs`
Seasonal profile pictures: every hour reads the theme's `seasons.json` from Ghost, and when today's season (in
`SITE_TIMEZONE`) starts or ends, sends the ntfy reminder listing `PFP_NETWORKS`; state in `data/pfp.json` (no `seasons.json`, as
with the kit's theme: logged once, no reminders).
- Exports: `PFP_SEASONS`, `PFP_NETWORKS`, `today`, `seasonOn`, `checkSeason`, `startSeasonalPfp`
- Imports: config, services (`ghostSiteOrigin`), share/ntfy (`notify`), stats/history

### `share/weekly.mjs`
The weekly summary: every 15 min checks whether `WEEKLY_SUMMARY_AT` (in `SITE_TIMEZONE`) has passed since the last one
sent (`data/weekly.json`), and sends the week before's visitors, new members, followers gained (stats.db account
checks), best posts (`performanceDoc`), most-read pages (Tinybird) and live shows to ntfy. Read only.
- Exports: `WEEKLY_SUMMARY`, `parseAt`, `lastDue`, `weekDoc`, `weekMessage`, `checkWeekly`, `startWeeklySummary`
- Imports: config, share/ntfy (`notify`), stats/history, stats/performance (`performanceDoc`)

### `pages/preview-render.mjs`
Renders preview pages (each channel's mock-up, and a published post's Share again now), the Social queue page and the photos page, each with the kit's "Source" link (`SOURCE_URL`, the AGPL's offer); rendering only.
- Exports: `esc`, `escAttr`, `previewPage`, `photosPage`, `renderPreview`, `sharedPage`
- Imports: nothing of the bridge's

### `pages/preview-routes.mjs`
Dry-run previews written to `data/previews/` and served; photo pages (photos.json, `PHOTO_PAGE_DAYS`); the draft
Social preview (`staffSignedIn` via Ghost's session cookie, cached per a hash of the post Ghost sends) and its saves (a script's may bring an Admin API token instead: `tokenAccepted`; custom text,
featured link, frames, the Reel's and the TikTok's covers (each its own: picked, or uploaded to Ghost's images and kept to pick again), the Story's sticker, time and caption, the Reel/TikTok on-screen hook, the extra notifications).
- Exports: `writePreview`, `servePreview`, `serveFile`, `PREVIEW_SETTINGS`, `draftPage`, `photoPage`, `servePhotos`, `serveDraftPreview`, `cleanDraftMedia`, `sendJson`, `zonedTime`
- Imports: config, activity, services, pages/preview, share/content, share/share (`handlePost`, run fully dry; `moveStory`), stats/ads (`serveBoosts`)
- Routes (called from ghost-bridge.mjs): `/previews/...`, `<PHOTOS_BASE>/<id>/[n]`, `/ghost/social-preview/` (Social queue), `/ghost/social-preview/activity.json` (the popover),
  `/ghost/social-preview/<uuid>/` + `POST .../custom`, `.../listen`, `.../frame`, `.../cover`, `.../cover-upload`, `.../sticker`, `.../story-at`, `.../story-caption`, `.../hook`, `.../extras`, `.../share`
  (with ghost-bridge.mjs's `sharing` and its share, passed in: no import of it)

### `stats/stats.mjs`
`startStats`: the generic `collector()` loop, Postiz channels/analytics for the collectors, runs the grouped
collectors, and answers the stats routes; `/metrics` lines; `/account.json` itself. Its `run(name)` and `live` poll one
collector now (the tests).
- Exports: `startStats`
- Imports: config (`METRIC_PREFIX`, `networkOn`), stats/history, stats/performance, stats/timing, stats/post, stats/social, stats/site, stats/live, stats/ads

### `stats/history.mjs`
Helpers (dates, JSON files, Tinybird, `archive()`, insights, per-day records) and each post over time in stats.db: `NETWORKS`,
`LABELS`, `POST_KIND`, tracking, account checks, first-days checks, take-offs, site links.
- Exports: `DAY`, `day`, `num`, `text`, `readJson`, `writeJson`, `writeJsonSync`, `fetchJson`, `TB`, `tbPipe`, `archive`, `archiveFile`, `archiveRead`, `askLearned`, `insightValue`, `insightBreakdown`, `audienceLists`, `IG_DAY_ZONE`, `zoneDay`, `zoneHour`, `withHistory`, `last30`, `posts30`, `perDay`, `gainsByDay`, `mergeDaily`
- Exports: `storeFor`, `setStoreLog`, `NETWORKS`, `NETWORK_ALIASES`, `LABELS`, `POST_KIND`, `historyKeys`, `postKeys`, `postRef`, `withPostedMs`, `everyText`, `trackPosts`, `keepLastOverZero`, `trackAccount`, `importAccountDays`, `ACCOUNT_KEYS`, `ACCOUNT_DAYS`, `accountGains`, `WEEKLY`, `withWeekly`, `EARLY_HOURS`, `trackEarly`, `setTakeOffNotice`, `takeOffWords`, `surgingRefs`, `earlyAt`, `readHistory`, `thin`, `hoursOld`, `withOlder`, `toCheck`, `META_CALLS_PER_HOUR`, `postsPerPoll`, `totalsByDate`, `median`, `addSiteHosts`, `sitePath`, `siteLinks`
- Imports: config (`SITE_HOSTS`), stats/store

### `stats/performance.mjs`
"vs your usual" and "vs industry" verdicts added to every network file; `/performance.json` (`performanceDoc`, also
the weekly summary's best posts).
- Exports: `SIGNALS`, `perfContext`, `performance`, `withPerformance`, `performanceDoc`, `performanceRoute`
- Imports: stats/history

### `stats/timing.mjs`
When to post: one Bayesian model per network (weekday, part of the day, kind of post), High/Medium bars checked against shuffled posts in the background; `/timing.json`.
- Exports: `timingRoute`
- Imports: stats/history

### `stats/post.mjs`
One post up close for the Post dashboard: numbers over time, vs typical at the same age, verdict, its site page
(`pageFor`). And `/page.json` for the Page dashboard: every post whose `pageFor` page is the one asked for, and the
page's visitors by network (Tinybird `api_top_sources`, grouped with `SOURCE_RULES`, which it also hands the
dashboard's members query as `rules`).
- Exports: `pageFor`, `postRoute`, `pageRoute`
- Imports: stats/history, stats/performance

### `stats/store.mjs`
stats.db through `node:sqlite`: tables posts / checks / days / surges / account / meta, daily `VACUUM INTO` backups.
All SQL lives here.
- Exports: `openStore`
- Imports: nothing of the bridge's

### `stats/instagram.mjs`
Instagram account + posts + Stories + profile days, straight from Graph with Postiz's token; writes instagram.json.
- Exports: `IG_STATS`, `IG_STATS_FILE`, `startInstagramStats`, `pollInstagramStats` (one poll: the tests), `pollInstagramAudience` (one audience check: the tests)
- Imports: config, services (`PG`, `pgQuery`, `postiz`), stats/history, stats/performance, stats/ads (`withBoosts`), stats/story-match

### `stats/story-match.mjs`
Matches Instagram Stories to the shares in posted.json by time; sets each one's `share` and, when Instagram has none, its caption.
- Exports: `matchStories`
- Imports: nothing of the bridge's

### `stats/youtube.mjs`
YouTube Data + Analytics APIs (token swapped from Postiz's refresh token), per-video days (`ytVideoDays`).
- Exports: `YT_STATS`, `YT_STATS_FILE`, `startYouTubeStats`, `pollYouTubeStats` (one poll: the tests)
- Imports: config, services (`PG`, `pgQuery`), stats/history, stats/performance

### `stats/soundcloud.mjs`
SoundCloud with the bridge's own app (client credentials), daily history from totals.
- Exports: `SC_STATS`, `SC_STATS_FILE`, `startSoundCloudStats`, `pollSoundCloudStats` (one poll: the tests)
- Imports: config, stats/history, stats/performance

### `stats/social.mjs`
Collectors run by stats/stats.mjs, one function each.
- Exports: `bluesky`, `threads`, `tiktok`, `mixcloud`
- Imports: stats/history

### `stats/site.mjs`
Collectors for the site: Ghost (Admin API + Tinybird, per-post days), Cloudflare (GraphQL), Search Console (JWT).
- Exports: `ghost`, `cloudflare`, `search`
- Imports: config (`SITE_HOST`), stats/history

### `stats/ads.mjs`
Boosts (paid posts): the `ads` collector (Meta's Marketing API with `META_ADS_TOKEN`, ads matched to Instagram posts;
typed TikTok Promotes from ads-typed.json) -> ads.json; `withBoosts` marks boosted posts in instagram/tiktok.json before
their verdicts; `serveBoosts` is the staff page that types them in (preview-routes calls it after the sign-in check).
- Exports: `ads`, `adAccount`, `withBoosts`, `serveBoosts`
- Imports: config (`STATE_FILE`, `DRAFT_BASE`), stats/history, pages/preview-render

### `stats/live.mjs`
Live shows from TinyIce's status (and the relays', with LIVE_RELAYS: k8s), theme click beacons (clicks.json, counters; also the LIVE NOW bar's hiccups), puppy pets (pets.json).
- Exports: `liveShows`, `siteClicks`, `pets`, `countPets`, `savePets`, `startPets`
- Imports: config, stats/history
