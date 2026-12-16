/* =====================================================================
   api.js: ApiClient (public APIs) with a localStorage cache
   ---------------------------------------------------------------------
     Nager.Date  → Philippine public holidays     (cached 7 days)
     Open-Meteo  → hourly weather forecast        (cached 1 hour)
     QR Server   → check-in QR code images        (browser image cache)
   Every call returns data, or null when the API can't be reached:
   the rest of the system keeps working without it.
   ===================================================================== */
'use strict';

const ApiClient = {
    status: { holidays: 'idle', weather: 'idle', qr: 'idle' },
    inflight: {},

    async fetchJSON(url) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), CONFIG.apiTimeout);
        try {
            const res = await fetch(url, { signal: ctrl.signal });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return await res.json();
        } finally { clearTimeout(timer); }
    },
    cacheGet(key) { try { return JSON.parse(Safe.get(CONFIG.cachePrefix + key)); } catch { return null; } },
    cacheSet(key, data) { Safe.set(CONFIG.cachePrefix + key, JSON.stringify({ savedAt: Date.now(), data })); },

    /** Return fresh cache, else fetch; on failure fall back to stale cache, else null. */
    cached(key, ttl, url, statusKey, transform) {
        const c = this.cacheGet(key);
        if (c && Date.now() - c.savedAt < ttl) { this.setStatus(statusKey, 'cached'); return Promise.resolve(c.data); }
        if (this.inflight[key]) return this.inflight[key];
        const p = (async () => {
            try {
                if (navigator.onLine === false) throw new Error('offline');
                const data = transform(await this.fetchJSON(url));
                this.cacheSet(key, data);
                this.setStatus(statusKey, 'live');
                return data;
            } catch (e) {
                console.warn(`[ApiClient] ${statusKey} unavailable:`, e.message);
                this.setStatus(statusKey, c ? 'cached' : 'offline');
                return c ? c.data : null;
            } finally { delete this.inflight[key]; }
        })();
        this.inflight[key] = p;
        return p;
    },

    /** Nager.Date: holidays for one year → [{date, name, localName}] */
    getHolidays(year) {
        return this.cached(`holidays.${year}`, CONFIG.holidayTTL, `https://date.nager.at/api/v3/PublicHolidays/${year}/PH`, 'holidays',
            raw => Array.isArray(raw) ? raw.map(h => ({ date: String(h.date), name: String(h.name || ''), localName: String(h.localName || '') })).filter(h => isValidDateStr(h.date)) : []);
    },
    /** Holidays for several years merged into { 'YYYY-MM-DD': holiday } */
    async holidayMap(years) {
        const lists = await Promise.all([...new Set(years)].map(y => this.getHolidays(y)));
        const map = {};
        lists.forEach(list => (list || []).forEach(h => { map[h.date] = h; }));
        return map;
    },

    inForecastRange(date) { const t = todayStr(); return date >= t && date <= addDays(t, CONFIG.forecastDays - 1); },
    /** Open-Meteo: hourly forecast for one date → { hour: {temp, rain, code} }, or null */
    getWeather(date) {
        if (!this.inForecastRange(date)) return Promise.resolve(null);
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${CONFIG.lat}&longitude=${CONFIG.lon}&hourly=temperature_2m,precipitation_probability,weather_code&timezone=Asia/Manila&start_date=${date}&end_date=${date}`;
        return this.cached(`weather.${date}`, CONFIG.weatherTTL, url, 'weather', raw => {
            const h = raw && raw.hourly, out = {};
            if (!h || !Array.isArray(h.time)) return out;
            h.time.forEach((t, i) => {
                const hr = Number(String(t).slice(11, 13));
                out[hr] = { temp: num(h.temperature_2m?.[i]), rain: num(h.precipitation_probability?.[i]), code: num(h.weather_code?.[i]) };
            });
            return out;
        });
    },

    /** QR Server: image URL for a booking code. */
    qrUrl(code) { return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(code)}`; },

    setStatus(key, value) { this.status[key] = value; if (typeof renderApiStatus === 'function') renderApiStatus(); },

    /** Delete cached weather older than a day so storage doesn't grow forever. */
    prune() {
        try {
            Object.keys(localStorage).filter(k => k.startsWith(CONFIG.cachePrefix + 'weather.')).forEach(k => {
                const c = this.cacheGet(k.slice(CONFIG.cachePrefix.length));
                if (!c || Date.now() - c.savedAt > 24 * 3600e3) localStorage.removeItem(k);
            });
        } catch { /* storage blocked */ }
    },
};

/** WMO weather code → icon + label */
function weatherInfo(code) {
    if (code === null || code === undefined) return { icon: 'bi-question-circle', label: 'Unknown' };
    if (code === 0) return { icon: 'bi-sun', label: 'Clear' };
    if (code <= 2) return { icon: 'bi-cloud-sun', label: 'Partly cloudy' };
    if (code === 3) return { icon: 'bi-clouds', label: 'Overcast' };
    if (code <= 48) return { icon: 'bi-cloud-fog2', label: 'Fog' };
    if (code <= 57) return { icon: 'bi-cloud-drizzle', label: 'Drizzle' };
    if (code <= 67) return { icon: 'bi-cloud-rain', label: 'Rain' };
    if (code <= 77) return { icon: 'bi-cloud-snow', label: 'Snow' };
    if (code <= 82) return { icon: 'bi-cloud-rain-heavy', label: 'Rain showers' };
    return { icon: 'bi-cloud-lightning-rain', label: 'Thunderstorm' };
}
