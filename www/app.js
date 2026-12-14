"use strict";
const SEP = "--------";
const TAG = /\s*\((implicit|rune|enchant|crafted|fractured|desecrated)\)\s*$/i;
const NUM = /[-+]?\d+(?:\.\d+)?/g;
const RANGE = /\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g;
const API = "https://www.pathofexile.com/api/trade2";
const SITE = "https://www.pathofexile.com/trade2/search/poe2/";
const STATUS = "online";             // sonuç gelmezse "securable" dene
const UA = "poe2-fiyat-android/0.1 (contact: senin-mailin@example.com)"; // mailini yaz
const MIN_INTERVAL = 1500;
const DEFAULT_LEAGUE = "Conquerors of Wraeclast";

function norm(t) {
  return t.replace(/\+#|-#/g, "#").replace(/\s*\((local|global)\)\s*$/i, "").trim().toLowerCase();
}

function parseItem(raw) {
  const secs = raw.replace(/\r/g, "").split(SEP).map(s => s.trim()).filter(Boolean).map(s => s.split("\n"));
  const it = { cls: "", rarity: "", name: "", base: "", ilvl: 0, mods: [] };
  if (!secs.length) return it;
  const names = [];
  for (const l of secs[0]) {
    if (l.startsWith("Item Class:")) it.cls = l.slice(11).trim();
    else if (l.startsWith("Rarity:")) it.rarity = l.slice(7).trim();
    else names.push(l.trim());
  }
  if ((it.rarity === "Rare" || it.rarity === "Unique") && names.length >= 2) { it.name = names[0]; it.base = names[1]; }
  else if (names.length) it.base = names[names.length - 1];
  for (const sec of secs.slice(1)) {
    const first = sec[0];
    if (first.startsWith("Requirements") || first.startsWith("Sockets")) continue;
    if (first.startsWith("Item Level:")) { it.ilvl = parseInt(first.match(/\d+/)[0], 10); continue; }
    if (sec.every(l => l.includes(":"))) continue;
    for (let l of sec) {
      l = l.trim();
      if (!l || l.startsWith("{") || !/\d/.test(l)) continue;
      let kind = "explicit";
      const m = l.match(TAG);
      if (m) { kind = m[1].toLowerCase(); l = l.replace(TAG, ""); }
      const clean = l.replace(RANGE, "$1");
      it.mods.push({ text: l.trim(), template: clean.replace(NUM, "#").trim(),
                     values: (clean.match(NUM) || []).map(Number), kind });
    }
  }
  return it;
}

let lastReq = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function http(method, url, body) {
  const headers = { "Accept": "application/json", "User-Agent": UA };
  if (body) headers["Content-Type"] = "application/json";
  const cap = typeof window !== "undefined" && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
  for (let i = 0; i < 3; i++) {
    const wait = MIN_INTERVAL - (Date.now() - lastReq);
    if (wait > 0) await sleep(wait);
    let status, data, ra;
    if (cap) {
      const r = await cap.request({ url, method, headers, data: body, connectTimeout: 15000, readTimeout: 20000 });
      status = r.status; data = r.data; ra = (r.headers || {})["Retry-After"] || (r.headers || {})["retry-after"];
    } else {
      const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
      status = r.status; ra = r.headers.get("retry-after"); data = await r.json().catch(() => null);
    }
    lastReq = Date.now();
    if (status === 429) { await sleep((parseInt(ra || "10", 10) + 1) * 1000); continue; }
    if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) {} }
    if (status < 200 || status >= 300) throw new Error("HTTP " + status + (data && data.error ? " – " + data.error.message : ""));
    return data;
  }
  throw new Error("İstek sınırı aşıldı, biraz sonra tekrar dene.");
}

let statMap = null;
async function loadStats() {
  if (statMap) return;
  try { const c = localStorage.getItem("statmap_v1"); if (c) { statMap = JSON.parse(c); return; } } catch (e) {}
  const data = await http("GET", API + "/data/stats");
  const m = {};
  for (const g of data.result || []) for (const e of g.entries || []) {
    const k = (e.type || "").toLowerCase() + "|" + norm(e.text);
    if (!(k in m)) m[k] = e.id;
  }
  statMap = m;
  try { localStorage.setItem("statmap_v1", JSON.stringify(m)); } catch (e) {}
}

function statId(mod) {
  const kind = ["explicit", "crafted", "fractured"].includes(mod.kind) ? "explicit" : mod.kind;
  return statMap[kind + "|" + norm(mod.template)] || null;
}

function buildQuery(item, maxMods, slack = 0.8) {
  const filters = [];
  for (const m of item.mods) {
    if (m.kind !== "explicit" || filters.length >= maxMods) continue;
    const id = statId(m);
    if (!id) continue;
    const f = { id, disabled: false };
    if (m.values.length) f.value = { min: Math.floor(m.values[0] * slack) };
    filters.push(f);
  }
  const q = { status: { option: STATUS }, stats: [{ type: "and", filters }] };
  if (item.rarity === "Unique" && item.name) q.name = item.name;
  if (item.base) q.type = item.base;
  return { query: q, sort: { price: "asc" } };
}

