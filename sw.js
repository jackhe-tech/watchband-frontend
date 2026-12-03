/* KinTrack service worker: shows a notification when the back-end pushes a warning, also when no KinTrack page is open
   (Android Chrome, and iPhone when the page was added to the Home Screen). It caches nothing. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "KinTrack alert", {
    body: d.body || "A band raised a warning.",
    tag: d.tag || "kintrack",
    renotify: true,
    requireInteraction: true,
    icon: "assets/icon-192.png",
    badge: "assets/icon-192.png",
    vibrate: [300, 150, 300, 150, 600],
    data: { url: d.url || "alerts.html" }
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "alerts.html", self.location).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if ("focus" in c) { await c.focus(); if ("navigate" in c) { try { await c.navigate(url); } catch (err) {} } return; }
    }
    return self.clients.openWindow(url);
  })());
});
