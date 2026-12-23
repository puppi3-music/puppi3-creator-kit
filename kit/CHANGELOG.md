# Changelog

What each version of Puppi3's Creator Kit changes for a site already running. Your version is in `kit/VERSION`.
How to update: the Operations guide (`kit/docs/operations-guide.html#upgrade`).

From 1.2.2 on, each change has a `###` heading saying what it does, a short paragraph or two, then **Your site:**
(what to run, if anything) and **Restarts:** (what goes down, and for how long), each its own paragraph. The release workflow joins wrapped
lines, since GitHub's release notes break wherever the text does.

## 1.9.0

**All of it at once:** take a backup first (the Operations guide's Backups): Ghost and Postiz both change their
databases the first time they start on this version, and the backup is the only way back. Then, at a quiet hour with
nothing about to be posted and no stream running, `kit/kit.sh <folder> up -d` (Compose) or
`k8s/up.sh <folder> <overlay>` (Kubernetes) brings everything below: a minute or two without the site while Ghost
starts, a few minutes without Postiz. Afterwards, with the live module, add one line to TinyIce's settings (Wrong
passwords on the live stream's server, below), and close Postiz's sign-ups if `kit/kit.sh` warns that they're open.
There's no theme to upload this time. On Kubernetes, before updating, look at what's in your site's
`data/traefik/dynamic/`: files of your own there are loaded from this version on (Your own Traefik middlewares, below).

### The Social preview's settings can be set by a script

A draft's Social preview (its own captions, the on-screen hooks, the Reel and TikTok covers, the Story's time,
caption and sticker, the featured link, the framing, the extra notifications) could only be changed on the page itself,
signed in to Ghost Admin. A script of yours can now set them too, with a Ghost Admin API token from a custom
integration's key, the same kind of token Ghost's own Admin API takes. The bridge asks your Ghost whether it accepts the
token before saving anything. Sharing a post again, and seeing the pages, still need Ghost Admin's sign-in.

**Your site:** the usual update; nothing changes unless a script uses it.

**Restarts:** the bridge, a few seconds (no share is cut short: it waits for one in progress).

### A Cloudflare Tunnel instead of open ports

A site can now be reached through a Cloudflare Tunnel: the server connects out to Cloudflare, so ports 80 and 443
needn't be open, and nobody can go around Cloudflare to the server. It's a third choice for `BEHIND_CLOUDFLARE`, `tunnel`,
beside `true` and `false`, on Docker Compose and Kubernetes. On EKS and GKE the site then has no public load balancer.

**Your site:** the usual update; nothing changes unless you switch to it. The Setup guide's "A Cloudflare Tunnel" has
the steps, and how to move a running Compose site without turning visitors away.

**Restarts:** Traefik, a few seconds, at this update and again when you switch.

### A log of errors and sign-in attempts (Docker Compose)

Traefik now keeps the requests that ended in an error and every sign-in attempt, for 14 days, in
`data/traefik/logs/`, so you can see who has been trying to get in. Only root can read it. It has visitors' addresses
and browsers, but no cookies, no passwords and nothing after a `?` in an address, where sign-in links carry their
secret. All other requests are dropped within a minute and never reach the disk. The Operations guide says how to read it.

**Your site:** the usual update. A new small container, `access-log`, does the sorting.

**Restarts:** Traefik, a few seconds (the same restart as above).

### Kubernetes: certificates survive Traefik's restarts

When Traefik's pod was recreated, the cluster loosened the permissions on Let's Encrypt's files, and Traefik then
left Let's Encrypt out, so the site could end up without a valid certificate. They're now put right before Traefik
starts.

**Your site:** on Kubernetes, the usual update; nothing to do on Compose.

**Restarts:** Traefik, a few seconds.

### Grafana's read-only login: three more things it can read

Grafana's login to Ghost's database can now also read when members signed in, who is signed in to Ghost Admin
(email, address, browser and time), and who asked for a sign-up or sign-in link in the last day. The last two go
through views that leave out everything secret, the links themselves included. They're for a Security dashboard the kit
doesn't have yet; Grafana still can't read staff logins, sessions, sign-in links, API keys or Ghost's settings.

**Your site:** the usual update; nothing shows yet.

**Restarts:** none.

### Wrong passwords on the live stream's server lock out only whoever typed them

TinyIce, the live module's stream server, bans an address after five wrong passwords. Every visitor reached it under
Traefik's address, so five wrong tries by anyone banned everyone listening through the site. Traefik now passes on the
visitor's own address, and a site made from this version on tells TinyIce to believe it. A site that already has the
live module needs that line added by hand, once. TinyIce's admin pages also stay closed on the public name with the new
Cloudflare Tunnel.

This covers visitors who come through the site. On the stream's own port, 8222, someone on your own network can still get
round the ban, so keep that port closed to everyone but your streaming software: the Setup guide's Live says how.

**Your site:** only with the live module, and not during a stream. On Compose, after the usual update, open
`data/icecast/tinyice-data/config.json` in your site's folder, add this line right after the first `{`, then run
`kit/kit.sh <your site's folder> restart tinyice`:
`"trusted_proxies": ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],`
On Kubernetes the file is on TinyIce's volume, `/data/config.json` in the `tinyice` deployment: add the same line
there, then restart that deployment.

**Restarts:** TinyIce, a few seconds, at the update and again after the line: a stream running then is cut off.

### Your own Traefik middlewares on Postiz and the social previews

`SITE_MIDDLEWARES` adds middlewares of your own (your response headers, for example) to the site's pages.
`SOCIAL_MIDDLEWARES` in `site.env` now does the same for Postiz and the drafts' social previews. It's a comma list too, but
each name needs `@file` after it: `my-headers@file`. A name Traefik doesn't know takes both away: Postiz answers 404,
and a Social preview opens Ghost Admin instead. Traefik's log names the middleware it couldn't find.

On Kubernetes neither setting could name a middleware of your own, since the cluster's Traefik had only the kit's
files. `k8s/up.sh` now gives it your site's own too: the `.yml` files in your site's folder under
`data/traefik/dynamic/`, as on Compose (all but `kit-*.yml` and `lan-only.yml`).

