/* =====================================================================
   core.js: config, utilities, storage, event bus, audit log
   ---------------------------------------------------------------------
   Load order (see index.html): core → auth → api → accounting → inventory
   → booking → payments → notifications → wiring → seed → ui → views → app.
   All files are classic scripts, so top-level consts are shared globals
   and the site still works when index.html is opened straight from disk.
   ===================================================================== */
'use strict';

/* ============================ CONFIG ============================ */
const APP_NAME = 'Crimson Arena Sports Center';
const CONFIG = {
    currency: '₱',
    lat: 14.676, lon: 121.0437,            // Quezon City, for the weather forecast
    cancelCutoffHours: 24,                 // customers may cancel only if start is more than this away
    maxBookingHours: 4,
    maxRentalQty: 10,                      // most units of one rental item per booking
    bookingWindowDays: 60,                 // how far ahead customers can book
    forecastDays: 16,                      // Open-Meteo forecast limit
    rainWarnPercent: 50,                   // rain chance that triggers an outdoor warning
    storageKey: 'crimsonArena.db.v2',
    sessionKey: 'crimsonArena.session',
    cachePrefix: 'crimsonArena.cache.',
    holidayTTL: 7 * 24 * 3600e3,           // 7 days
    weatherTTL: 3600e3,                    // 1 hour
    apiTimeout: 8000,
    webhookSecret: 'whsec_demo_crimson_arena', // shared secret between gateway and receiver (simulation)
};
const DATA_VERSION = 2;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ============================ UTILITIES ============================ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Escape any value for safe use inside HTML text or attributes. */
function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const money = n => (n < 0 ? '−' : '') + CONFIG.currency + Math.abs(Number(n || 0)).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const toDateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => toDateStr(new Date());
function parseDate(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return toDateStr(d); }
const monthStart = s => s.slice(0, 8) + '01';
const isValidDateStr = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && toDateStr(parseDate(s)) === s;
const fmtDate = (s, o = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) => parseDate(s).toLocaleDateString('en-PH', o);
const fmtShort = s => fmtDate(s, { month: 'short', day: 'numeric', year: 'numeric' });
function fmtHour(h) { const pm = h >= 12 && h < 24; const hh = h % 12 === 0 ? 12 : h % 12; return `${hh}:00 ${pm ? 'PM' : 'AM'}`; }
const fmtRange = (s, e) => `${fmtHour(s)} – ${fmtHour(e)}`;
const fmtDateTime = iso => iso ? new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
const nowIso = () => new Date().toISOString();
const bookingStart = b => new Date(`${b.date}T${pad(b.start)}:00:00`);
const bookingEnd = b => b.end >= 24 ? parseDate(addDays(b.date, 1)) : new Date(`${b.date}T${pad(b.end)}:00:00`);
const num = v => (v === null || v === undefined || Number.isNaN(Number(v))) ? null : Number(v);
const sum = (arr, fn = x => x) => arr.reduce((t, x) => t + (Number(fn(x)) || 0), 0);

/** Random uppercase hex string (works without HTTPS). */
function randHex(len) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, len).toUpperCase();
}

/**
 * SHA-256 as a hex string. Uses Web Crypto when available. Browsers only expose it on
 * HTTPS / localhost / file://, so a small pure-JS version covers plain-HTTP LAN testing.
 */
