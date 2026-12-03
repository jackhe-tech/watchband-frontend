/* "What happened today": turns the stored GPS track of a band and the safe zones into a short story, a coloured day bar and a timeline.
   KinDigest.mount(element, () => deviceId) draws it into the element (and refreshes it every minute). */
(function(){
  const BACKEND = window.KIN_BACKEND;
  const PALETTE = ["#059669", "#2563EB", "#7C3AED", "#DB2777", "#0891B2", "#65A30D", "#EA580C"];
  const OUT = "#D97706", GAP = "#CBD5E1";
  const GAP_S = 600;            // no position for 10 min: a hole, not a stay
  const MIN_RUN_S = 120;        // a visit shorter than this is GPS flicker at a zone border
  const SHOW_S = 300;           // the story mentions visits of 5 min or more

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
  const fmt = t => new Date(t * 1000).toLocaleTimeString([], { hour:"numeric", minute:"2-digit" });
  const dur = s => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
  function hav(la1, lo1, la2, lo2){
    const R = 6371000, r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  const zoneAt = (zones, la, lo) => zones.find(z => hav(la, lo, z.lat, z.lon) <= z.r) || null;

  // consecutive positions in the same zone (or outside every zone) make one run
  function runsOf(points, zones){
    let runs = [];
    for(const [ts, la, lo] of points){
      const z = zoneAt(zones, la, lo), key = z ? z.id : "-", last = runs[runs.length - 1];
      if(last && last.key !== "gap" && ts - last.end > GAP_S) runs.push({ key:"gap", start:last.end, end:ts });
      const prev = runs[runs.length - 1];
      if(prev && prev.key === key) { prev.end = ts; prev.b = [la, lo]; }
      else runs.push({ key, zone:z, start:ts, end:ts, a:[la, lo], b:[la, lo] });
    }
    // flicker: a very short run is absorbed by its neighbours
    let changed = true;
    while(changed){
      changed = false;
      for(let i = 0; i < runs.length; i++){
        const r = runs[i];
        if(r.key === "gap" || r.end - r.start >= MIN_RUN_S || runs.length === 1) continue;
        const prev = runs[i - 1], next = runs[i + 1];
        if(prev && next && prev.key === next.key && prev.key !== "gap"){ prev.end = next.end; prev.b = next.b; runs.splice(i, 2); }
        else if(prev && prev.key !== "gap"){ prev.end = r.end; prev.b = r.b; runs.splice(i, 1); }
        else if(next && next.key !== "gap"){ next.start = r.start; next.a = r.a; runs.splice(i, 1); }
        else continue;
        changed = true; break;
      }
    }
    return runs;
  }

  async function build(deviceId, dayOffset){
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const start = d0.getTime() / 1000 - dayOffset * 86400, now = Date.now() / 1000;
    const end = dayOffset ? start + 86400 : now;
    const get = u => fetch(BACKEND + u).then(r => r.json());
    const [tr, zones, seen, health] = await Promise.all([
      get(`/api/devices/${deviceId}/track?since=${start}&until=${end}&max_points=3000`),
      get("/api/zones"), get("/api/devices-seen"),
      dayOffset ? Promise.resolve(null) : get(`/api/devices/${deviceId}/health?hours=1&points=20`).catch(() => null)]);
    const points = tr.points || [];
    const last = (seen.find(d => d.id === deviceId) || {}).last_ts;
    const out = { deviceId, dayOffset, start, end, points: points.length, lastSeen: last, stats: tr.stats || {}, zones };
    if(points.length < 2) return out;
    const runs = runsOf(points, zones);
    zones.forEach(() => 0);
    const colors = {};
    zones.forEach((z, i) => colors[z.id] = PALETTE[i % PALETTE.length]);
    runs.forEach(r => r.color = r.key === "gap" ? GAP : r.key === "-" ? OUT : colors[r.key]);
    // what each run is called
    runs.forEach(r => {
      const s = r.end - r.start;
      r.dur = s;
      if(r.key === "gap") r.label = "no GPS position";
      else if(r.key === "-"){
        const moved = hav(r.a[0], r.a[1], r.b[0], r.b[1]);
        r.label = s >= 600 && moved < 150 ? "stopped outside the safe zones" : "out and about";
      } else r.label = r.zone.name;
    });
    const stay = {};
    runs.forEach(r => { if(r.key !== "gap" && r.key !== "-") stay[r.zone.name] = (stay[r.zone.name] || 0) + r.dur; });
    const lastRun = runs[runs.length - 1];
    const ongoing = !dayOffset && lastRun.key !== "gap" && now - lastRun.end < 180;
    const parts = runs.filter(r => r.key !== "gap" && r.dur >= SHOW_S).map(r => {
      const from = r === runs[0] && r.start - start < 600 ? "" : fmt(r.start);
      if(r === lastRun && ongoing) return `${r.label} since ${fmt(r.start)} (${dur(r.dur)} so far)`;
      return `${r.label} ${from ? from + "–" : "until "}${fmt(r.end)} (${dur(r.dur)})`;
    });
    Object.assign(out, { runs, parts, stay, ongoing, battery: health && health.summary ? health.summary.battery_now : null });
    return out;
  }

  function html(d, day, name){
    const title = day ? "Yesterday" : "Today";
    const chips = `<div class="flex gap-2">${[["Today", 0], ["Yesterday", 1]].map(([t, v]) => `<button data-day="${v}" class="rbtn ${v === day ? "on" : ""}" style="border:1px solid ${v === day ? "#059669" : "#E3E8EC"};border-radius:9999px;padding:4px 12px;font-size:12px;${v === day ? "background:rgba(5,150,105,.1);color:#059669;font-weight:600;" : "background:#fff;"}">${t}</button>`).join("")}</div>`;
    let body;
    if(!d.points || d.points < 2){
      body = `<div class="text-[14px] text-muted">No GPS positions ${day ? "yesterday" : "so far today"}${d.lastSeen ? `. Last seen ${new Date(d.lastSeen * 1000).toLocaleString([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" })}` : ""}.</div>`;
    } else {
      const total = d.runs[d.runs.length - 1].end - d.runs[0].start || 1;
      const bar = d.runs.map(r => `<div title="${esc(r.label)} ${fmt(r.start)}–${fmt(r.end)}" style="flex:${Math.max(r.end - r.start, total * 0.004)};background:${r.color};min-width:2px;"></div>`).join("");
      const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => `<span>${fmt(d.runs[0].start + total * f)}</span>`).join("");
      const km = d.stats.distance_m != null ? (d.stats.distance_m >= 1000 ? (d.stats.distance_m / 1000).toFixed(2) + " km" : Math.round(d.stats.distance_m) + " m") : "–";
      const stat = (label, v) => `<div class="bg-panel-2 rounded-lg px-3 py-2" style="background:#F1F5F7;"><div class="lab text-muted" style="font-size:10px;">${label}</div><div class="mono font-semibold mt-0.5">${v}</div></div>`;
      const stays = Object.entries(d.stay).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, s]) => `${esc(n)} ${dur(s)}`).join(" · ");
      const listing = d.runs.filter(r => r.key === "gap" ? r.dur >= 1800 : r.dur >= MIN_RUN_S).map(r => `
        <li class="flex items-center gap-3 py-1.5 text-[13px]"><span style="width:10px;height:10px;border-radius:9999px;background:${r.color};display:inline-block;"></span>
          <span class="mono text-muted" style="min-width:128px;">${fmt(r.start)}–${fmt(r.end)}</span><span class="flex-1">${esc(r.label)}</span><span class="mono text-muted">${dur(r.dur)}</span></li>`).join("");
      body = `
        <p class="text-[15px] leading-relaxed" style="color:#0F2A2E;">${d.parts.length ? d.parts.map(esc).join(' <span class="text-muted">→</span> ') : "No stay of 5 minutes or more yet."}</p>
        <div class="mt-4 rounded-lg overflow-hidden" style="display:flex;height:14px;background:#EEF2F5;">${bar}</div>
        <div class="flex justify-between mono text-muted mt-1" style="font-size:11px;">${ticks}</div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4 text-[12px]">
          ${stat("Distance", km)}${stat("Top speed", d.stats.max_kmh != null ? d.stats.max_kmh.toFixed(1) + " km/h" : "–")}
          ${stat("Longest stays", stays || "–")}${stat("Battery", d.battery != null ? Math.round(d.battery) + " %" : "–")}
        </div>
        <details class="mt-3"><summary class="text-[12px] text-muted cursor-pointer">Timeline</summary><ul class="mt-2">${listing || '<li class="text-[13px] text-muted">Nothing to show.</li>'}</ul></details>`;
    }
    return `<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <h3 class="text-[16px] font-semibold flex items-center gap-2"><span class="material-symbols-outlined text-green">auto_stories</span>${title}${name ? ` · ${esc(name)}` : ""}</h3>${chips}</div>${body}`;
  }

  function mount(el, getDeviceId, getName){
    let day = 0, busy = false;
    async function refresh(){
      const id = getDeviceId();
      if(!id || busy) return;
      busy = true;
      try{
        const data = await build(id, day);
        el.innerHTML = html(data, day, getName ? getName(id) : "");
        el.querySelectorAll("[data-day]").forEach(b => b.onclick = () => { day = Number(b.dataset.day); refresh(); });
      }catch(e){ el.innerHTML = `<div class="text-[13px] text-muted">The daily summary needs the back-end.</div>`; }
      busy = false;
    }
    refresh();
    setInterval(refresh, 60000);
  }
  window.KinDigest = { mount, build, html };
})();
