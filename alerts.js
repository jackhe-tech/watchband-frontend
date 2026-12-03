/* KinTrack alerts shared by every page: red banner, sound, vibration and a system notification when a band raises a warning.
   Each page loads this file. The Live Map (index.html) sets window.KIN_NO_WS = true before loading it, because it already listens
   to the back-end itself and calls KinAlerts.raise(); every other page lets this file open its own WebSocket. */
(function(){
  /* ----- every call to the back-end that comes back "login required" sends the visitor to the sign-in page ----- */
  const rawFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const r = await rawFetch(...args);
    try{
      const u = String(args[0] && args[0].url ? args[0].url : args[0]);
      if(r.status === 401 && u.includes("/api/") && !u.includes("/api/login") && !u.includes("/api/admin")){
        const page = location.pathname.split("/").pop() || "index.html";
        location.replace("login.html?next=" + encodeURIComponent(page + location.hash));
      }
    }catch(e){}
    return r;
  };
  const KEY = "kintrackAlerts";
  const BACKEND = window.KIN_BACKEND;
  let on = false, ctx = null, last = { key:"", at:0 }, timer = null, bell = null, banner = null;
  try{ on = localStorage.getItem(KEY) === "1"; }catch(e){}
  const bandName = id => "Band " + String(id).split("-").pop();
  const fmtTime = d => d.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit", second:"2-digit" });

  /* ----- sound: browsers only allow it after a tap, so the first tap anywhere on a page unlocks it again ----- */
  function unlock(){
    try{ ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); }catch(e){}
  }
  ["pointerdown", "keydown"].forEach(t => document.addEventListener(t, () => { if(on) unlock(); }, { once:true, capture:true }));
  function beep(){
    if(!ctx) return;
    [0, 0.35, 0.7].forEach(t => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square"; o.frequency.value = 880; g.gain.value = 0.15;
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  }

  /* ----- banner (built here, so no page needs its own markup) ----- */
  function ensureBanner(){
    if(banner) return banner;
    banner = document.createElement("div");
    banner.setAttribute("role", "alert");
    banner.style.cssText = "display:none;position:fixed;top:0;left:0;right:0;z-index:2000;background:#DC2626;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);font-family:Inter,sans-serif;";
    banner.innerHTML =
      '<div style="display:flex;align-items:flex-start;gap:12px;padding:12px 16px;max-width:780px;margin:0 auto;">' +
      '<span class="material-symbols-outlined" style="margin-top:2px;">warning</span>' +
      '<div style="flex:1;min-width:0;"><div id="kinBannerText" style="font-size:14px;font-weight:600;word-break:break-word;"></div>' +
      '<div id="kinBannerTime" style="font-family:\'JetBrains Mono\',monospace;font-size:11px;opacity:.8;margin-top:2px;"></div></div>' +
      '<button id="kinBannerView" style="font-size:13px;font-weight:600;border:1px solid rgba(255,255,255,.6);border-radius:8px;padding:4px 12px;">Map</button>' +
      '<button id="kinBannerOk" style="font-size:13px;font-weight:600;border:1px solid rgba(255,255,255,.6);border-radius:8px;padding:4px 12px;">OK</button></div>';
    document.body.appendChild(banner);
    banner.querySelector("#kinBannerOk").onclick = dismiss;
    return banner;
  }
  function showBanner(text, id, onView, sticky){
    const b = ensureBanner();
    b.querySelector("#kinBannerText").textContent = text;
    b.querySelector("#kinBannerTime").textContent = fmtTime(new Date());
    const v = b.querySelector("#kinBannerView");
    v.style.display = id ? "" : "none";
    v.onclick = () => { dismiss(); if(onView) onView(); else location.href = "index.html#" + id; };
    b.style.display = "block";
    clearTimeout(timer);
    if(!sticky) timer = setTimeout(dismiss, 8000);
  }
  function dismiss(){ if(banner) banner.style.display = "none"; setUnseen(false); }

  /* ----- bell in the page header ----- */
  // The red dot on the bell and the number next to "Alerts" in the sidebar are the same on every page:
  // a dot while a band has a problem right now (polled from the back-end) or a warning came in that nobody has acknowledged yet.
  let active = 0;
  const unseen = () => { try{ return sessionStorage.getItem("kintrackUnseen") === "1"; }catch(e){ return false; } };
  function setUnseen(v){ try{ sessionStorage.setItem("kintrackUnseen", v ? "1" : "0"); }catch(e){} paintDot(); }
  function paintDot(){
    const d = document.getElementById("bellDot") || document.getElementById("kinBellDot");
    if(d) d.classList.toggle("hidden", !(active > 0 || unseen()));
    let b = document.getElementById("navBadge");
    if(!b){
      const link = document.querySelector('#sidebar a[href="alerts.html"]');
      if(link){ b = document.createElement("span"); b.id = "navBadge"; b.className = "hidden ml-auto text-[11px] font-bold text-white bg-red rounded-full px-2 py-0.5"; link.appendChild(b); }
    }
    if(b){ b.textContent = active; b.classList.toggle("hidden", !active); }
  }
  async function pollActive(){
    try{
      const devs = (await fetch(BACKEND + "/api/devices").then(r => r.json())).filter(d => d.role !== "parent");
      active = devs.reduce((n, d) => n + (!d.online ? 1 : 0) + (d.online && d.state === "alert" ? 1 : 0) + (d.online && d.fix && !d.zone ? 1 : 0) + (d.battery != null && d.battery < 20 ? 1 : 0), 0);
    }catch(e){ /* back-end not reachable: keep the last count */ }
    paintDot();
  }
  function paintBell(){ if(bell) bell.style.color = on ? "#16A34A" : ""; }
  function findBell(){
    bell = document.getElementById("bell");
    if(!bell){ const dot = document.getElementById("bellDot"); if(dot) bell = dot.parentElement; }
    if(!bell){
      const right = document.querySelector("header > div:last-child");
      if(!right) return;
      bell = document.createElement("span");
      bell.id = "bell";
      bell.className = "relative material-symbols-outlined cursor-pointer hover:text-green";
      bell.innerHTML = 'notifications<span id="kinBellDot" class="hidden absolute top-0 right-0 w-2 h-2 rounded-full bg-red"></span>';
      right.insertBefore(bell, right.firstChild);
    }
    bell.title = "Alerts: tap once to turn on sound, vibration and notifications; after that it opens the Alerts page";
    bell.onclick = () => { if(!on) enable(); else if(!/alerts\.html$/.test(location.pathname)) location.href = "alerts.html"; };   // on: the bell opens the Alerts page
    paintBell();
  }


  /* ----- push: a warning also reaches this phone when no KinTrack page is open (service worker + the back-end's Web Push) ----- */
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  const urlB64 = s => { const raw = atob((s + "=".repeat((4 - s.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, ch => ch.charCodeAt(0)); };
  // returns a short sentence for the banner; never throws
  async function pushOn(){
    try{
      if(isIOS && !standalone()) return " To get warnings when the page is closed, add this page to the Home Screen (Share, Add to Home Screen) and open KinTrack from there.";
      if(!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return " This browser cannot receive push notifications.";
      if(!window.isSecureContext) return " Push notifications need https (open the https:// address).";
      if(Notification.permission !== "granted") return Notification.permission === "denied" ? " Notifications are blocked in the browser settings." : "";
      const reg = await navigator.serviceWorker.register("sw.js");
      await navigator.serviceWorker.ready;
      const k = await (await fetch(BACKEND + "/api/push/key")).json();
      let sub = await reg.pushManager.getSubscription();
      if(!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:urlB64(k.key) });
      const r = await fetch(BACKEND + "/api/push/subscribe", { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify(sub) });
      if(!r.ok) return " The back-end refused this phone for push notifications.";
      return " Push is on: warnings arrive even when this page is closed.";
    }catch(e){
      // an old subscription made with another key (the back-end's key was renewed): drop it, the next tap makes a new one
      try{ const reg = await navigator.serviceWorker.getRegistration(); const s = reg && await reg.pushManager.getSubscription(); if(s) await s.unsubscribe(); }catch(e2){}
      return " Push could not be set up (" + (e && e.message ? e.message : e) + ").";
    }
  }

  function changed(){ paintBell(); document.dispatchEvent(new CustomEvent("kinalerts:change")); }
  async function enable(){
    unlock();
    let perm = "unsupported";
    if("Notification" in window){ try{ perm = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission; }catch(e){} }
    on = true;
    try{ localStorage.setItem(KEY, "1"); }catch(e){}
    beep(); if(navigator.vibrate) navigator.vibrate(200);
    const note = await pushOn();
    showBanner("Alerts are on: you will see, hear and feel a warning when a band raises one." + note, null, null, false);
    changed();
  }
  function disable(){ on = false; try{ localStorage.setItem(KEY, "0"); }catch(e){} changed(); }

  // a warning from a band; the same one twice within 10 seconds is shown once
  function raise(text, id, onView){
    const key = (id || "") + "|" + text;
    if(key === last.key && Date.now() - last.at < 10000) return;
    last = { key, at:Date.now() };
    showBanner(text, id, onView, true);
    setUnseen(true);
    if(!on) return;
    unlock(); beep();
    if(navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]);
    if("Notification" in window && Notification.permission === "granted" && document.hidden){
      try{ new Notification("KinTrack alert", { body:text, tag:key, requireInteraction:true }); }catch(e){}
    }
  }
  /* ----- listen to the back-end (pages that do not do it themselves) ----- */
  function connect(){
    let ws;
    try{ ws = new KinSocket(); }catch(e){ return; }
    ws.onmessage = ev => {
      let m; try{ m = JSON.parse(ev.data); }catch(e){ return; }
      if(m.type === "event" && m.event && m.event.level === "warn") raise(`${bandName(m.event.device_id)}: ${m.event.text}`, m.event.device_id);
    };
    ws.onclose = () => setTimeout(connect, 3000);
    ws.onerror = () => ws.close();
  }

  window.KinAlerts = { enable, disable, raise, dismiss, isOn: () => on };
  function addLogout(){
    const box = document.querySelector("#sidebar > div:last-child");
    if(!box || document.getElementById("kinLogout")) return;
    const a = document.createElement("a");
    a.id = "kinLogout"; a.className = "navlink";
    a.innerHTML = '<span class="material-symbols-outlined">logout</span>Log out';
    a.onclick = async () => { try{ await fetch(BACKEND + "/api/logout", { method:"POST" }); }catch(e){} KinAuth.clear(); location.replace("login.html"); };
    box.appendChild(a);
  }
  function start(){
    findBell(); addLogout();
    if(/alerts\.html$/.test(location.pathname)) setUnseen(false);   // the Alerts page is where they are read
    if(on && "Notification" in window && Notification.permission === "granted") pushOn();   // renews the subscription after the back-end lost it
        pollActive(); setInterval(pollActive, 4000);
    if(!window.KIN_NO_WS) connect();
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
