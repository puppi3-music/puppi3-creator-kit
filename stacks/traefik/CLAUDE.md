# stacks/traefik/

Traefik in front of everything (pinned `v3.7.23`, ports 80/443, a file provider watching `dynamic/`, the local plugins
in `plugins-local/`). In a kit site, `kit/kit.sh` copies the `dynamic/` files into the site's `data/traefik/dynamic/`
as `kit-*.yml` (`puppi3.yml` as `kit-site.yml`), beside the site's own `lan-only.yml` (`kit/setup.sh` writes it).

- Two guards: every home-network-only router (`traefik.<LAN_DOMAIN>`, `tinyice.<LAN_DOMAIN>`, `grafana.<LAN_DOMAIN>`)
  gets `lan-only@file` (the site's `lan-only.yml`); every public route gets `cloudflare-only@file`
  (`dynamic/cloudflare-only.yml`: Cloudflare's ranges plus `TRUSTED_EXTRA`).
- The https entrypoint trusts forwarded headers only from Cloudflare (`forwardedHeaders.trustedIPs`, the same list:
  keep it, cloudflare-only.yml and real-ip.yml in step). Cloudflare keeps a visitor's own X-Forwarded-For in front and
  Ghost takes the leftmost, so the site's routers also use `real-ip@file` (`dynamic/real-ip.yml`, local plugin
  `plugins-local/src/creatorkit/realip/`), and so do Postiz's and the kit's Grafana's public routers (their sign-in
  limits count by address; Kubernetes' `social.yml` and `monitoring.yml` the same): X-Forwarded-For and X-Real-Ip become `CF-Connecting-IP` when the client is
  in Cloudflare's ranges, else the client's own address. It's on the site's main router, so if it fails to load the
  site 404s.
- `dynamic/page-hit-country.yml`: the page-hit route only, after real-ip (local plugin
  `plugins-local/src/creatorkit/pagehitcountry/`). Ghost's tracker sends `payload.location` guessed from the browser's
  time zone, never the IP, null for UTC (privacy browsers, scrapers); only then it's set to Cloudflare's
  `CF-IPCountry` (not XX/T1); bodies over 64 KB, non-JSON or unreadable pass as they came; if it fails, page hits 404
  and the site is fine. Yaegi (Traefik's Go interpreter) loses `m[k], _ = f()` and mixes up embedded-interface
  methods, so avoid both. Traffic's Top locations shows a blank country as "Unknown".
- Each plugin has its tests beside it (`<name>_test.go`: `go test` in its folder; `kit/check.sh` runs them with
  gofmt and go vet, and the commit hook when a plugin changed). Yaegi never loads a `_test.go`, and k8s's ConfigMap
  lists each plugin's files by name, so they never reach Traefik. realip's: who's believed (only Cloudflare's
  ranges), spoofed headers, IPv6, another proxy's header; pagehitcountry's: when it fills the country, everything it
  leaves alone, a body over 64 KB whole.
- Turnstile (opt-in): with both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in the stack's `.env` (a kit site's
  `secrets/traefik.env`; Kubernetes' Secret `traefik`), `puppi3.yml` adds `<ID_PREFIX>-signup` (priority 120:
  `PathRegexp` `(?i)^/members/api/send-magic-link/?$`, any case and an optional slash as Ghost's Express takes them;
  cloudflare-only, real-ip, `SITE_MIDDLEWARES`, then `<ID_PREFIX>-turnstile`, local plugin
  `plugins-local/src/creatorkit/turnstile/`). A POST needs a token in `CF-Turnstile-Response`, checked with
  Cloudflare's siteverify (secret + X-Real-Ip from real-ip); else 400 in Ghost's `{"errors":[{message}]}` shape,
  which Portal shows (it shows messages only for 400/422/429; a non-JSON 406/449 reads as a Fastly edge block). Can't
  reach Cloudflare = refused too, logged at error level; `invalid-input-secret` counts as that, not as a bot. A GET
  or HEAD answers `{"turnstile":{"siteKey","header"}}` (no-store) and never reaches Ghost: the page script
  (`kit/theme/assets/kit/turnstile.js`) asks there, so the theme needs no setting and each Traefik hands out its own
  key (staging's test key with production's database). The secret is read with `os.Getenv` (Traefik passes its
  environment to Yaegi; option `secretEnv`), so it's never in the dynamic file or the dashboard. If the plugin fails
  to load, only sign-ups and sign-ins 404. Its tests: a person through (body untouched, token not passed on), no or
  oversized token (Cloudflare not asked), Cloudflare's no, Cloudflare unreachable or misconfigured, the address sent,
  the GET answer, other names, settings refused.
