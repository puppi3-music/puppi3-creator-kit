#!/bin/sh
# The access log for security (compose.yaml's access-log service, busybox): Traefik writes every request as JSON to
# /raw/access.log (a small in-memory volume, never on disk); once a minute this takes what's there, keeps only
#   - errors: every 4xx and 5xx (scans, refused requests, sign-ins that failed, an app that broke), and
#   - sign-in attempts, whatever their answer (SIGNINS below: Ghost's magic links and staff sign-in, Postiz's and
#     Grafana's sign-ins),
# appends them to /logs/access-<day, UTC>.log (one JSON object a line) and deletes the days older than KEEP_DAYS.
# The rest (every page view) is dropped. Which fields and headers a line has is Traefik's --accesslog.* flags.
# Traefik has no path filter of its own and its status filter can't be combined with one, hence this.
#
# Traefik appends (O_APPEND), so emptying its file in place is safe: a line it writes in the instant between the copy
# and the emptying (microseconds) is lost, nothing else. If this stops, Traefik's writes fail once the volume is full
# (its size in compose.yaml), each one a "Failed to write to log" line in Traefik's own log, and every request is
# still served; started again, this empties it at once.
set -u
RAW=/raw/access.log
CHUNK=/tmp/chunk.log   # the sidecar's own tmpfs, as big as /raw: a full /raw still empties
OUT=/logs
EVERY=${EVERY:-60}
KEEP_DAYS=${KEEP_DAYS:-14}
# "METHOD path" (path lower-cased, query string already dropped by Traefik), extended regex
SIGNINS=${SIGNINS:-'^(POST|PUT) /members/api/send-magic-link/?$|^GET /members/?$|^(POST|PUT|DELETE) /ghost/api/admin/session(/verify)?/?$|^(POST|PUT) /ghost/api/admin/authentication/|^POST /api/auth/|^POST /login/?$'}

umask 077               # visitors' addresses: root only
chmod 700 "$OUT" 2>/dev/null || true

sift() { # <file>: its errors and sign-ins, appended to each line's day file
  awk -v signins="$SIGNINS" -v out="$OUT" '
    {
      keep = ($0 ~ /"DownstreamStatus":[45][0-9][0-9][,}]/)
      if (!keep && match($0, /"RequestMethod":"[A-Z]+"/)) {
        method = substr($0, RSTART + 17, RLENGTH - 18)
        if (match($0, /"RequestPath":"[^"]*"/)) keep = ((method " " tolower(substr($0, RSTART + 15, RLENGTH - 16))) ~ signins)
      }
      if (!keep) next
      day = strftime("%Y-%m-%d")   # a line with no time (cut short): today, UTC
      if (match($0, /"time":"[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]/)) day = substr($0, RSTART + 8, 10)
      f = out "/access-" day ".log"
      print >> f
      files[f] = 1
    }
    END { for (f in files) close(f) }
  ' "$1"
}

take() {
  [ -s "$RAW" ] || return 0
  cat "$RAW" > "$CHUNK"
  : > "$RAW"            # even if the copy failed: losing a minute beats a full volume that never empties
  sift "$CHUNK"
  rm -f "$CHUNK"
}

stop=0
trap 'stop=1' TERM INT
while [ "$stop" = 0 ]; do
  take
  sleep "$EVERY" &
  wait $! 2>/dev/null || true
  find "$OUT" -maxdepth 1 -name 'access-*.log' -mtime +"$KEEP_DAYS" -exec rm -f {} + 2>/dev/null || true
done
take   # what came in since the last minute, before the container stops
