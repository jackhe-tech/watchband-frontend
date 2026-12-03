/* Shared state for the KinTrack pages: the devices that the back-end reports (a device appears here only once it has connected). */

// The safe zones come from the back-end (families edit them on the Safe Zones page); empty until the first message arrives.
const ZONES = [];

// Empty at start: applyLive() adds a band or a parent unit the first time the back-end reports it. Nothing is made up.
const DEVICES = [];

/* ---------- helpers ---------- */
const $ = id => document.getElementById(id);
const fmtTime = d => d ? d.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit", second:"2-digit" }) : "–";
// Every device is real hardware: with no data from the back-end it is offline, it keeps its last real position, and without any real
// position it is not drawn at all (hasPos false).
const isOffline = d => !d.live || !d.online;
const lowBat = d => d.battery != null && d.battery < 20;
const batText = d => d.battery != null ? Math.round(d.battery) + "%" : "–";
const posText = d => d.hasPos ? `${d.pos[0].toFixed(5)}, ${d.pos[1].toFixed(5)}` : "–";
function haversine(a, b){
  const R=6371000, toR=x=>x*Math.PI/180;
  const dLat=toR(b[0]-a[0]), dLng=toR(b[1]-a[1]);
  const h=Math.sin(dLat/2)**2+Math.cos(toR(a[0]))*Math.cos(toR(b[0]))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}
function zoneOf(pos){ return ZONES.find(z => haversine(pos, z.center) <= z.r) || null; }
// The safe zones live in the back-end (families edit them on the Safe Zones page): copy them over the built-in list
function syncZones(list){
  if(!Array.isArray(list)) return;
  ZONES.splice(0, ZONES.length, ...list.map(z => ({ id:z.id, name:z.name, center:[z.lat, z.lon], r:z.r })));
  DEVICES.forEach(d => { d.zone = d.hasPos ? zoneOf(d.pos) : null; });
  if(typeof onZonesChanged === "function") onZonesChanged();
}
function nearestZone(pos){ return ZONES.map(z=>({ z, m:haversine(pos,z.center) })).sort((a,b)=>a.m-b.m)[0]; }
function routeLen(r){ let s=0; for(let i=1;i<r.length;i++) s+=haversine(r[i-1],r[i]); return s; }
function pointAt(route, f){ // f in [0,1] along the route
  let target=f*routeLen(route);
  for(let i=1;i<route.length;i++){
    const seg=haversine(route[i-1],route[i]);
    if(target<=seg){ const t=seg?target/seg:0; return [route[i-1][0]+(route[i][0]-route[i-1][0])*t, route[i-1][1]+(route[i][1]-route[i-1][1])*t]; }
    target-=seg;
  }
  return route[route.length-1];
}
function statusOf(d){
  if(isOffline(d)) return { label:"Offline", cls:"text-red bg-red/10" };
  if(d.live && d.state==="alert") return { label:"Alarm", cls:"text-red bg-red/10" };
  if(d.zone) return { label:`At ${d.zone.name}`, cls:"text-green bg-green/10" };
  if(d.speedKmh>1) return { label:"Moving", cls:"text-amber bg-amber/10" };
  return { label:"Stopped", cls:"text-muted bg-panel-2" };
}
const isTag = d => d.role !== "parent";   // the parent unit is not one of the tracked children
function alertsFor(d){
  const a=[];
  if(isOffline(d)) return ["Offline"];   // nothing else is known about a device that is not reporting
  if(d.live && d.state==="alert") a.push("Alarm active");
  if(!isTag(d)){ if(lowBat(d)) a.push("Low battery"); return a; }   // the parent may be anywhere
  if(!d.zone) a.push("Outside safe zone");
  if(lowBat(d)) a.push("Low battery");
  return a;
}
function batteryIcon(b){ return b>80?"battery_full":b>50?"battery_5_bar":b>20?"battery_3_bar":"battery_1_bar"; }

