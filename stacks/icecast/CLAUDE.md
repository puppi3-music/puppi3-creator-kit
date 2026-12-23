# stacks/icecast/

The `live` module's stream server: TinyIce (one container: stream input, mounts, the mp3 transcode, the player page,
admin). What visitors see of it, the LIVE NOW bar, is in the theme (`kit/theme/`, `kit/theme/CLAUDE.md`).

- The streaming software sends Ogg to `/stream-ogg` on host port 8222, always straight to TinyIce's port, never through
  Traefik: Traefik drops a SOURCE request's body, so TinyIce logs "has sent no audio", the mp3 transcoder can't start
  and `/stream-mp3` 404s. TinyIce transcodes it to `/stream-mp3`, which listeners get.
- Routes (labels in `compose.yaml`): `LIVE_HOST` (default `live.<SITE_HOST>`, Cloudflare-only) for listening and the
  player pages; its admin paths (`/admin`, `/login`, `/logout`, `/api`, `/metrics`) are 403 there (everyone arrives
  through Cloudflare, so "home only" can't be told apart) and served at `http://tinyice.<LAN_DOMAIN>` (lan-only);
  `/live-status.json` on the site's own address (priority 100) is TinyIce's `/status-json.xsl`, for the LIVE NOW bar
  (same origin, and it doesn't open the stream, so checks don't count as listeners).
- Its config, `data/icecast/tinyice-data/config.json` in a site's folder, is written by `kit/setup.sh` (the
  `/stream-ogg` -> `/stream-mp3` transcoder, bcrypt passwords; the plain ones in `secrets/icecast.env`). Keep
  `advanced_mounts./stream-mp3.burst_size` at 131072: TinyIce's ring is a fixed 512 KB and its default burst is all of
  it, which leaves a listener no slack, so a slow one gets jumped mid-frame (a "record scratch"). TinyIce reads it at
  start: restart it after a change.
- Wrong passwords: TinyIce bans an address after 5, for 15 minutes (timed 2026-12-22 on `kit/test.sh --keep`'s site,
  straight to the port: still 403 at 14 minutes, let in at 16; asking again meanwhile doesn't lengthen it; neither
  number is in TinyIce's README or wiki). `trusted_proxies` in its config says whose `X-Forwarded-For` it
  believes, so it must cover Traefik's address (Docker's networks; a cluster's pods), or Traefik is what gets banned and
  everyone coming through it with it (tried on 2.12.3: the 6th request is dropped, whoever sends it). It takes the
  leftmost address, which a visitor can write, so the public router has `real-ip` after `cloudflare-only`. setup.sh
  writes the private ranges; a config from before that needs it added by hand, then TinyIce restarted. The admin router's
  `tinyice-closed` lets in only 192.0.2.255 (nobody): loopback is where a Cloudflare Tunnel's visitors arrive from.
  `k8s/test/test.sh` tries the ban through Traefik.
- Port 8222 has no Traefik in front, so nothing replaces a made-up `X-Forwarded-For` there: from an address
  `trusted_proxies` covers (a private one: the home network, another container, or on Docker Desktop everyone, since all
  connections arrive from 192.168.65.1), a new one with each try gets round the ban (tried on 2.12.3: 12 wrong
  passwords, none banned). From a public address it's ignored. So the port stays closed to anyone but the streaming
  software: a firewall rule, `LIVE_BIND` or `LIVE_SOURCE_RANGES` (the Setup guide's Live).
- The image is pinned by digest (TinyIce 2.12.3). Hosts and paths come from the instance profile: `SITE_HOST` and
  `DATA_DIR` (required), `LIVE_HOST`, `LAN_DOMAIN` (`instances/CLAUDE.md`).
- On Kubernetes (`k8s/components/live/`) the same TinyIce takes the stream, and Icecast 2 relays serve listeners'
  `/stream-mp3`: TinyIce's own edge relays refuse private (in-cluster) addresses (`k8s/components/live/CLAUDE.md`).
