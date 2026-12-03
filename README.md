# Watchband front-end

The family web app for the Watchband tracker: a live map of the children's bands, safe zones, alerts, history and device health. It is plain HTML and JavaScript, so there is no build step. It talks to the Supabase back-end (an Edge Function) over HTTPS and is hosted on GitHub Pages.

## Layout

```
index.html        live map and overview (home page)
devices.html      the bands and the parent unit
zones.html        safe zones
alerts.html       alert list and push-notification settings
history.html      past routes on a map
health.html       battery and signal charts
login.html        family password sign-in
admin.html        admin view: which devices are connected (admin password)
sw.js             service worker, receives push notifications
manifest.json     home-screen app settings
js/               scripts shared by the pages
assets/           icons
```

| File | Purpose |
| --- | --- |
| `js/config.js` | Back-end address, stores the login token, and the polling client that feeds the pages live data. Loaded first on every page. |
| `js/tracker.js` | Draws bands and the parent unit on the maps and device cards. |
| `js/alerts.js` | Alert banners and push-notification subscription. |
| `js/digest.js` | Daily summary card on the home page. |
| `sw.js` | Must stay at the repository root so it can control the whole site. |

## How it connects

- The back-end address is set in `js/config.js` (`SUPABASE`). To try another back-end, open any page with `?backend=https://...` once.
- Family sign-in: the password is checked by the back-end, which returns a token. The token is kept in the browser (`localStorage`, key `kintrackToken`) and sent as `Authorization: Bearer`.
- Admin page: HTTP Basic with the admin password. It is kept for the browser tab only. Five wrong tries lock it for ten minutes. A device counts as online while the back-end heard it within 12 s (the parent unit, which posts every 3 s) or 25 s (a band, heard over LoRa about every 5 s), the same limits the back-end uses to log "lost connection"; up to three times that it shows as slow, then offline.
- Live data: the pages poll `/api/live` every few seconds. The parent unit posts to the same back-end every 3 seconds.
- No secret is stored in this repository. The only address in it is the public back-end URL.

## Deploy on GitHub Pages

1. Repository **Settings → Pages**.
2. Source: **Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Open `https://<user>.github.io/watchband-frontend/`.
4. On each phone, sign in again and add the page to the Home Screen so push notifications work.

`.nojekyll` tells Pages to serve the files as they are.

## Run locally

```
python3 -m http.server 8000
```

Open `http://localhost:8000/`. Push notifications need HTTPS, so test those on the Pages site.

## Changing scripts

The pages load scripts with a version tag, for example `js/tracker.js?v=20261203a`. After editing a script, change its tag in every page that loads it, so phones do not keep the old copy.