/* ---------- sidebar (mobile) ---------- */
function openSidebar(){ $("sidebar").classList.remove("-translate-x-full"); $("backdrop").classList.remove("hidden"); }
function closeSidebar(){ if(window.innerWidth<768){ $("sidebar").classList.add("-translate-x-full"); $("backdrop").classList.add("hidden"); } }

/* ---------- back-end link: live hardware ---------- */
// Same origin when served by the back-end, otherwise http://localhost:8000; override with ?backend=http://host:port
const BACKEND = window.KIN_BACKEND;
let backendWs = null;

function setBackendBadge(ok){
  const el = $("beStatus"); if(!el) return;
  el.textContent = ok ? "Back-end live" : "Back-end offline";
  el.className = "hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-full px-2.5 py-1 " + (ok ? "text-green bg-green/10" : "text-muted bg-panel-2");
}

// Copies one device report from the back-end onto the matching DEVICES entry
const LIVE_COLORS = ["#2563EB","#059669","#D97706","#7C3AED","#DB2777","#0891B2"];

// A board the back-end reports that has no entry yet (a parent unit, or a band with another number) gets one
function newLiveDevice(m){
  const parent = m.role === "parent", n = String(m.id).split("-").pop();
  const pos = [43.7970, -79.3488];
  return { id:m.id, name: parent ? `Parent unit ${n}` : `Band ${n}`, owner: parent ? "Parent" : `Child ${n}`,
    attached: parent ? "Parent unit (live hardware)" : "Wristband (live hardware)",
    color: parent ? "#0F172A" : LIVE_COLORS[(parseInt(n, 10) || 0) % LIVE_COLORS.length],
    battery: m.battery != null ? m.battery : null, hasPos:false, speed:0, route:[pos, pos], role:m.role, pos, prev:pos, trail:[], zone:null, speedKmh:0, lastSeen:null };
}

function applyLive(m){
  let d = DEVICES.find(x => x.id === m.id);
  if(!d){
    if(!m.id) return null;
    d = newLiveDevice(m);
    DEVICES.push(d);
    if(typeof onDeviceAdded === "function") onDeviceAdded(d);
  }
  const first = !d.live;
  d.live = true;
  d.role = m.role || d.role; d.via = m.via || "usb"; d.rssi = m.rssi; d.hops = m.hops;
  d.online = m.online;
  d.state = m.state || "idle";
  d.uwbCm = m.uwb_cm; d.uwbId = m.uwb_id; d.gpsFix = m.fix; d.sats = m.sats;
  if(m.battery != null) d.battery = m.battery;
  if(m.last_seen) d.lastSeen = new Date(m.last_seen * 1000);
  d.speedKmh = m.speed_kmh || 0;
  if(m.fix && m.lat != null){
    const pos = [m.lat, m.lon];
    if(first) d.trail = [];
    d.prev = d.pos; d.pos = pos; d.hasPos = true;
    d.trail.push(pos); if(d.trail.length > 300) d.trail.shift();
  }
  d.zone = d.hasPos ? zoneOf(d.pos) : null;
  return d;
}

// A real device with no position now (not reporting, or reporting without a GPS fix): show it where it was last seen (from the back-end's
// stored track), if it ever had a fix. Asked once per device and page load.
async function loadLastKnown(d, onUpdate){
  if(d.lastKnownAsked) return;
  d.lastKnownAsked = true;
  try{
    const r = await fetch(`${BACKEND}/api/devices/${d.id}/track?minutes=43200&max_points=200`);
    const t = await r.json();
    if(t.points && t.points.length && !d.hasPos){
      const p = t.points[t.points.length - 1];
      d.pos = [p[1], p[2]]; d.prev = d.pos; d.hasPos = true; d.lastSeen = new Date(p[0] * 1000);
      d.trail = t.points.slice(-60).map(q => [q[1], q[2]]);
      d.zone = zoneOf(d.pos);
      onUpdate();
    }
  }catch(e){}
}

async function loadTrail(d, onUpdate){
  try{
    const r = await fetch(`${BACKEND}/api/devices/${d.id}/track?minutes=120`);
    const t = await r.json();
    if(t.points.length){ d.trail = t.points.map(p => [p[1], p[2]]); d.trackStats = t.stats; onUpdate(); }
  }catch(e){}
}