**Your site:** the usual update; nothing changes unless you set it. On Kubernetes, look in `data/traefik/dynamic/`
first: files of your own there were ignored until now, and are loaded from this version on.

**Restarts:** none, or Postiz and the bridge once if you set it. On Kubernetes, Traefik for a few seconds when your
own files change.

### Traefik 3.7.23

Traefik goes from 3.7.13 to 3.7.23, the newest 3.7, with its security and bug fixes. Nothing in the kit's routes or
settings had to change. Its log may show a new warning about post-quantum TLS options; it's harmless.

**Your site:** the usual update.

**Restarts:** Traefik, a few seconds without the site (the same restart as above).

### Ghost 6.84.2

Ghost goes from 6.69.0 to 6.84.2. The versions between fix security holes: a staff member's profile could be used to take
over the owner's account, and members' accounts could be taken over. Update soon. Your posts, members, settings, theme and
page views stay, and everyone stays signed in. Ghost Admin's editor looks a little different: Ghost rebuilt it.

Ghost changes its database the first time the new version starts, and 6.69.0 can't run on the changed one: the backup
you take before updating is the only way back.

A new Ghost also brings new files for its analytics. On Docker Compose, newer versions of Compose left the container that
installs them (`tb-setup`) as it was, so they could stay uninstalled. It now runs again whenever Ghost's version changes.