- `plugins-local/src/creatorkit/stagingbar/`: puts its `html` option before `</head>` of text/html responses and drops
  Accept-Encoding so pages arrive unpacked: a staging copy's marks (a middleware in a dynamic file of that site's own;
  no route here uses it). If it fails to load, only routers using it 404.
- The plugins' module path is `creatorkit/<name>`: the folder under `plugins-local/src/`, each `go.mod` and
  `.traefik.yml`, and the `--experimental.localPlugins.*.moduleName` flags in `compose.yaml`, k8s's
  `base/traefik.yaml` (with its ConfigMap's `items`, in `base/kustomization.yaml`'s `traefik-plugins`) must agree. Plugins load at Traefik's start:
  a plugin change needs a Traefik restart; a new one goes in (compose flag + plugin + its dynamic file, restart)
  before any route uses it (dynamic files apply at once).
- A Cloudflare Tunnel (`BEHIND_CLOUDFLARE=tunnel`): the `cloudflared` service (`cloudflare/cloudflared`, pinned;
  profile `tunnel`, which `kit/kit.sh` turns on with that value and refuses without `TUNNEL_TOKEN` in
  `secrets/traefik.env`; elsewhere `COMPOSE_PROFILES=tunnel` in the stack's `.env`) connects out to Cloudflare, so no
  port has to be open. Its only setting is the token (`TUNNEL_TOKEN=${TUNNEL_TOKEN:-}`: a `:?` would stop the stack
  rendering with the profile off); the names and where they go are the tunnel's public hostnames in Cloudflare's
  dashboard (service `https://localhost:443`, No TLS Verify: Traefik's certificate needn't match `localhost`). It runs
  with `network_mode: service:traefik`, so its requests reach Traefik from 127.0.0.1/::1, which nothing else connects
  from: cloudflare-only and real-ip trust loopback only in that mode, loopback beside Cloudflare's ranges in `true`
  (so a site moves to a tunnel with no gap: start it, move the names, then `tunnel`), and the https entrypoint's
  `forwardedHeaders.trustedIPs` has loopback first. cloudflared passes Cloudflare's headers (`CF-Connecting-IP`,
  `CF-IPCountry`) on, so real-ip and page-hit-country work as before. It's recreated with Traefik (it shares its
  network); read-only, no capabilities, user 65532. The host ports stay published (another service, e.g. one that
  must stay direct, may use them); closing them on the router is the site owner's. `kit/test.sh` stands in for it
  with requests from inside Traefik's container (the real one needs Cloudflare). On Kubernetes it's a container in
  Traefik's pod (`k8s/components/tunnel`), service `https://localhost:8443` there; keep its image and the trusted
  lists in step with `k8s/base/traefik.yaml`.
- Both entrypoints have `respondingTimeouts.readTimeout=900` (Traefik v3 cuts a request still arriving at 60 s): big
  uploads to Ghost Admin.
- `dynamic/puppi3.yml` (the site's routes: Ghost prio 50, `/.ghost/analytics` (+ page-hit-country) and
  `/.ghost/stats` 110, ActivityPub 300; `/.site/click` (POST) and `/.puppy/pets` 110 -> the bridge; the Turnstile sign-up route 120 when on). In the file
  provider, not labels, so they change without restarting Ghost. Other routes live as labels in their stacks: the
  bridge's (`stacks/postiz/CLAUDE.md`), TinyIce's (`stacks/icecast/CLAUDE.md`). A new site router also needs adding
  to Health's router list in Grafana (`stacks/monitoring/grafana/CLAUDE.md`).