// Devices that connected some time before but are not connected now (the back-end was restarted, the band is off): they stay on the map
// at the last position that was stored for them, marked offline. A device that never connected is not listed.
async function loadSeenDevices(onUpdate){
  try{
    const seen = await (await fetch(`${BACKEND}/api/devices-seen`)).json();
    for(const s of seen){
      if(DEVICES.find(x => x.id === s.id)) continue;
      const d = newLiveDevice({ id:s.id, role: String(s.id).startsWith("HUB-") ? "parent" : "child" });
      d.lastSeen = s.last_ts ? new Date(s.last_ts * 1000) : null;
      DEVICES.push(d);
      if(typeof onDeviceAdded === "function") onDeviceAdded(d);
      loadLastKnown(d, onUpdate);
    }
    onUpdate();
  }catch(e){}
}

// Live updates over WebSocket. Reconnects by itself.
function connectBackend(onEvent, onUpdate){
  const ws = new KinSocket();
  backendWs = ws;
  ws.onopen = () => setBackendBadge(true);
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if(m.type === "zones"){
      syncZones(m.zones);
    }else if(m.type === "snapshot"){
      syncZones(m.zones);
      m.devices.forEach(x => { const d = applyLive(x); if(d) loadTrail(d, onUpdate); });
      DEVICES.forEach(d => { if(!d.hasPos) loadLastKnown(d, onUpdate); });
      onUpdate();
      loadSeenDevices(onUpdate);
    }else if(m.type === "device"){
      const d = applyLive(m.device);
      if(d && !d.hasPos) loadLastKnown(d, onUpdate);   // a board seen for the first time, still without a fix
      onUpdate();
    }else if(m.type === "event"){
      const d = DEVICES.find(x => x.id === m.event.device_id);
      if(d) onEvent(d, m.event.text, m.event.level);
    }
  };
  ws.onclose = () => { setBackendBadge(false); DEVICES.forEach(d => { if(d.live) d.online = false; }); onUpdate(); setTimeout(() => connectBackend(onEvent, onUpdate), 2000); };
  ws.onerror = () => ws.close();
}

// Role and unit number live in the board's flash and are changed through the board on the USB port (the board restarts).
// Bands heard over LoRa cannot be changed from here: plug them into the computer once.
function roleControls(d){
  return "";   // families only view: commands to the bands are for the company (admin page), the back-end refuses them here
  if(!d.live || d.via !== "usb") return "";
  const to = d.role === "parent" ? "CHILD" : "PARENT";
  const cls = "border border-border rounded-lg px-3 py-1.5 text-[12px] hover:border-green hover:text-green transition";
  return `<div class="flex gap-2 justify-end"><button class="${cls}" onclick="setRole('${d.id}','${to}')">Make ${to.toLowerCase()}</button>` +
         `<button class="${cls}" onclick="setUnitId('${d.id}')">Set number</button></div>`;
}
async function setRole(id, role){
  if(!confirm(`Make this board a ${role.toLowerCase()}? It restarts and appears under a new name.`)) return;
  const r = await sendCommand(id, "ROLE " + role);
  if(!r.ok) alert("Could not change the role: " + r.info);
}
async function setUnitId(id){
  const n = parseInt(prompt(`New number for ${id} (1 to 254). The board restarts and appears under a new name.`, "1"), 10);
  if(!(n >= 1 && n <= 254)) return;
  const r = await sendCommand(id, "ID " + n);
  if(!r.ok) alert("Could not change the number: " + r.info);
}

// Sends FIND / STOP to the band through the back-end
async function sendCommand(id, cmd){
  try{
    const r = await fetch(`${BACKEND}/api/devices/${id}/command`, { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify({ cmd }) });
    const j = await r.json();
    return r.ok ? { ok:true } : { ok:false, info:j.detail || "failed" };
  }catch(e){ return { ok:false, info:"back-end not reachable" }; }
}