**Your site:** take a backup first (the Operations guide's Backups), at a quiet hour, then the usual update. Don't stop
Ghost while it starts.

**Restarts:** Ghost, a minute or two without the site.

### Postiz 2.30.1

Postiz goes from 2.24.0 to 2.30.1. Several of the versions between are marked by Postiz as security updates to install
as soon as possible. Your channels, scheduled posts and API key stay, and the bridge works with it as before.

Postiz changes its database the first time the new version starts, and 2.24.0 isn't meant to run on the changed one:
the backup you take before updating is the only way back.

**Your site:** take a backup first (the Operations guide's Backups), at a time when nothing is about to be posted. Then
the usual update. Afterwards, look at Postiz's calendar and channels.

**Restarts:** Postiz, a few minutes. A post due in that time goes out when it's back.

### Security updates for the databases, Temporal, Grafana and Prometheus

The programs around Ghost and Postiz move to their newest security fixes: PostgreSQL 17.12 and 16.16, Redis 7.2.17,
Temporal 1.28.4 and its web page 2.61.0, Grafana 13.2.9, Prometheus 3.13.7 (from 3.5.0), cAdvisor 0.61.1, node-exporter
1.13.1, blackbox-exporter 0.30.0, and Node.js 24.24.0 under the bridge. On Kubernetes also json-exporter 0.8.0, Google's
Cloud SQL proxy 2.28.4, and Alpine 3.22.8 under the stream's relays. Your posts, channels, scheduled jobs, dashboards and
their history stay.

PostgreSQL's notes ask for two kinds of index to be rebuilt after this update. The kit's databases have neither, so
there's nothing to rebuild.

**Your site:** the usual update.

**Restarts:** Postiz with its databases and Temporal, a few minutes (the same restart as above); Grafana and Prometheus,
a minute without the dashboards; the bridge, a few seconds.

### A warning while anyone can make a Postiz account

Setup leaves Postiz's sign-ups open so you can make your own account. `kit/kit.sh` now says so after every `up` until
they're closed, since anyone who finds the address could make one too.

**Your site:** if you see the warning and your account is made, set `POSTIZ_DISABLE_REGISTRATION=true` in
`secrets/postiz.env` and run `up -d` again. On Kubernetes nothing warns you: check that line yourself, then run
`k8s/up.sh` again.

**Restarts:** none, or Postiz once when you close sign-ups.

### Grafana: the Page dashboard's top bar says just "Page"

It used to repeat the page's address, which comes from the link that opened the dashboard, so a link made by someone
else could put text of their own in the bar. The page is still named in the dashboard's Page menu.

**Your site:** the usual update.

**Restarts:** none.

### For contributors: the tests' social preview, stream and middleware checks

`k8s/test/test.sh`'s check that the social preview route reaches the bridge no longer fails on a page that works:
it read only the start of the page, which failed the check now that the page is bigger. The test now also types five wrong
stream passwords as one visitor and checks that TinyIce bans that visitor and nobody else.

`kit/test.sh` and `k8s/test/test.sh` now give their site a middleware of its own and check that `SOCIAL_MIDDLEWARES` puts
it on Postiz's pages and the social previews and nowhere else, and on Kubernetes that `SITE_MIDDLEWARES` puts it on the
site's pages.

**Your site:** nothing to do.

**Restarts:** none.

## 1.8.1

### Bots kept off the sign-up form (optional)

Bots type strangers' addresses into sign-up forms, and the site then mails each of them a link they never asked for.
Cloudflare Turnstile can now check that whoever signs up or signs in is a person before Ghost sends anything. Most
visitors never see it; now and then one gets a box to tick under the form's button. It's off unless you switch it on,
and Cloudflare's widget for it is free.

While it's on, Ghost's embeddable sign-up form on another website stops working, since it can't do the check. Staff
signing in to Ghost Admin aren't affected.

**Your site:** the usual update; nothing changes until you switch it on. To do that, upload this release's theme zip
in Ghost first (without the theme's part nobody could sign up), then make a widget in Cloudflare and put its two keys,
`TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, in `secrets/traefik.env`: the Setup guide's Keeping bots off the
sign-up form has the steps, and what another theme needs.

**Restarts:** Traefik with the update, and once more when you set the keys: a few seconds without the site each time.

### Traefik no longer holds the Docker socket

Traefik reads Docker to find the routes set on containers, and it used to do that through Docker's socket, which is
full control of the server: a flaw in Traefik could have used it. Now a small read-only go-between, `docker-proxy`,
answers only what Traefik asks (which containers run, their labels, their events) and refuses everything else,
changes above all. It's one more small container in the Traefik stack, on a network only Traefik shares.

**Your site:** the usual update.

**Restarts:** Traefik, a few seconds without the site.

### A stack run on its own opens fewer ports, and your own Traefik middlewares

For a stack run without `kit/kit.sh`: Ghost's and the analytics' ports now answer the server itself only, Traefik's
dashboard has no port of its own (it's at `traefik.<LAN_DOMAIN>`, home network only), and `HTTPS_REDIRECT` and
`SITE_MIDDLEWARES` reach Traefik. A kit site had all of that already, apart from `SITE_MIDDLEWARES`: a comma list of
Traefik middlewares from files of your own in `data/traefik/dynamic/`, added to the site's router (your own response
headers, for example).

**Your site:** nothing to do.

**Restarts:** none beyond Traefik's, above.

### The Story's sticker can point at any link in the post

On the Social preview, an Instagram Story you post by hand has a **Sticker link** menu. Besides *Automatic* (the
featured link), *No link* and *Another address…*, it now lists every link in the post, as the featured link's menu
does, and the post itself, so the sticker can point somewhere other than the featured link without typing it in. And
a draft's empty **Post the Story at** box now opens on today at the next quarter hour, ready to change; left as it
is, nothing is saved.

**Your site:** the usual update.

**Restarts:** the bridge, a few seconds (a share in progress finishes first).

### For contributors: `kit/test.sh --clean`, and what it's doing

`kit/test.sh` and `kit/demo/demo.sh` take `--clean`, which also removes the images the run pulled or built and
Docker's build cache (all of it: Docker can't tell the kit's apart). `kit/test.sh` says what it's doing while it
runs, and a test site's folder that Docker brought back after a crash gets the commands that remove it.

**Your site:** nothing to do.

**Restarts:** none.

## 1.8.0

**All of it at once:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings
the bridge's changes below (the bridge restarts for a few seconds; a share in progress finishes first). The stacked
buttons are in the theme: upload this release's theme zip in Ghost (the Operations guide's update steps).

### Videos made to fit ahead, and a faster Social preview

A video a network can't take (4K, HEVC, FLAC sound...) used to be made to fit when the post went out, which took
minutes. Now the bridge makes that copy in the background while the post is a draft or scheduled, checking every
`VIDEO_PREP_MINUTES` (5; 0 goes back to making it only when shared), and the Social preview's media line says whether
it's being made or ready. The Social preview is quicker too: the site's own videos, sound and pictures are read
straight from Ghost rather than through Cloudflare, a new video is read once rather than on every reload, and a
draft waits at most 5 seconds for it. A slow draw says why in the bridge's log.

**Your site:** the usual update, nothing else to do. To change how often it checks, set `VIDEO_PREP_MINUTES` in
`site.env`. The copies wait in the bridge's `data/videos/` and go once shared, or 7 days after nothing needs them.

**Restarts:** the bridge, for a few seconds.

### A cover for each network, extra notifications, the Story caption where Instagram puts it

On the Social preview, the Reel and the TikTok each have their own cover now (a cover picked before stays on both),
a picture you upload is offered on both cards and stays there to pick again, and a pick shows at once instead of
reloading the page. A new Extra notifications list sends whoever posts anything else to copy, such as a YouTube first
comment, each as its own notification with a Copy button. The Story caption is drawn where Instagram's Add a caption
puts it, and the reminder says to paste it there.

**Your site:** the usual update, nothing else to do.

**Restarts:** the bridge, for a few seconds.

### What the site is busy with, and its history

The Social preview and the list of posts shared have a small box in the corner showing what the bridge is doing
right now (a post being shared, a video being read or made to fit, a preview being drawn, each save), with failures
kept until closed. A History button opens what it did over the last 30 days. The list of posts shared is now called
the Social queue, since it shows drafts and scheduled posts too.

**Your site:** the usual update, nothing else to do.

**Restarts:** the bridge, for a few seconds.

### The staff buttons stacked

A draft's preview opened inside Ghost Admin's View site has both the Social preview and the Social queue buttons,
which sat on top of each other. They now stack in one box in the corner, Social queue underneath.

**Your site:** upload this release's theme zip in Ghost (`puppi3-creator-kit-theme.zip`, the Operations guide's
update steps). Until then the two buttons keep covering each other there.

**Restarts:** nothing.

## 1.7.0

**All of it at once:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings
all four changes below: the bridge restarts for a few seconds (a share in progress finishes first), and on Compose
Postiz restarts too, for about a minute.

### An on-screen hook for Reels and TikToks

The Instagram and TikTok cards on the Social preview each have an On-screen hook box: a short line to show over the
start of the video. The card shows it over its picture as you type. The bridge never puts it on the video: when you
finish the post in the app, a notification brings it to copy, so its font, place and timing are yours. The Story
caption box is smaller too, with a 250-character limit, since it's text on the Story, not a feed caption.

**Your site:** the usual update, nothing else to do.

**Restarts:** the bridge, for a few seconds.

### HEVC videos shared as H.264

Threads failed a 1080p HEVC video that the other networks took, saying only "UNKNOWN", so an HEVC video is now
shared as an H.264 copy, like a 4K one. Its sound is copied as it is.

**Your site:** the usual update, nothing else to do. Posting an HEVC video takes a little longer, for the copy.

**Restarts:** the bridge, for a few seconds.

### A post shared again keeps each Story's own time and caption

Each round of a post shared again keeps the Story time and caption it went with, so its Story is matched to the
right round. The "… more" in a long caption on the Social preview no longer splits a word onto its own line.

**Your site:** the usual update, nothing else to do.

**Restarts:** the bridge, for a few seconds.

### Postiz restarts its own backend when it hangs

Postiz's backend can hang at start with its API never answering, and Docker doesn't restart an unhealthy container.
Postiz's healthcheck now restarts the backend itself once the API has been down for 4 minutes.

**Your site:** the usual update. On Kubernetes nothing changes: its liveness probe already restarts the pod.

**Restarts:** Postiz on Compose, for about a minute.

## 1.6.3

**All of it at once:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings
all three changes below: the bridge restarts, for a few seconds (a share in progress finishes first).

### Instagram Stories know which post they came from

Instagram gives a Story no caption and nothing that ties it to the post it was shared for, so the bridge now matches
them by time. A Story shared through the site shows the caption written for it on the Social preview, or else its
post's title, and the Post and Page dashboards count it for that post's page, marked as a guess. Stories already
collected are matched too.

**Your site:** the usual update, nothing else to do.

**Restarts:** the bridge, for a few seconds.

### An easier Boosts page

Typing in a TikTok Promote is now four steps: pick the video by its cover (and play it to be sure), the dates with a
Still running box, what it cost, what it brought. The list shows every number, and clicking a row opens it to change.

**Your site:** the usual update, nothing else to do. A cover shows once TikTok's numbers have been read again.

**Restarts:** the bridge, for a few seconds.

### Clearer notes in Social's Up next, and Past shows with nothing in range

Up next's notes are now one to a line, with shorter links and the Story's time in the site's own time zone. Content's
Past shows no longer fails when no show falls in the time range.

**Your site:** the usual update, nothing else to do.

**Restarts:** the bridge, for a few seconds; Grafana doesn't.

## 1.6.2

### Instagram's hour-by-hour charts no longer go blank for the first hours of the day

Instagram counts its days in Pacific time, but the bridge read its reach, profile views and link taps so far today by
the UTC date, so Platforms' hour-by-hour lines for them (time ranges of 7 days or less) were empty from midnight UTC
until Instagram's own day began, 7 or 8 hours later, every day, and jumped when it did. They're now read by Instagram's
own day: the lines run through the night, and start again from nothing at Pacific midnight. Profile views and link taps
now come from Instagram itself too, as reach already did. The per-day charts don't change.

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge (on Kubernetes, `k8s/up.sh`).

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

## 1.6.1

**All of it at once:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings
both changes below: the bridge restarts, for a few seconds.

### Videos made to fit every network

A video one of the networks would refuse is now shared as a copy that fits them all, instead of failing after the
upload (Threads turned down a 4K HEVC clip with FLAC sound and a camera's data tracks with only "UNKNOWN"). One
that's over 1920 pixels on its long side, over 60 frames a second, 10-bit, not H.264 or HEVC, with sound that isn't
AAC or is over 48 kHz, or with extra tracks becomes H.264 at most 1920 on the long side with AAC sound, changing only
what has to change; the website keeps the original. Making it takes a few minutes when the post goes out, and the
Social preview's media line says what will be changed. A video that can't be read goes as it is, as before
(Posting guide, "Adding sound").

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge (on Kubernetes, `k8s/up.sh`).

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

### A cover for a Reel or a TikTok

A video post's Instagram and TikTok cards on the Social preview have a new **Cover** row: the video's first frame,
one of the post's pictures, or one you upload. Neither network lets anything but its app set a cover, so the video
goes as it is and a "🖼️ Cover" notification brings the picture, with the steps to set it in the app. A TikTok that
posts straight away (`TIKTOK_METHOD=DIRECT_POST`) gets none, since its cover can't be changed after (Posting guide,
"Checking the social posts" and "🖼️ Cover").

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge (on Kubernetes, `k8s/up.sh`).

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

## 1.6.0

**All of it at once:** for boosts, add the ad account's settings first (Boosts, below), then
`kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings all four changes below:
Postiz restarts for about a minute, the bridge and the site's Grafana for a few seconds each.

### Boosts: what paid posts cost and bought

The bridge now collects boosts. Instagram posts boosted in the app are read from your Meta ad account: what each
cost, the people it reached, the follows and profile visits it brought, per day. TikTok has no way to read a
Promote's numbers, so a new staff-only Boosts page (linked from Shared posts) takes them as you copy them from
the app. A boosted TikTok's views include the paid ones, so it's no longer used as the "usual" for other videos.
On the dashboards, Platforms has a Boosts row (30-day spend, seen, cost per 1000 seen and per follow, spend per
day, every boost) and a boosted post's Post dashboard a Boost row; the Analytics guide's "Is boosting worth it?"
says how to read them.

**Your site:** for Instagram, add `META_ADS_TOKEN` and `META_AD_ACCOUNT_ID` to the social module's secrets (the
Networks guide's Boosts section says how to make the token), then `kit/kit.sh <folder> up -d` (on Kubernetes,
`k8s/up.sh`). Without them only the Boosts page works.

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

### "Back to the usual pfp" can bring the usual picture

When a seasonal outfit ends, the "🐶 Back to the usual pfp" notification now has your everyday profile picture
attached, with a Save picture button, the same way the outfit's own reminder does, when the site's theme has one
(`assets/images/pfp/usual.png`). A theme without it, like the kit's own, gets the reminder's text alone, as before.

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge (on Kubernetes, `k8s/up.sh`).

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

### Postiz shows as unhealthy when its server has died

After a power cut, Postiz could start before its Redis: its page still loaded, but everything else answered 502
for hours. Its health check now asks its API too, so that shows as unhealthy (on Kubernetes the pod restarts
itself), and the bridge's numbers carry on meanwhile with the channels Postiz last listed (Operations guide,
Troubleshooting).

**Your site:** `kit/kit.sh <folder> up -d` after updating (on Kubernetes, `k8s/up.sh`). If it shows unhealthy:
`kit/kit.sh <folder> restart postiz`.

**Restarts:** Postiz, for about a minute, and the bridge, for a few seconds.

### Instagram: a Save rate column, smoother hourly lines, fresher audience

Instagram's posts table on Platforms has a **Save rate** (saves per 100 people reached), coloured against your
own usual, and a Sort by choice for it; saves now count double in "Doing best". Hour by hour, Instagram's reach,
profile views, link taps and reactions are a 6-hour average instead of spikes. Followers by age, gender, country
and when they're online are asked every 20 minutes (`IG_AUDIENCE_MINUTES`) instead of once a day.

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge and dashboards (on Kubernetes,
`k8s/up.sh`).

**Restarts:** the bridge and the site's Grafana, for a few seconds each.

## 1.5.0

**All of it at once:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings
all three changes below: the bridge and the site's Grafana restart, for a few seconds each.

### A caption for the Instagram Story

Every Instagram Story card on the Social preview has a new **Story caption** box, for text to go on the Story.
Instagram doesn't let anything but its app put text on a Story, so it's for a Story you post by hand: your
notification gives you the caption with a "Copy caption" button, to add with Aa in the app. A Story that posts
itself (#story with #autopost) goes without it, and its card says so (Posting guide, "Checking the social posts").

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge (on Kubernetes, `k8s/up.sh`).

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

### The Story's time can be changed after the post is out

Changing **Post the Story at** on the Social preview once the post was published saved the new time but moved
nothing: the Story still came at the old one. Now, while the Story is still waiting, a new time moves it. The
reminder for a Story you post by hand comes then, and a Story that posts itself is taken off Postiz's calendar
and put back for the new time. *With the post* sends it now. A Story that has gone out already moves nothing, and
its card says the time is for sharing the Story again (Posting guide, "Checking the social posts"). A Story that
posts itself and was scheduled before this update can't be moved from here: move it on Postiz's calendar.

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new bridge (on Kubernetes, `k8s/up.sh`).

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

### Fewer false "Visitors aren't being counted" alerts on a quiet site

On a small site, hours without a visitor are normal, and the alert took 12 quiet hours for broken counting. It now
fires when visitors' page views are failing (3 or more errors and none through in 12 hours), or when none got
through in 3 days although Ghost was answering. "Ghost's analytics have no page views since yesterday" now needs
page views to have got through in the last day, so a quiet day doesn't set it off either (Operations guide, "The
alerts").

**Your site:** `kit/kit.sh <folder> up -d` after updating brings the new rules (on Kubernetes, `k8s/up.sh`).

**Restarts:** the site's Grafana, for a few seconds: `up` restarts it when the alert rules changed, as they're read
only when it starts.

## 1.4.1

### For whoever changes the kit: the private-name checks read their words from the site's repo

The checks that keep a site's own names out of the kit (`kit/scrub.py`, the guides' build, `kit/theme-zip.sh` and
the dashboards' `render.py`) no longer carry a list of those names, since a list in the kit names what it's meant to
keep out. A site that sends the kit from its own repo lists them in a `private-words.txt` at that repo's top (one
pattern per line), which the kit never carries; in the kit's own repo there is none, and those checks find nothing
(CONTRIBUTING.md).

**Your site:** nothing.

**Restarts:** none.

### A number a network answers 0 for no longer looks like a take-off

Now and then a network answers 0 for numbers it had: TikTok once did for every video's views, for one check. The
bridge kept those 0s, so the next right answer looked like every video gaining all its views at once, and your
phone got a "📈 … is taking off" notification for each. Now a number of 5 or more that comes back as 0 keeps its
last value, on every network, for each post and the account's totals (followers and so on); that network's status
panel says so. The take-off watch and the per-day gains also measure from the most a post had reached, so a dip
that comes back isn't a gain.

**Your site:** `kit/kit.sh <folder> up` after updating brings the new bridge.

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

## 1.4.0

### Shared posts: share a post again, on the networks you pick

The bridge shares each post once, so fixing a mistake and publishing again shared nothing; the only way round it
was editing the bridge's `posted.json` by hand. A new **Shared posts** page, at `/ghost/social-preview/` on your
site, lists your scheduled posts and drafts, then each published post with what every network got (posted, in the
app, error, or a Story set for later that hasn't gone yet). A published post's Social preview now has **Share again
now**, with a box for each network it would go to (Instagram's Story apart from its feed post): it sends the post
again on the ones ticked, as Ghost has it now, and the others keep their earlier results. It can't take down what
went out before, and the newsletter isn't sent again. The kit's theme adds a **Shared posts** button inside Ghost
Admin's View site; like the Social preview, the page is only for staff signed in to Ghost Admin.

**Your site:** `kit/kit.sh <folder> up` after updating brings the new bridge and its page. For the button, upload
the new theme zip in Ghost (the Operations guide's update steps); without it the page is still at
`/ghost/social-preview/`. The Posting guide's "Sharing a post again" says how to use it.

**Restarts:** the bridge, for a few seconds (a share in progress finishes first).

### Platforms: the hourly charts' hover names without "B"

On the Platforms dashboard, a network's charts drawn "hour by hour" (a time range of 7 days or less) showed "B "
before every name when you hovered over a line, because the chart's two queries share their column names. They now
show just the name, as the "per day" charts do.

**Your site:** nothing to run: Grafana loads the new dashboard at your next `kit/kit.sh <folder> up` after updating.

**Restarts:** none.

### The postiz stack run on its own keeps its bridge as root

Run on its own (one stack under a stack manager, not through `kit/kit.sh`), the postiz stack builds its bridge's
image itself. A newer Docker Compose could build it from the bridge's own Dockerfile, which runs as the `node` user,
and the bridge then couldn't save its files ("EACCES: permission denied" in its log). The stack now says `user: root`
for the bridge, as the kit's own setup always has.

**Your site:** nothing: a site run through `kit/kit.sh` already ran it as root.

**Restarts:** none.

### For whoever changes the kit: the demo stops when Ghost gives no key

`kit/demo/demo.sh` stops with "no Admin API key for the bridge" when Ghost's answer has no key, instead of carrying
on with an empty one and failing half a minute later at the Social preview's shot.

**Your site:** nothing.

**Restarts:** none.

## 1.3.4

### A warning when the home-network-only pages refuse your own computer

On Docker Desktop, `kit/kit.sh <folder> up` now checks that Traefik's dashboard answers from the computer itself. If
it answers "Forbidden", the `proxy` and `monitoring` networks have gone stale: connections arrive from a network's
gateway instead of Docker Desktop's usual address, so Traefik's dashboard, TinyIce's admin and Grafana at home all
refuse you. kit.sh says so and how to fix it: stop the site, remove the two networks (kit.sh makes them again), start
it. The Setup guide's "The home-network-only names" has the same.

**Your site:** nothing: the check runs at your next `up`, on Docker Desktop only.

**Restarts:** none.

### The README shows the Social preview

The README's screenshots now include a draft's Social preview (Bluesky, Threads, Instagram and TikTok cards), and
the others were taken again.

**Your site:** nothing: it's docs.

**Restarts:** none.

### For whoever changes the kit: the Kubernetes test on a new cluster

`k8s/test/test.sh` gives the site 15 minutes to be ready, instead of 5, when it makes its own k3d cluster: a new
cluster downloads every image first.

**Your site:** nothing.

**Restarts:** none.

## 1.3.3

**All of it at once:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes) brings
both changes below.

### The Instagram Story's sticker: on or off, its link and its text

On the Social preview, every Instagram Story you post by hand (a #bigdrop's, or a #story that comes to you to finish)
has a Sticker checkbox: ticked by default for #bigdrop, and now a plain #story can have one too. Under it you choose
the sticker's link (the featured link as before, no link at all for a sticker of text only, or any other address; a
page on your own site gets the Instagram tag) and its text. Instagram doesn't let the bridge add a sticker, so the
notification gives you the link and the text to copy, each with its own button.

**Your site:** nothing more than the update above.

**Restarts:** the bridge, a few seconds: publish nothing in Ghost meanwhile. The site stays up.

### The Instagram Story at a time of its own

Every Instagram Story card on the Social preview has a "Post the Story at" box, in the site's time zone. It starts at
the post's own time in Ghost; pick a later one and the Story goes then: Postiz schedules a Story it posts itself, and
the notification for one you post by hand arrives at that time. The bridge keeps those notifications itself and sends
them when they're due, after a restart too, so nothing depends on the ntfy server holding them. A time that has gone
by when the post goes out sends the Story with the post, and the card warns you beforehand.

**Your site:** nothing more than the update above.

**Restarts:** none of their own.

### New guides: Networks and Cloud

The Networks guide walks through connecting each network for posts and numbers (the app to make, its keys, checking
the numbers arrive), and the Cloud guide through a busy stretch on Amazon EKS or Google GKE and back. Both are linked
from the README and the other guides.

**Your site:** nothing: they're docs.

**Restarts:** none.

## 1.3.2

### The social bridge runs on Node 24

The bridge moves from Node 22.23.3 to Node 24.22.0. Node 22 only gets fixes until April 2027; Node 24 gets them until
April 2028. Nothing it does changes, and its log no longer warns that SQLite is experimental.

**Your site:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes).

**Restarts:** the bridge, a few seconds: publish nothing in Ghost meanwhile. The site stays up.

### Two fixes in the bridge: SoundCloud share links, and short links to the home page

A featured link copied from SoundCloud's Share button (it ends in `?si=...`) wasn't recognised in the post's text, so
Bluesky and Threads showed its whole address after the link text and lost the featured line. Now the post comes out as
with any other featured link.

A short link to the home page (`example.com/b`, `/t`, `/i` or `/k`, which the bridge posts when a post links to the
home page) was counted as a page called `/b/` on the Post and Page dashboards. It now counts as the home page.

**Your site:** nothing more: the same `up -d` (or `k8s/up.sh`) as for Node 24 brings both.

**Restarts:** none of their own.

## 1.3.1

**All of it at once:** with nothing scheduled in Postiz, `kit/kit.sh <folder> up -d --remove-orphans`, then
`kit/kit.sh <folder> restart postiz`: about a minute without the site. Kubernetes and the details: each change below.

### Containers' logs stop growing at 50 MB each

Docker kept every line a container logged, for as long as the container lived. Ghost's analytics log every page
view: at 20 page views a second that's about 2.5 GB a day, until the disk fills. Each container now keeps 5 files of
10 MB and drops the oldest. Kubernetes already did this.

**Your site:** `kit/kit.sh <folder> up -d`. Each container is made again, and its old log goes with it.

**Restarts:** every container, once: about a minute without the site.

### Temporal keeps its records in Postgres: no more Elasticsearch

With the social module, Temporal (Postiz's scheduler) kept the records Postiz searches in Elasticsearch, which held
about 0.7 GB of memory. Temporal now keeps them in the Postgres it already had, and Elasticsearch is gone.

Postiz finds a post's scheduled job by searching those records, so it can cancel or change it. Jobs scheduled before
the update aren't in the new records: they still run, but Postiz can't find them, so editing or deleting a scheduled
post wouldn't stop its old version going out. Update when nothing is scheduled in Postiz (or after the last one has
gone out), or schedule those posts again afterwards.

Postiz adds the two fields it searches by when it starts, so it starts again after Temporal.

**Your site:** with nothing scheduled in Postiz, `kit/kit.sh <folder> up -d --remove-orphans` (`--remove-orphans`
removes the old Elasticsearch container), then `kit/kit.sh <folder> restart postiz`. Its data folder,
`data/postiz/temporal-elasticsearch`, can be deleted after. On Kubernetes, `k8s/up.sh` as usual, then
`kubectl -n <ID_PREFIX> rollout restart deployment postiz`, and
`kubectl -n <ID_PREFIX> delete statefulset,service postiz-temporal-elasticsearch` and its volume,
`kubectl -n <ID_PREFIX> delete pvc data-postiz-temporal-elasticsearch-0`.

**Restarts:** Temporal, and Postiz with it: under a minute without scheduling. The site stays up.

### cAdvisor holds about 20 MB instead of about 1 GB

With the monitoring module, cAdvisor measured how much disk every container's files take, and held 0.7 to 1.1 GB of
memory doing it. Nothing in the kit read those numbers: the dashboards and alerts use each container's CPU and memory
only, and the disk tiles come from node-exporter. cAdvisor now collects only those two, and holds about 20 MB.
Prometheus keeps about a quarter as many series from it, so it also uses less memory and disk.

**Your site:** `kit/kit.sh <folder> up -d`.

**Restarts:** cAdvisor only; the site stays up.

### The Setup guide says how busy a site one machine holds

Measured with up to 20 page views a second and a year of history: what that takes, and that Ghost Admin's 12-month
analytics stop working after a year of about 20,000 page views a day (a limit inside Tinybird, the same on any
machine). The Setup guide's "How big a machine" now also sizes a small, medium and large site: with every module
on, 8 GB of memory for up to about 5,000 page views a day, 12 GB for about 20,000 (with the two changes above; it
said 10 GB at least, 12 GB to 16 GB to be comfortable).

**Your site:** nothing.

### The kit's mark is Puppi3's puppy

The README, the guides' headers and tab icons, and the guides' front page show DJ Puppi3's headphones puppy instead
of the blue one. Your site's own theme and logo don't change.

**Your site:** nothing.

## 1.2.3

Security fixes from a review of the kit.

### Home-network-only pages are closed to Docker's own networks

Traefik's dashboard, TinyIce's admin and Grafana at `*.<home domain>` are meant for your home network. Setup also let
in `172.16.0.0/12`, Docker's own networks. Connections Docker hands over itself (any over IPv6, on a server with an
IPv6 address) arrive from a Docker network's gateway, so with that range anyone could reach those pages.

`kit.sh` now warns at every start when your site's `lan-only.yml` lets such an address in. On Docker Desktop, where
every connection comes from `192.168.65.1`, it says those pages answer anyone who reaches the computer.

**Your site:** take `"172.16.0.0/12", ` out of `data/traefik/dynamic/lan-only.yml`.

**Restarts:** nothing. Traefik picks it up at once.

### Ghost's mail password moves to `secrets/` on Compose

Ghost's mail settings come from `secrets/ghost-mail.env`, as on Kubernetes, instead of `config.production.json`, which
everyone on the machine can read. The example is `kit/examples/ghost-mail.env.example`.

**Your site,** if its mail is in `config.production.json`:

1. Move the `mail` part to `secrets/ghost-mail.env`, one `mail__…` setting per line.
2. Take it out of `config.production.json`.
3. Run `kit/kit.sh <folder> up -d`.

**Restarts:** Ghost, a few seconds without the site.

### The streaming port can be kept to your own addresses

The streaming software's port (8222) is all of TinyIce, its admin sign-in too, over plain http. Two new settings keep
it to your own addresses:

- `LIVE_BIND` (Compose): the one host address it listens on.
- `LIVE_SOURCE_RANGES` (Kubernetes): the ranges its load balancer lets in.

**Your site:** set the one for your setup, or add a firewall rule. The Setup guide's Live section says which.

### Postiz and Grafana see visitors' real addresses

Their public names use the real-ip middleware, as the site does, so their sign-in limits can't be dodged with a
made-up `X-Forwarded-For`.

**Your site:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes).

