"use strict";
// Fotoğraftan eşya okuma: tesseract.js (telefonda, çevrimdışı) + ayıklama.

function preprocess(rgba) {            // gri tonlama, koyu zemini açığa çevirme, kontrast
  const n = rgba.length / 4, gray = new Uint8Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) { gray[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]; sum += gray[i]; }
  const invert = sum / n < 128;
  let lo = 255, hi = 0;
  for (let i = 0; i < n; i++) { const v = invert ? 255 - gray[i] : gray[i]; gray[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < n; i++) {
    const v = Math.round(((gray[i] - lo) * 255) / range);
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = v; rgba[4 * i + 3] = 255;
  }
}

const SKIP = /^(quality|armou?r|evasion|energy shield|requires?|level|str|dex|int|sockets?|item level|physical damage|elemental damage|critical|attacks? per|block|spirit|weapon|reload|stack|limited|corrupted|unidentified|rarity|item class)\b/i;

function ocrToItemText(ocr) {          // OCR çıktısını parser'ın anladığı biçime çevirir
  const lines = ocr.replace(/\r/g, "").split("\n").map(l => l.replace(/[|_~=]+$/g, "").trim()).filter(l => l.length >= 3);
  if (!lines.length) return "";
  const ilvlIdx = lines.findIndex(l => /item\s*level/i.test(l));
  const ilvl = ilvlIdx >= 0 ? (lines[ilvlIdx].match(/\d+/) || [""])[0] : "";
  const head = [];
  for (const l of lines) {
    if (/\d/.test(l) || l.includes(":") || SKIP.test(l)) break;
    head.push(l);
    if (head.length === 2) break;
  }
  const start = ilvlIdx >= 0 ? ilvlIdx + 1 : head.length;
  const mods = lines.slice(start).filter(l => /\d/.test(l) && !l.includes(":") && !SKIP.test(l));
  const out = ["Rarity: " + (head.length >= 2 ? "Rare" : "Normal")];
  out.push(...head, "--------");
  if (ilvl) out.push("Item Level: " + ilvl, "--------");
  out.push(...mods.map(m => m.replace(/^[^\w+\-(]+/, "")));
  return out.join("\n");
}

async function ocrImage(file) {        // tarayıcı/WebView içinde çalışır
  const bmp = await createImageBitmap(file);
  const scale = Math.max(1, Math.min(3, 1600 / bmp.width));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d");
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  preprocess(id.data); ctx.putImageData(id, 0, 0);
  const worker = await Tesseract.createWorker("eng", 1, {
    workerPath: "vendor/worker.min.js", corePath: "vendor/", langPath: "vendor/",
    gzip: false, workerBlobURL: false
  });
  try { return (await worker.recognize(c)).data.text; } finally { await worker.terminate(); }
}

function initOcr() {
  const $ = id => document.getElementById(id);
  if (typeof Tesseract === "undefined") { $("photo").hidden = true; return; }
  $("photo").onclick = () => $("file").click();
  $("file").onchange = async () => {
    const f = $("file").files[0];
    $("file").value = "";
    if (!f) return;
    $("photo").disabled = true;
    $("status").textContent = "Fotoğraf okunuyor… (ilk seferde biraz sürebilir)";
    try {
      const text = ocrToItemText(await ocrImage(f));
      if (!text) throw new Error("Yazı bulunamadı");
      $("t").value = text;
      $("status").textContent = "Okunan metni kontrol et, gerekirse düzelt, sonra “Fiyatla”ya bas.";
    } catch (e) {
      $("status").textContent = "Fotoğraf okunamadı: " + e.message;
    } finally { $("photo").disabled = false; }
  };
}

if (typeof document !== "undefined") initOcr();
if (typeof module !== "undefined") module.exports = { preprocess, ocrToItemText };