- `dynamic/{puppi3,cloudflare-only,real-ip}.yml` are Go templates (Traefik's file provider renders them, with Sprig)
  on Traefik's environment, which `compose.yaml` fills from the instance profile (`SITE_HOST`, `ID_PREFIX`, `MODULES`,
  `BEHIND_CLOUDFLARE`, `TRUSTED_EXTRA`, `TLS_RESOLVER`; `SITE_HOST` required, the rest empty = the templates' neutral
  defaults: no `TRUSTED_EXTRA`, `BEHIND_CLOUDFLARE` true, `cf`). Router names are `<ID_PREFIX>-…` (Health's regexes,
  the 5xx alert); the analytics routes need `analytics` in `MODULES`, clicks `social`, pets `pets`.
  `BEHIND_CLOUDFLARE=false`: cloudflare-only allows everyone and real-ip trusts nobody as Cloudflare (192.0.2.255/32:
  the plugin refuses an empty list); `tunnel`: both trust loopback only (below); `true` trusts loopback beside
  Cloudflare's ranges. `TRUSTED_EXTRA` (`none` = no others) = e.g. the home network. For a second site
  on the same templates (e.g. a staging copy): `ENTRYPOINT`, `TLS_RESOLVER=none` (no tls block; `self` = a tls block
  with no resolver, https on Traefik's own certificate, for `kit/test.sh`; label routers then log "nonexistent
  certificate resolver" and still work), `*_UPSTREAM` (Ghost, analytics, Tinybird, bridge addresses),
  `SITE_MIDDLEWARES`/`ADMIN_MIDDLEWARES` (extra middlewares on Ghost's router / an added `/ghost/` router;
  `SOCIAL_MIDDLEWARES`, on Postiz's and the social previews', is the postiz stack's labels', with `@file`),
  `UPSTREAM_PROXY` (real-ip believes that proxy's `X-Real-Ip`: the realip plugin's `header` option, default
  `CF-Connecting-IP`). `cf` = Cloudflare's DNS challenge (`CLOUDFLARE_DNS_API_TOKEN`), `le` = Let's Encrypt's TLS
  challenge (can't pass Cloudflare's proxy).
- `compose.yaml`'s mounts use `DATA_DIR` (`instances/CLAUDE.md`); the dashboard is at `traefik.<LAN_DOMAIN>` only
  (no host port of its own, which would skip lan-only). Its environment passes `HTTPS_REDIRECT` with no default (a
  kit site's profile gives `true`; a stack run on its own takes the global .env's) and `SITE_MIDDLEWARES`.
- Traefik never mounts the Docker socket: its Docker provider reads `tcp://docker-proxy:2375`, the stack's
  `docker-proxy` (tecnativa/docker-socket-proxy, `CONTAINERS=1`: container lists, inspects, events and the version,
  every other call and every write refused), on the stack's own `docker-api` network (internal: nothing else reaches
  it). If it's down, label routes stop updating; file routes are untouched.
- The access log, for security (Compose only; k8s's Traefik has none yet): Traefik writes every request as JSON to
  `/raw/access.log` in `access-log-raw` (a named tmpfs volume, 64 MB, never on disk); the `access-log` service
  (busybox 1.37.0, `access-log.sh`: no network, read-only, no capabilities, its own 64 MB `/tmp`) takes it once a
  minute (copy, then empty it in place: Traefik appends, so only a line written in those microseconds is lost) and
  keeps only 4xx/5xx and sign-in attempts (`SIGNINS`, "METHOD path" regex: Ghost's send-magic-link, a magic link
  used (`GET /members/`), staff session/2FA/authentication, Postiz's `/api/auth/`, Grafana's `POST /login`), one file
  a UTC day, `DATA_DIR/traefik/logs/access-YYYY-MM-DD.log` (dir 700, files 600: root only), `KEEP_DAYS=14`; a stop
  takes what's left first. Traefik has no path filter and its status filter is OR'd with the others, hence the
  sidecar. Fields: `ClientHost` dropped (it's X-Forwarded-For's leftmost when the peer is trusted: anyone writes
  one), `ClientAddr` = the connecting address (loopback for a tunnel's); the whole query string dropped (magic-link tokens); headers dropped
  but User-Agent, X-Real-Ip (as real-ip left it: the access log reads the same header map the plugin changes, so on
  a real-ip route it's the visitor; elsewhere the connecting address), CF-Connecting-IP (believe it only when
  ClientAddr is Cloudflare's or loopback), CF-IPCountry, CF-Ray; Cookie, Set-Cookie, Authorization, Proxy-Authorization named
  `drop` too. If the sidecar stops, the volume fills, Traefik prints "Failed to write to log" per request and serves
  every one; started again it empties at once (the copy is in its own `/tmp`, so a full `/raw` never stalls it).
  The flags are read at Traefik's start: a change recreates the stack. A kit site mounts the repo's script
  (`kit/profiles/traefik.yaml`). Tried on Traefik v3.7.13: the flags, X-Real-Ip after real-ip, the query dropped, a
  full volume, the 14 days.
