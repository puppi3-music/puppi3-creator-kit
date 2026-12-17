# kit/theme/

The kit's theme: Ghost's Source (MIT) with the kit's hooks, so a kit site looks like its own. A site may use its own
theme instead (the Theme guide, `kit/docs/theme-guide.html`; `KIT.md` lists the kit's parts to add to it). Trying it:
`kit/theme-test/CLAUDE.md`. The rest of the kit: `kit/CLAUDE.md`.

This file and `KIT.md` are the kit's notes, not the theme's: `kit/theme-zip.sh` leaves both out of the zip.

- Source as released (the files `KIT.md` lists left out; its README is `SOURCE-README.md`), plus `assets/kit/`
  (`kit.js`: `window.site`, `/.site/click` beacons for links out, the Social preview button on `/p/<uuid>/`, the Social queue button (to the bridge's `/ghost/social-preview/`) only inside
  Ghost Admin's View site (framed by a `/ghost/` page, not a `/ghost/` page or srcdoc itself, so not Settings' design previews);
  both in one `.kit-staff-buttons` box in the corner (`staffButton`), stacked with Social queue under (a draft's preview inside
  Ghost Admin has both: placed on their own, they sat on top of each other, 2026-12-03; the user chose to keep both), icons on
  links to other platforms (Patreon, Substack, Vimeo, SoundCloud...: `.kit-platform-link`) in the footer's secondary
  navigation; `live-bar.js`: the LIVE NOW player (no mascot); live = any source but the mp3 it plays and TinyIce's own
  `/_…`, so the source mount can be renamed (a `data-mount` attribute would name it) (a theme may add
  `window.site.livePup`); `turnstile.js`: Cloudflare Turnstile on sign-ups and sign-ins, loaded with members on:
  wraps `fetch` so a same-origin POST to `/members/api/send-magic-link/` (Portal's pop-up and every
  `data-members-form`, all through the page's own fetch, checked in Portal 2.71) gets a fresh token in
  `CF-Turnstile-Response`; the site key from a GET on that path (Traefik's `turnstile` plugin; Ghost's 404 = off, sent
  as is); Cloudflare's script loaded only then (prefetched on Portal's integrity-token GET); widget `interaction-only`,
  under the submit button of the `data-members-form` just sent (`size: flexible`, the form's width; below the button's
  row when it sits beside the email field: a flex row or a grid of more than one column), else (Portal's pop-up, an
  iframe) fixed at the bottom of the screen, in an open modal `<dialog>` if any (the page behind is inert), hidden
  1.5 s after a pass; a second POST with the same body (less Ghost's `integrityToken`, new on every click) while the first waits joins it (one request, a clone of the
  answer each: themes that let the button be clicked again), another body drops the waiting check (sent at once,
  no token); a failed check sends it without one, and Traefik's
  refusal is what Portal shows. A site's own theme can put it in Code injection; `kit.css`), `partials/kit/` (the bar, the icon sprite), and the edits to `default.hbs`,
  `partials/components/footer.hbs` (the credit line "Theme: Puppi3's Creator Kit by DJ Puppi3", `.kit-credit`, which
  the licence's 7(b) term asks copies to keep) and `package.json` (the `live_stream_url` setting) that `KIT.md` lists.
- Upgrading Source: copy the new tag over and re-apply those edits (`KIT.md`). Use Source's classes (`gh-outer`,
  `gh-inner`, `--ghost-accent-color`) so the kit's parts follow its layout and the site's accent colour.
- `kit/theme-zip.sh`: builds `kit/dist/puppi3-creator-kit-theme.zip` (git-ignored; needs zip and unzip, which a
  minimal Linux lacks), fails if another site's names are in it (the sending site's `private-words.txt`, `kit/CLAUDE.md`, plus a site
  theme's hooks; keep comments generic too), then runs gscan. `kit/test.sh`, k8s's test and the release (`.github/workflows/release.yml`) build it with it.
- The short links are `kit/redirects.yaml`, uploaded on their own, not in the zip (`kit/CLAUDE.md`).