async function sha256(text) {
    if (window.crypto && crypto.subtle) {
        try {
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
            return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
        } catch (e) { /* fall through */ }
    }
    return sha256Fallback(text);
}
function sha256Fallback(str) {
    const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const bytes = new TextEncoder().encode(str);
    const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total); m.set(bytes); m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor(len / 0x20000000)); dv.setUint32(total - 4, (len * 8) >>> 0);
    const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const w = new Uint32Array(64), rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < total; i += 64) {
        for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
        for (let t = 16; t < 64; t++) {
            const s0 = rotr(w[t-15], 7) ^ rotr(w[t-15], 18) ^ (w[t-15] >>> 3);
            const s1 = rotr(w[t-2], 17) ^ rotr(w[t-2], 19) ^ (w[t-2] >>> 10);
            w[t] = (w[t-16] + s0 + w[t-7] + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, h] = H;
        for (let t = 0; t < 64; t++) {
            const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) >>> 0;
            const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
            h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
        }
        H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
        H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

/** Input validators: each returns true when the value is acceptable. */
const V = {
    email: s => s.length <= 120 && /^[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}$/.test(s),
    name: s => s.length >= 2 && s.length <= 80 && /^[\p{L}\p{M} .'-]+$/u.test(s),
    phone: s => /^(09|\+639)\d{9}$/.test(s),
    password: s => s.length >= 8 && s.length <= 64 && /[A-Za-z]/.test(s) && /\d/.test(s),
    code: s => /^BK-[A-F0-9]{8}$/.test(s),
    int: (s, min, max) => /^\d+$/.test(String(s)) && Number(s) >= min && Number(s) <= max,
    amount: (s, min, max) => /^\d+(\.\d{1,2})?$/.test(String(s)) && Number(s) >= min && Number(s) <= max,
};

/* ============================ STORAGE ============================ */
/** localStorage wrapper that never throws (private mode / storage full fall back to memory). */
const Safe = {
    mem: {},
    get(k) { try { const v = localStorage.getItem(k); return v ?? this.mem[k] ?? null; } catch { return this.mem[k] ?? null; } },
    set(k, v) { this.mem[k] = v; try { localStorage.setItem(k, v); return true; } catch { return false; } },
    remove(k) { delete this.mem[k]; try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

/**
 * The whole "database" is one JSON object saved under CONFIG.storageKey:
 * users, facilities, bookings, payments, checkins, notifications, audit,
 * items + stockMoves (inventory), sales (POS), journal (accounting).
 */
const Store = {
    data: null,
    warned: false,
    read() { try { const d = JSON.parse(Safe.get(CONFIG.storageKey)); return d && d.version === DATA_VERSION ? d : null; } catch { return null; } },
    load() { this.data = this.read(); return this.data; },
    save() {
        if (!Safe.set(CONFIG.storageKey, JSON.stringify(this.data)) && !this.warned) {
            this.warned = true;
            toast('Browser storage is blocked or full. Changes will be lost when you close the page.', 'warning');
        }
    },
    nextId(table) { this.data.seq[table] = (this.data.seq[table] || 0) + 1; return this.data.seq[table]; },
};

/** Small lookup helpers. */
const Q = {
    user: id => Store.data.users.find(u => u.id === id) || null,
    facility: id => Store.data.facilities.find(f => f.id === id) || null,
    booking: code => Store.data.bookings.find(b => b.code === code) || null,
    bookingById: id => Store.data.bookings.find(b => b.id === id) || null,
    payments: bookingId => Store.data.payments.filter(p => p.bookingId === bookingId),
    paidPayment: bookingId => Store.data.payments.find(p => p.bookingId === bookingId && p.status === 'paid') || null,
    latestPayment: bookingId => Store.data.payments.filter(p => p.bookingId === bookingId).slice(-1)[0] || null,
    checkin: bookingId => Store.data.checkins.find(c => c.bookingId === bookingId) || null,
    activeFacilities: () => Store.data.facilities.filter(f => f.active),
    item: id => Store.data.items.find(i => i.id === id) || null,
};

/* ====================== MESSAGE BUS + LOGS ====================== */

/** EventBus: modules publish events here instead of calling each other directly. */
const EventBus = {
    handlers: {},
    on(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    emit(type, payload) { (this.handlers[type] || []).forEach(fn => { try { fn(payload); } catch (e) { console.error(type, e); } }); },
};

/** IntegrationLog: a live trace of messages between modules (shown on the payment and POS pages). */
const IntegrationLog = {
    entries: [], onAdd: null,
    reset() { this.entries = []; },
    add(module, message, ok = true) { const e = { module, message, ok, at: new Date() }; this.entries.push(e); if (this.onAdd) this.onAdd(e); },
};

/** AuditService: append-only log of important actions. */
const AuditService = {
    log(action, details = '', userId = Auth.currentId()) {
        Store.data.audit.push({ id: Store.nextId('audit'), userId: userId || null, action, details: String(details), at: nowIso() });
    },
};