async function runSearch(payload, league) {
  const s = await http("POST", API + "/search/poe2/" + encodeURIComponent(league), payload);
  const ids = (s.result || []).slice(0, 10);
  const prices = [];
  if (ids.length) {
    const f = await http("GET", API + "/fetch/" + ids.join(",") + "?query=" + encodeURIComponent(s.id));
    for (const r of f.result || []) {
      const p = r.listing && r.listing.price;
      if (p && p.amount != null) prices.push([Number(p.amount), p.currency || "?"]);
    }
  }
  return { total: s.total || 0, prices };
}

function summarize(prices) {
  if (!prices.length) return { count: 0 };
  const cnt = {};
  for (const [, c] of prices) cnt[c] = (cnt[c] || 0) + 1;
  const cur = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
  const v = prices.filter(p => p[1] === cur).map(p => p[0]).sort((a, b) => a - b);
  const mid = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { count: v.length, currency: cur, min: v[0], median: mid, max: v[v.length - 1] };
}

async function priceCheck(item, league, progress) {
  await loadStats();
  const matched = item.mods.filter(m => m.kind === "explicit" && statId(m)).length;
  let payload, res, n;
  for (n = Math.max(1, Math.min(4, matched)); n >= 1; n--) {
    progress && progress("Aranıyor… (" + n + " filtre)");
    payload = buildQuery(item, n);
    res = await runSearch(payload, league);
    if (res.total >= 5) break;
  }
  return Object.assign({ total: res.total, usedMods: Math.max(n, 1), payload }, summarize(res.prices));
}

async function nameCheck(name, league) {
  const payload = { query: { status: { option: STATUS }, term: name, stats: [{ type: "and", filters: [] }] }, sort: { price: "asc" } };
  const res = await runSearch(payload, league);
  return Object.assign({ total: res.total, payload }, summarize(res.prices));
}

function init() {
  const $ = id => document.getElementById(id);
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
  const league = () => $("lg").value.trim() || DEFAULT_LEAGUE;
  const status = m => { $("status").textContent = m || ""; };
  const busy = b => { for (const id of ["go", "nmgo", "paste"]) $(id).disabled = b; };

  function show(title, r, unmatched) {
    const out = $("out"); out.replaceChildren();
    const c = el("div", "card"); c.append(el("b", "", title));
    if (!r.count) c.append(el("div", "muted", "İlan bulunamadı (toplam: " + r.total + ")."));
    else {
      for (const [k, v] of [["En düşük", r.min], ["Medyan", r.median], ["En yüksek", r.max]]) {
        const row = el("div", "row"); row.append(el("span", "", k), el("b", "", v + " " + r.currency)); c.append(row);
      }
      c.append(el("div", "muted", "Toplam ilan: " + r.total + (r.usedMods ? " · filtre: " + r.usedMods : "")));
    }
    out.append(c);
    if (unmatched && unmatched.length) out.append(el("div", "card muted", "Eşleşmeyen modlar: " + unmatched.join(" | ")));
    const a = el("a", "btn", "Trade sitesinde aç");
    a.href = SITE + encodeURIComponent(league()) + "?q=" + encodeURIComponent(JSON.stringify(r.payload));
    a.target = "_blank"; a.rel = "noopener";
    out.append(a);
  }

  async function run(fn) {
    busy(true);
    try { await fn(); status(""); } catch (e) { status("Hata: " + e.message); } finally { busy(false); }
  }

  $("go").onclick = () => run(async () => {
    const text = $("t").value.trim();
    if (!/^(Item Class:|Rarity:)/.test(text)) throw new Error("Metin “Item Class:” ile başlamalı.");
    const item = parseItem(text);
    const r = await priceCheck(item, league(), status);
    const un = item.mods.filter(m => m.kind === "explicit" && !statId(m)).map(m => m.text);
    show(((item.name + " " + item.base).trim()) || "Eşya", r, un);
  });
  $("nmgo").onclick = () => run(async () => {
    const name = $("nm").value.trim();
    if (!name) return;
    status("Aranıyor…");
    show(name, await nameCheck(name, league()), null);
  });
  $("paste").onclick = async () => {
    try { $("t").value = await navigator.clipboard.readText(); } catch (e) { status("Pano okunamadı, metni elle yapıştır."); }
  };

  http("GET", API + "/data/leagues").then(d => {
    const ids = (d.result || []).map(l => l.id).filter(Boolean);
    const dl = $("leagues");
    for (const id of ids) { const o = document.createElement("option"); o.value = id; dl.append(o); }
    const cur = ids.find(i => !/^(hc|ssf|hardcore|standard|solo)/i.test(i));
    if (cur) $("lg").value = cur;
  }).catch(() => {});
}

if (typeof document !== "undefined") init();
if (typeof module !== "undefined") module.exports = { parseItem, buildQuery, summarize, norm, _setStats: m => { statMap = m; }, statId };
