/* =====================================================================
   picker.js: the reservation slot picker
   ---------------------------------------------------------------------
   Used by three pages:
     'view'   Availability (public): look at slots, tap one to book it
     'book'   Book a slot (customer): pick time + rental gear → pay online
     'walkin' Walk-in (front desk):   pick time + gear for a customer → pay at desk
   ===================================================================== */
'use strict';

const Picker = {
    s: null,

    setup(mode, r) {
        const facs = Q.activeFacilities(), today = todayStr();
        let fid = Number(r.query.get('f'));
        if (!facs.some(f => f.id === fid)) fid = facs[0].id;
        let date = r.query.get('d') || today;
        if (!isValidDateStr(date) || date < today) date = today;
        const max = addDays(today, CONFIG.bookingWindowDays);
        if (date > max) date = max;
        const guest = Store.data.users.find(u => u.noLogin);
        this.s = { mode, fid, date, sel: null, weather: null, wxState: 'loading', holidays: {}, addons: {}, customerId: guest ? guest.id : null, payMethod: 'cash' };
        const start = Number(r.query.get('s'));
        if (mode !== 'view' && Number.isInteger(start) && BookingService.slots(fid, date).some(x => x.hour === start && x.status === 'free')) this.s.sel = { start, end: start + 1 };
    },

    html() {
        const { fid, date, mode } = this.s, today = todayStr();
        return `<div class="row g-4">
            <div class="col-12 col-lg-8"><div class="card p-3 p-md-4">
                <div class="row g-3">
                    <div class="col-12 col-md-7"><label class="form-label label-caps" for="pkFacility">Facility</label>
                        <select class="form-select" id="pkFacility" data-change="pkFacility">${Q.activeFacilities().map(f => `<option value="${f.id}" ${f.id === fid ? 'selected' : ''}>${esc(f.name)}${f.outdoor ? ' (outdoor)' : ''}</option>`).join('')}</select></div>
                    <div class="col-12 col-md-5"><label class="form-label label-caps" for="pkDate">Date</label>
                        <input class="form-control" type="date" id="pkDate" data-change="pkDate" value="${date}" min="${today}" max="${addDays(today, CONFIG.bookingWindowDays)}"></div>
                </div>
                <div id="pkStrip" class="mt-3"></div>
                <div id="pkHoliday"></div>
                <div class="legend mt-3 mb-2"><span><i style="background:#F2FBF5;border-color:#A8DDB9"></i>Available</span><span><i style="background:#F4F4F4"></i>Booked</span><span><i style="border-style:dashed"></i>Past</span>${mode !== 'view' ? '<span><i style="background:var(--crimson);border-color:var(--crimson)"></i>Selected</span>' : ''}<span><i class="bi bi-droplet" style="border:0;width:auto;height:auto"></i> chance of rain</span></div>
                <div id="pkGrid" class="slot-grid" aria-live="polite"></div>
                <div id="pkWxNote" class="small text-muted mt-3"></div>
            </div></div>
            <div class="col-12 col-lg-4"><div id="pkSide" class="sticky-lg-top sticky-offset"></div></div>
        </div>
        ${mode !== 'view' ? '<div class="mobile-bar d-lg-none" id="pkBar" hidden></div>' : ''}`;
    },

    after() { this.paint(); this.load(); },
    facility() { return Q.facility(this.s.fid); },
    stale(token) { return token !== Router.token; },

    /** Fetch holidays (for the strip) and weather (for the grid), then repaint. */
    load() {
        const token = Router.token, { date, fid } = this.s;
        const years = this.stripDays().map(d => parseDate(d).getFullYear());
        ApiClient.holidayMap(years).then(map => { if (this.stale(token)) return; this.s.holidays = map || {}; this.paintStrip(); this.paintHoliday(); this.paintSide(); });
        this.s.weather = null;
        this.s.wxState = ApiClient.inForecastRange(date) ? 'loading' : 'out';
        this.paintWxNote();
        ApiClient.getWeather(date).then(w => {
            if (this.stale(token) || this.s.date !== date || this.s.fid !== fid) return;
            this.s.weather = w;
            this.s.wxState = w ? 'ok' : (ApiClient.inForecastRange(date) ? 'error' : 'out');
            this.paintGrid(); this.paintSide(); this.paintWxNote();
        });
    },
    syncUrl() {
        const { mode, fid, date } = this.s;
        history.replaceState(null, '', `#${{ view: 'availability', book: 'book', walkin: 'walkin' }[mode]}?f=${fid}&d=${date}`);
    },
    setDate(d) {
        const today = todayStr(), max = addDays(today, CONFIG.bookingWindowDays);
        if (!isValidDateStr(d)) { toast('Choose a valid date.', 'warning'); $('#pkDate').value = this.s.date; return; }
        if (d < today) d = today;
        if (d > max) { d = max; toast(`Bookings open up to ${CONFIG.bookingWindowDays} days ahead.`, 'info'); }
        this.s.date = d; this.s.sel = null;
        $('#pkDate').value = d;
        this.syncUrl(); this.paint(); this.load();
    },
    setFacility(id) {
        if (!Q.facility(id)) return;
        this.s.fid = id; this.s.sel = null; this.s.addons = {};
        this.syncUrl(); this.paint(); this.load();
    },
    /** The 7 days shown in the strip: starts up to 3 days before the selected date. */
    stripDays() {
        const today = todayStr(), max = addDays(today, CONFIG.bookingWindowDays);
        let start = addDays(this.s.date, -3);
        if (start < today) start = today;
        if (addDays(start, 6) > max) start = addDays(max, -6);
        return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    },

    paint() { this.paintStrip(); this.paintHoliday(); this.paintGrid(); this.paintSide(); this.paintWxNote(); },
    paintStrip() {
        const { date, holidays } = this.s, today = todayStr(), max = addDays(today, CONFIG.bookingWindowDays);
        $('#pkStrip').innerHTML = `<div class="strip-head">
            <button type="button" class="btn btn-light" data-action="pkWeek" data-dir="-1" ${date <= today ? 'disabled' : ''} aria-label="Previous week"><i class="bi bi-chevron-left"></i></button>
            <span class="fw-semibold">${esc(fmtDate(date, { month: 'long', year: 'numeric' }))}</span>
            <button type="button" class="btn btn-light" data-action="pkWeek" data-dir="1" ${date >= max ? 'disabled' : ''} aria-label="Next week"><i class="bi bi-chevron-right"></i></button></div>
            <div class="date-strip">${this.stripDays().map(d => { const h = holidays[d];
                return `<button type="button" class="day ${d === date ? 'active' : ''}" data-action="pkDay" data-date="${d}" aria-pressed="${d === date}" aria-label="${esc(fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }))}${h ? ', holiday: ' + esc(h.name) : ''}" ${h ? `title="${esc(h.name)}"` : ''}>
                    <span class="dow">${esc(fmtDate(d, { weekday: 'short' }))}</span><span class="num">${parseDate(d).getDate()}</span>${h ? '<span class="hdot" aria-hidden="true"></span>' : ''}</button>`; }).join('')}</div>`;
    },
    paintHoliday() { $('#pkHoliday').innerHTML = holidayNotice(this.s.holidays[this.s.date]); },
    paintGrid() {
        const { fid, date, sel, weather, mode } = this.s;
        const slots = BookingService.slots(fid, date);
        if (!slots.length) { $('#pkGrid').innerHTML = '<p class="text-muted">Closed on this day.</p>'; return; }
        $('#pkGrid').innerHTML = slots.map(({ hour, status }) => {
            const selected = sel && hour >= sel.start && hour < sel.end;
            const w = weather && weather[hour];
            const label = selected ? 'Selected' : { free: 'Available', booked: 'Booked', past: 'Past' }[status];
            const wet = w && w.rain !== null && w.rain >= CONFIG.rainWarnPercent;
            return `<button type="button" class="slot slot-${status} ${selected ? 'is-selected' : ''}" data-action="pkSlot" data-hour="${hour}" ${status !== 'free' ? 'disabled' : ''}
                ${mode !== 'view' ? `aria-pressed="${!!selected}"` : ''} aria-label="${fmtRange(hour, hour + 1)}, ${label}${w ? `, ${Math.round(w.temp)} degrees, ${w.rain}% chance of rain` : ''}">
                <span class="t">${fmtHour(hour)}</span><span class="s">${label}</span>
                ${w ? `<span class="wx"><i class="bi ${weatherInfo(w.code).icon}" aria-hidden="true"></i> ${w.temp === null ? '–' : Math.round(w.temp) + '°'} · <span class="${wet ? 'wet' : ''}"><i class="bi bi-droplet${wet ? '-fill' : ''}" aria-hidden="true"></i>${w.rain ?? '–'}%</span></span>` : ''}
            </button>`;
        }).join('');
    },
    paintWxNote() {
        const el = $('#pkWxNote');
        if (!el) return;
        el.innerHTML = {
            loading: '<span class="spinner-border spinner-border-sm"></span> Loading hourly forecast…',
            ok: `<i class="bi bi-cloud-sun"></i> Hourly forecast for Quezon City by Open-Meteo${ApiClient.status.weather === 'cached' ? ' (cached)' : ''}.`,
            out: `<i class="bi bi-calendar-range"></i> No forecast yet. Open-Meteo covers the next ${CONFIG.forecastDays} days.`,
            error: '<i class="bi bi-wifi-off"></i> Weather is unavailable right now (offline?). You can still book.',
        }[this.s.wxState] || '';
    },

    /** Rental options for the chosen time, with steppers. Quantities are clamped to what is free. */
    rentalOptions() {
        const { date, sel } = this.s, f = this.facility();
        return InventoryService.rentalItemsFor(f).map(item => {
            const avail = InventoryService.available(item, date, sel.start, sel.end);
            const max = Math.min(avail, CONFIG.maxRentalQty);
            const qty = Math.min(this.s.addons[item.id] || 0, max);
            this.s.addons[item.id] = qty;
            return { item, avail, max, qty };
        });
    },
    rentalsHTML(opts) {
        if (!opts.length) return '';
        return `<div class="mt-3"><h4 class="h6 mb-1"><i class="bi bi-bag-plus text-crimson me-1"></i>Rent equipment <span class="small text-muted fw-normal">(optional, per session)</span></h4>
            ${opts.map(({ item, avail, max, qty }) => `<div class="addon-row"><div class="flex-grow-1 small"><div class="fw-semibold">${esc(item.name)}</div>
                <div class="text-muted">${money(item.price)} · ${avail ? `${avail} free` : '<span class="text-danger">none free</span>'}</div></div>
                <div class="stepper" role="group" aria-label="${esc(item.name)} quantity">
                    <button type="button" data-action="pkAddon" data-id="${item.id}" data-delta="-1" ${qty <= 0 ? 'disabled' : ''} aria-label="One less ${esc(item.name)}">−</button>
                    <span class="q" aria-live="polite">${qty}</span>
                    <button type="button" data-action="pkAddon" data-id="${item.id}" data-delta="1" ${qty >= max ? 'disabled' : ''} aria-label="One more ${esc(item.name)}">+</button></div></div>`).join('')}</div>`;
    },

    paintSide() {
        const { mode, fid, date, sel, weather, holidays } = this.s;
        const f = this.facility(), { open, close } = BookingService.hoursFor(f, date);
        const slots = BookingService.slots(fid, date), free = slots.filter(x => x.status === 'free').length;
        const head = `<div class="d-flex gap-3 align-items-center mb-3"><div class="mini-media">${courtSVG(f.type)}</div>
            <div><h2 class="h6 mb-0">${esc(f.name)}</h2><div class="small text-muted">${esc(f.type)} · ${f.outdoor ? 'Outdoor' : 'Indoor'} · ${money(f.rate)}/hr</div></div></div>`;
        const bar = $('#pkBar');

        if (mode === 'view') {
            $('#pkSide').innerHTML = `<div class="card p-4">${head}
                <dl class="kv mb-3"><dt>Date</dt><dd>${esc(fmtDate(date))}</dd><dt>Open</dt><dd>${fmtRange(open, close)}</dd><dt>Free slots</dt><dd>${free} of ${slots.length}</dd></dl>
                <a class="btn btn-primary w-100" href="#book?f=${fid}&d=${date}"><i class="bi bi-calendar2-plus"></i> Book this day</a>
                <p class="small text-muted mt-2 mb-0">Tip: tap any green slot to start booking it.</p></div>`;
            return;
        }
        if (!sel) {
            $('#pkSide').innerHTML = `<div class="card p-4">${head}<h3 class="h6">How to pick a time</h3>
                <ol class="small text-muted ps-3 mb-0"><li>Tap a green slot to set the start.</li><li>Tap a later slot to extend (up to ${CONFIG.maxBookingHours} hours).</li><li>Add rental gear if needed.</li></ol>
                <p class="small mt-3 mb-0"><strong>${free}</strong> free slot${free === 1 ? '' : 's'} on ${esc(fmtDate(date, { month: 'short', day: 'numeric' }))}.</p></div>`;
            if (bar) { bar.hidden = true; document.body.classList.remove('has-mobile-bar'); }
            return;
        }
        const hours = sel.end - sel.start, court = f.rate * hours;
        const opts = this.rentalOptions();
        const rentals = sum(opts, o => o.qty * o.item.price), total = court + rentals;
        const wx = weatherFor({ start: sel.start, end: sel.end }, weather);
        const customers = Store.data.users.filter(u => u.role === 'customer').sort((a, b) => (b.noLogin ? 1 : 0) - (a.noLogin ? 1 : 0) || a.name.localeCompare(b.name));
        $('#pkSide').innerHTML = `<div class="card p-4" id="pkSummary">${head}<h3 class="h6">Reservation summary</h3>
            <dl class="kv"><dt>Date</dt><dd>${esc(fmtDate(date))}</dd><dt>Time</dt><dd>${fmtRange(sel.start, sel.end)}</dd><dt>Duration</dt><dd>${hours} hour${hours > 1 ? 's' : ''}</dd>
            ${wx ? `<dt>Weather</dt><dd>${wxLine(wx)}</dd>` : ''}</dl>
            ${rainWarning(f, wx)}${holidays[date] ? holidayNotice(holidays[date]) : ''}
            ${this.rentalsHTML(opts)}
            <ul class="line-items mt-3 pt-2 border-top"><li><span>Court · ${money(f.rate)} × ${hours} hr</span><span>${money(court)}</span></li>
                ${opts.filter(o => o.qty).map(o => `<li><span>${o.qty}× ${esc(o.item.name)}</span><span>${money(o.qty * o.item.price)}</span></li>`).join('')}</ul>
            <div class="total-row"><span class="fw-semibold">Total</span><span class="amount">${money(total)}</span></div>
            ${mode === 'walkin' ? `<div class="mt-3">
                <label class="form-label small fw-semibold" for="pkCustomer">Customer</label>
                <select class="form-select mb-2" id="pkCustomer" data-change="pkCustomer">${customers.map(u => `<option value="${u.id}" ${u.id === this.s.customerId ? 'selected' : ''}>${esc(u.name)}${u.noLogin ? ' (no account)' : ` · ${esc(u.email)}`}</option>`).join('')}</select>
                <label class="form-label small fw-semibold" for="pkMethod">Payment at the desk</label>
                <select class="form-select" id="pkMethod" data-change="pkMethod">${['cash', 'gcash', 'maya', 'card'].map(m => `<option value="${m}" ${m === this.s.payMethod ? 'selected' : ''}>${PaymentGatewayMock.METHODS[m]}</option>`).join('')}</select></div>` : ''}
            <button type="button" class="btn btn-primary w-100 mt-3" data-action="pkConfirm"><i class="bi ${mode === 'walkin' ? 'bi-cash-coin' : 'bi-lock'}"></i> ${mode === 'walkin' ? `Book & collect ${money(total)}` : 'Confirm & pay'}</button>
            <button type="button" class="btn btn-link w-100" data-action="pkClear">Clear selection</button>
            ${mode === 'book' ? '<p class="small text-muted mb-0">Your slot and gear are held as <em>pending</em> until payment.</p>' : ''}</div>`;
        if (bar) {
            bar.hidden = false; document.body.classList.add('has-mobile-bar');
            bar.innerHTML = `<div class="d-flex align-items-center gap-3"><div class="flex-grow-1 small"><div class="fw-semibold">${fmtRange(sel.start, sel.end)}</div><div class="text-muted">${hours} hr${rentals ? ' + gear' : ''} · <span class="text-crimson fw-semibold">${money(total)}</span></div></div>
                <button type="button" class="btn btn-primary" data-action="pkReview">Review</button></div>`;
        }
    },

    /** Slot tap: view mode → go book it. Otherwise start / extend / clear the selection. */
    tap(hour) {
        const s = this.s;
        if (s.mode === 'view') {
            const u = Auth.user();
            if (u && u.role !== 'customer') { Router.go(`#walkin?f=${s.fid}&d=${s.date}&s=${hour}`); return; }
            Router.go(`#book?f=${s.fid}&d=${s.date}&s=${hour}`);
            return;
        }
        const slots = BookingService.slots(s.fid, s.date);
        const isFree = h => slots.some(x => x.hour === h && x.status === 'free');
        if (!isFree(hour)) return;
        const sel = s.sel;
        if (!sel) s.sel = { start: hour, end: hour + 1 };
        else if (hour === sel.start && sel.end - sel.start === 1) s.sel = null;
        else if (hour >= sel.end) {
            let allFree = true;
            for (let h = sel.start; h <= hour; h++) if (!isFree(h)) allFree = false;
            if (!allFree) { s.sel = { start: hour, end: hour + 1 }; toast('That range crosses a booked slot, so we started a new selection.', 'info'); }
            else if (hour + 1 - sel.start > CONFIG.maxBookingHours) { toast(`You can book at most ${CONFIG.maxBookingHours} hours at a time.`, 'warning'); return; }
            else s.sel = { start: sel.start, end: hour + 1 };
        } else s.sel = { start: hour, end: hour + 1 };
        this.paintGrid(); this.paintSide();
    },

    /** Selected rentals as [{itemId, qty}] */
    addonList() { return Object.entries(this.s.addons).filter(([, q]) => q > 0).map(([id, qty]) => ({ itemId: Number(id), qty })); },
};
