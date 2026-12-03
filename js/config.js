/* Where the back-end is, how this browser proves it may use it, and the live feed.
   The back-end is a Supabase Edge Function (a fixed address). Open any page with ?backend=https://... to try another one.
   - Login: the family password gives a token that is kept in this browser (localStorage) and sent with every call.
   - Live updates: the back-end has no WebSocket any more; KinSocket asks for the news every few seconds and hands it to the pages
     in the same message format as before (snapshot / device / event / zones). */
(function(){
  const SUPABASE = "https://ceognulrkbjsdrzqnmsp.supabase.co/functions/v1/api";
  const q = new URLSearchParams(location.search).get("backend");
  const BACKEND = q ? q.replace(/\/$/, "") : SUPABASE;
  window.KIN_BACKEND = BACKEND;
  const TOKEN_KEY = "kintrackToken";
  window.KinAuth = {
    get: () => { try{ return localStorage.getItem(TOKEN_KEY) || ""; }catch(e){ return ""; } },
    set: t => { try{ localStorage.setItem(TOKEN_KEY, t); }catch(e){} },
    clear: () => { try{ localStorage.removeItem(TOKEN_KEY); }catch(e){} }
  };
  // every call to the back-end carries the login token
  const rawFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    try{
      const u = String(input && input.url ? input.url : input);
      const t = window.KinAuth.get();
      if(t && u.startsWith(BACKEND)){
        init = Object.assign({}, init);
        const h = new Headers(init.headers || (input && input.headers) || {});
        if(!h.has("Authorization")) h.set("Authorization", "Bearer " + t);
        init.headers = h;
      }
    }catch(e){}
    return rawFetch(input, init);
  };

  // ----- live feed: polls /api/live, speaks like the old WebSocket -----
  window.KinSocket = function(){
    const s = this;
    s.onopen = s.onmessage = s.onclose = s.onerror = null;
    let after = null, prev = {}, prevZones = "", stopped = false, opened = false, timer = null;
    const emit = m => { if(s.onmessage) s.onmessage({ data: JSON.stringify(m) }); };
    const sig = d => JSON.stringify([d.last_seen, d.online, d.lat, d.lon, d.battery, d.state, d.zone && d.zone.id, d.fix, d.uwb_cm, d.hops, d.rssi]);
    async function tick(){
      if(stopped) return;
      try{
        const r = await fetch(BACKEND + "/api/live" + (after === null ? "" : "?after=" + after));
        if(!r.ok) throw new Error("http " + r.status);
        const j = await r.json();
        if(!opened){ opened = true; if(s.onopen) s.onopen(); }
        if(j.snapshot){
          j.devices.forEach(d => prev[d.id] = sig(d)); prevZones = JSON.stringify(j.zones);
          emit({ type:"snapshot", devices:j.devices, zones:j.zones, events:j.events });
        }else{
          const z = JSON.stringify(j.zones);
          if(z !== prevZones){ prevZones = z; emit({ type:"zones", zones:j.zones }); }
          j.devices.forEach(d => { const k = sig(d); if(prev[d.id] !== k){ prev[d.id] = k; emit({ type:"device", device:d }); } });
          j.events.forEach(e => emit({ type:"event", event:e }));
        }
        after = j.last_event_id;
        schedule(document.hidden ? 15000 : 3000);
      }catch(e){
        if(opened){ opened = false; if(s.onclose) s.onclose(); }
        schedule(5000);
      }
    }
    function schedule(ms){ clearTimeout(timer); if(!stopped) timer = setTimeout(tick, ms); }
    s.send = () => {};
    s.close = () => { stopped = true; clearTimeout(timer); };
    document.addEventListener("visibilitychange", () => { if(!document.hidden && !stopped){ schedule(0); } });
    tick();
  };
})();