**Restarts:** Postiz and Grafana.

### Kubernetes: Prometheus no longer needs `nodes/proxy`

Prometheus reads the kubelets' numbers from each node directly (port 10250), and its ClusterRole no longer has
`nodes/proxy`, which would have let its token run commands in any pod.

**Your site:** `k8s/up.sh <folder> <overlay>`. Pods must reach the nodes' port 10250, as the kit's EKS and GKE
recipes allow.

**Restarts:** Prometheus.

## 1.2.2

### Tinybird uses about 0.6 GB less memory

Tinybird (the `analytics` module) needs about 1.8 GB instead of 2.4: it starts without the parts Ghost never uses
(its MCP and Kafka servers and its last CSV import worker). On Kubernetes its pod asks for 2 GiB instead of 2.5.

The image is the same; only how it starts changes. If a later image doesn't fit, it starts as before and says so in
its log.

**Your site:** `kit/kit.sh <folder> up -d` (Compose) or `k8s/up.sh <folder> <overlay>` (Kubernetes).

**Restarts:** Tinybird. Ghost's analytics pause for about a minute, and page hits sent meanwhile aren't counted.

## 1.2.1

- On Kubernetes, Traefik runs Traefik's own image (`traefik:v3.7.13`, as on Compose), with the kit's two plugins
  (real visitor addresses, the visitor's country) from a ConfigMap instead of an image of the kit's. The kit
  publishes three images now (tb-setup, the stream relay, the bridge), and a changed plugin needs only `k8s/up.sh`,
  no image build. Your site: `k8s/up.sh <folder> <overlay>` (Traefik restarts once; a few seconds without the
  site). On Compose: nothing.
- On Compose, the analytics' setup job (tb-setup) is the release's published image too, like the bridge, instead of
  one each site built: nothing at all is built on a site now, and an update brings its new version (a site's own build
  kept the old one). Your site: `kit/kit.sh <folder> up -d`. The image your site built before can go:
  `docker image rm <short name>-tb-setup`.
- The guides: tidied for this version (the Operations guide's Kubernetes troubleshooting, Ghost's versions when moving
  a site, where Ghost's theme upload is), and the README reordered, with an Updating section.

## 1.2.0

- Every image is at an exact version, the same on Compose and Kubernetes: Ghost 6.69.0, MySQL 8.0.46, PostgreSQL
  17.11 (Postiz) and 16.15 (Temporal), Redis 7.2.16, Node 22.23.3 (the bridge), busybox 1.37.0, and gscan 6.6.1 for
  the theme check. Before, `ghost:6-alpine` and the like took whatever was newest at your next pull, so a new Ghost
  could migrate your database without anyone having tried it. From now on a new version comes with a kit update and
  its line here. Your site: `kit/kit.sh <folder> up -d` (if your Ghost is already newer than 6.69.0, wait for the
  next kit version instead: Ghost can't move a database back to an older version).
- Tinybird (the `analytics` module) uses about 2 GB less memory: it ran a CSV import worker for every two CPUs
  (about 0.5 GB each, and Ghost never imports CSV); now it runs one. On Kubernetes its pod asks for 2.5 GiB instead
  of 4. The README and the Setup guide say how big a machine each module needs. Your site: `kit/kit.sh <folder> up
  -d` (Tinybird restarts; Ghost's numbers wait for it a minute).
- The Ghost stack is called `ghost` now (it was `puppi3`, the name of the site the kit came from): its files are in
  `stacks/ghost/`, and a new site keeps Ghost's data in `data/ghost/` and its database login in `secrets/ghost.env`.
  Your site: nothing. A site made before keeps its `data/puppi3/` and `secrets/puppi3.env`, and the kit goes on using
  them as they are. If you run the stacks on their own (without `kit.sh`), set `GHOST_DATA_DIR` to the Ghost stack's
  folder (the one holding `ghost/`, `db/` and `tinybird/`): its compose file stops without it, rather than starting
  Ghost and MySQL on an empty folder. On Kubernetes the database login is Secret `ghost` (it was `puppi3`):
  `k8s/up.sh` makes it from either file, and the old Secret can be deleted after the next `up.sh`.
- Nothing to build any more. The bridge, and on Kubernetes the kit's four images, come ready-made for this version
  from GitHub's registry (`ghcr.io/puppi3-music/puppi3-creator-kit/`), for Intel/AMD and ARM; the theme's zip is on
  the version's [release](https://github.com/puppi3-music/puppi3-creator-kit/releases), so Node.js isn't needed.
  Your site: `kit/kit.sh <folder> up -d` swaps the bridge you built for the published one (its data stays). On
  Kubernetes, delete `k8s/images/built.env` to use the published images, or keep building your own as before. A
  bridge you've changed yourself: `KIT_BUILD=1 kit/kit.sh <folder> up -d` builds it from your copy (CONTRIBUTING.md).
- For contributors: `k8s/test/image-pins.py` (and the commit hook) refuse a floating tag, and an image at two
  versions in different files.

## 1.1.1

Fixes for Linux, Docker 29 and Docker Desktop.

- On Linux, a site set up by a user other than root now starts. Setup gives the database (MySQL), Postiz's search
  engine and Prometheus's data the owners they run as, and leaves Prometheus's folder to you so `kit.sh` can write
  its settings there. Tinybird's tokens file is now yours too, so the analytics start. Your site, if it's on Linux
  and stopped on its first start: `sudo chown -R $(id -u):$(id -g) data/monitoring/prometheus`, then
  `kit/setup.sh <folder>` again (it keeps your files and settings), then `kit/kit.sh <folder> up -d --build`.
- Health's container panels (CPU and memory per container) work again with Docker 29 and Docker Desktop, whose
  newer image store the old cAdvisor couldn't read. Your site: `kit/kit.sh <folder> up -d`.
- Health's disk tile works on a Mac or Windows: setup now sets `DISK_MOUNT=/var/lib/docker` there. Your site, on
  Docker Desktop: add that line to `site.env`, then `kit/kit.sh <folder> up -d`.
- No more copying Tinybird's token: the bridge reads it itself, so Ghost's own numbers reach the Platforms dashboard.
  Your site: `kit/kit.sh <folder> up -d`. A `TINYBIRD_TOKEN` you copied into `secrets/postiz.env` can stay, or be
  emptied.
- On Linux, a renamed stream mount (in TinyIce's admin) now reaches the bridge when TinyIce's settings file isn't
  yours. Your site: nothing.
- `kit/theme-zip.sh` says when `zip` or `unzip` is missing.
- For contributors: `kit/test.sh` and `kit/demo/demo.sh` run on Linux, a Mac or Windows inside WSL2
  (CONTRIBUTING.md).

## 1.1.0

The kit speaks to any creator, not only DJs.

- The featured link (was the "Listen" line): a post's link to where the work is gets its own line in the social
  posts, now "🔗 YouTube: <link>" on Bluesky and Threads and "🔗 Also on YouTube + the full post: link in bio" on
  Instagram and TikTok, with Vimeo, Spotify, Apple Podcasts, Apple Music, Bandcamp and Twitch found too. New settings
  in `site.env`: `FEATURED_DOMAINS` (it replaces `LISTEN_DOMAINS`: if you set that, rename it), `FEATURED_LINE`,
  `FEATURED_BIO_LINE`, `FEATURED_LABEL` (the Settings reference has them). To keep the old wording, set
  `FEATURED_LINE=🎧 Listen: [url]`, `FEATURED_BIO_LINE=🎧 Full set on [name] + the full post: link in bio 🔗` and
  `FEATURED_LABEL=Listen link`. Your site: `kit/kit.sh <folder> up -d` for the bridge.
- The theme's footer icons cover more platforms: Vimeo, Apple Podcasts, Patreon, Ko-fi, Substack, Etsy, Behance and
  Discord, beside the music ones. Their class is now `kit-platform-link` (was `kit-music-link`: a theme of your own
  that copied the kit's parts needs the new `kit.js`, `kit.css` and `icons.hbs`). Clicks to them are counted by name
  instead of as "Other". Your site: build and upload the theme again (`kit/theme-zip.sh`).
- Grafana: Content's "Clicks to music" is "Clicks to watch or listen" (Vimeo, Twitch and Apple Podcasts counted
  too), and the live stream's input is "the streaming software". Your site: `kit/kit.sh <folder> up -d` renders them.
- YouTube's "vs industry" verdict compares with every kind of channel, not music channels: 2-6% likes and comments
  per view for videos, 2.5-4% for Shorts (CreatorDB and SociaVault, 2026). Your site: `kit/kit.sh <folder> up -d`.
- The guides: the Posting guide's samples are a potter, a podcaster, a writer and a painter; "streaming software"
  instead of "DJ software" everywhere.

## 1.0.1

- The theme's footer and the bridge's preview pages link the kit's source ("Source"), which the licence asks a site to
  offer its visitors. Your site: build and upload the theme again (`kit/theme-zip.sh`), then `kit/kit.sh <folder> up -d`
  for the bridge.

## 1.0.0

The first release: Ghost 6 behind Traefik, with the analytics, social, live and monitoring modules, on Docker
Compose or Kubernetes (your own cluster, Amazon EKS, Google GKE), and the kit's theme.
