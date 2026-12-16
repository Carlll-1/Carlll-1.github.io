/* =====================================================================
   ui.js: shared UI helpers, router and navbar
   ---------------------------------------------------------------------
   Pages are hash routes (#home, #book, #admin/inventory …). Each view
   function returns { title, html, after? }; views-*.js add their pages
   to the Views object below. All user text goes through esc().
   ===================================================================== */
'use strict';

const Views = {};
const STATUS = {
    pending: ['Pending payment', 'text-bg-warning'], confirmed: ['Confirmed', 'text-bg-success'], completed: ['Completed', 'text-bg-dark'],
    cancelled: ['Cancelled', 'text-bg-secondary'], no_show: ['No-show', 'text-bg-danger'],
};
const PAY_STATUS = { pending: 'text-bg-warning', paid: 'text-bg-success', failed: 'text-bg-danger', refunded: 'text-bg-info' };
const statusBadge = s => `<span class="badge ${STATUS[s] ? STATUS[s][1] : 'text-bg-light'}">${esc(STATUS[s] ? STATUS[s][0] : s)}</span>`;
const payBadge = s => `<span class="badge ${PAY_STATUS[s] || 'text-bg-light'} text-capitalize">${esc(s)}</span>`;
const excerpt = (t, n = 95) => { t = String(t || '').trim(); return t.length > n ? t.slice(0, n).trimEnd() + '…' : t; };
const TYPE_ICONS = { Basketball: 'bi-dribbble', Badminton: 'bi-feather', Tennis: 'bi-circle-half', Futsal: 'bi-bullseye', Pickleball: 'bi-record-circle', Volleyball: 'bi-globe2' };
const typeIcon = t => TYPE_ICONS[t] || 'bi-trophy';
const userName = id => { const u = Q.user(id); return u ? u.name : 'System'; };

/** Show a Bootstrap toast. The message is set with textContent (never parsed as HTML). */
function toast(message, type = 'success') {
    const stack = $('#toastStack');
    if (!stack || !window.bootstrap) { console.log(`[${type}] ${message}`); return; }
    const icons = { success: 'bi-check-circle-fill', danger: 'bi-x-circle-fill', warning: 'bi-exclamation-triangle-fill', info: 'bi-info-circle-fill' };
    if (!icons[type]) type = 'info';
    const el = document.createElement('div');
    el.className = `toast align-items-center text-bg-${type} border-0`;
    el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    el.innerHTML = `<div class="d-flex"><div class="toast-body d-flex align-items-center gap-2"><i class="bi ${icons[type]}" aria-hidden="true"></i><span></span></div>
        <button type="button" class="btn-close ${type === 'warning' ? '' : 'btn-close-white'} me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div>`;
    el.querySelector('span').textContent = message;
    stack.append(el);
    el.addEventListener('hidden.bs.toast', () => el.remove());
    new bootstrap.Toast(el, { delay: 4500, animation: !reduceMotion }).show();
}

/** Promise-based confirm dialog. Resolves true/false. */
function confirmDialog({ title = 'Are you sure?', message = '', confirmText = 'Confirm', danger = false }) {
    if (!window.bootstrap) return Promise.resolve(window.confirm(message));
    return new Promise(resolve => {
        const el = $('#confirmModal'), ok = $('#confirmOk');
        $('#confirmTitle').textContent = title;
        $('#confirmBody').textContent = message;
        ok.textContent = confirmText;
        ok.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
        const modal = bootstrap.Modal.getOrCreateInstance(el);
        let result = false;
        ok.onclick = () => { result = true; modal.hide(); };
        el.addEventListener('hidden.bs.modal', () => resolve(result), { once: true });
        modal.show();
    });
}

/** Open the shared form dialog. `form` names the handler in Forms (app.js); body is trusted HTML. */
function openFormModal({ title, form, body, submit = 'Save', data = {} }) {
    const el = $('#formModal'), f = $('#formModalForm');
    $('#formModalTitle').textContent = title;
    f.dataset.form = form;
    Object.keys(f.dataset).filter(k => k !== 'form').forEach(k => delete f.dataset[k]);
    Object.entries(data).forEach(([k, v]) => { f.dataset[k] = v; });
    $('#formModalBody').innerHTML = body;
    $('#formModalSubmit').textContent = submit;
    bootstrap.Modal.getOrCreateInstance(el).show();
    el.addEventListener('shown.bs.modal', () => { const first = f.querySelector('input:not([type=hidden]):not([disabled]), select, textarea'); if (first) first.focus(); }, { once: true });
}
function closeFormModal() { const m = bootstrap.Modal.getInstance($('#formModal')); if (m) m.hide(); }

/** Disable a button and show a spinner while an async task runs. */
async function withSpinner(btn, label, fn) {
    if (!btn) return fn();
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${esc(label)}</span>`;
    try { return await fn(); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
}

let fieldCounter = 0;
/** Form field with label and an error slot. `attrs` is a trusted developer string. */
function field({ name, label, type = 'text', value = '', attrs = '', help = '' }) {
    const id = `f_${name}_${++fieldCounter}`;
    return `<div class="mb-3"><label class="form-label" for="${id}">${esc(label)}</label>
        <input class="form-control" id="${id}" name="${esc(name)}" type="${esc(type)}" value="${esc(value)}" ${attrs}>
        ${help ? `<div class="form-text">${esc(help)}</div>` : ''}<div class="invalid-feedback" data-for="${esc(name)}"></div></div>`;
}
/** <select> field. options: [[value, label]] */
function selectField({ name, label, options, value = '', attrs = '', help = '' }) {
    const id = `f_${name}_${++fieldCounter}`;
    return `<div class="mb-3"><label class="form-label" for="${id}">${esc(label)}</label>
        <select class="form-select" id="${id}" name="${esc(name)}" ${attrs}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        ${help ? `<div class="form-text">${esc(help)}</div>` : ''}<div class="invalid-feedback" data-for="${esc(name)}"></div></div>`;
}
function formValues(form) { const o = {}; new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; }); return o; }
/** Show {fieldName: message} errors under the fields. Returns true when there are none. */
function showErrors(form, errors) {
    $$('.is-invalid', form).forEach(el => el.classList.remove('is-invalid'));
    $$('.invalid-feedback[data-for]', form).forEach(el => { el.textContent = ''; });
    const names = Object.keys(errors);
    names.forEach(n => {
        const input = form.elements[n];
        if (input && input.classList) input.classList.add('is-invalid');
        const fb = form.querySelector(`.invalid-feedback[data-for="${n}"]`);
        if (fb) { fb.textContent = errors[n]; fb.style.display = 'block'; }
    });
    $$('.invalid-feedback[data-for]', form).forEach(el => { if (!el.textContent) el.style.display = ''; });
    if (names.length && form.elements[names[0]] && form.elements[names[0]].focus) form.elements[names[0]].focus();
    return names.length === 0;
}

/** Table that turns into stacked cards on phones. cols: [{label, render(row) → trusted HTML, cls}] */
function table(cols, rows, emptyMsg = 'Nothing here yet.', rowClass = () => '') {
    if (!rows.length) return emptyState('bi-inbox', emptyMsg);
    return `<div class="card table-card"><div class="table-responsive"><table class="table table-stack align-middle">
        <thead><tr>${cols.map(c => `<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr class="${rowClass(r)}">${cols.map(c => `<td data-label="${esc(c.label)}" class="${c.cls || ''}"><div>${c.render(r)}</div></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div></div>`;
}
const emptyState = (icon, text, extra = '') => `<div class="card empty-state"><i class="bi ${icon}" aria-hidden="true"></i><p class="mt-2 mb-0">${esc(text)}</p>${extra}</div>`;
const pageHead = (title, sub = '', actions = '', back = '') => `<header class="page-head"><div class="container">
    ${back ? `<a class="back-link" href="${back}"><i class="bi bi-arrow-left"></i> Back</a>` : ''}
    <div class="d-flex flex-column flex-md-row justify-content-between align-items-md-end gap-3">
        <div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${actions ? `<div class="d-flex flex-wrap gap-2">${actions}</div>` : ''}
    </div></div></header>`;
const statCard = (icon, value, label) => `<div class="card stat-card"><div class="ic"><i class="bi ${icon}" aria-hidden="true"></i></div><div><div class="v">${value}</div><div class="l">${esc(label)}</div></div></div>`;
/** Pill tabs that scroll sideways on phones. tabs: [[key, label, icon]] */
const tabNav = (base, tabs, active) => `<nav class="tabs-scroll" aria-label="Sections">${tabs.map(([k, label, icon]) =>
    `<a class="nav-link ${k === active ? 'active' : ''}" href="${base}${base.includes('?') ? '&' : '?'}tab=${k}" ${k === active ? 'aria-current="page"' : ''}>${icon ? `<i class="bi ${icon}" aria-hidden="true"></i>` : ''}${esc(label)}</a>`).join('')}</nav>`;
/** Rental add-ons as "2× Badminton racket, 1× Bibs" */
const addonsText = b => (b.addons || []).map(a => `${a.qty}× ${a.name}`).join(', ');

/** Court illustration per sport (inline SVG, so no image hosting is needed). */
const COURTS = {
    basketball: ['#8A4B2A', '<rect x="80" y="70" width="640" height="360"/><line x1="400" y1="70" x2="400" y2="430"/><circle cx="400" cy="250" r="55"/><rect x="80" y="185" width="130" height="130"/><rect x="590" y="185" width="130" height="130"/><path d="M80 100h50a150 150 0 0 1 0 300h-50"/><path d="M720 100h-50a150 150 0 0 0 0 300h50"/>'],
    badminton: ['#1F6F4A', '<rect x="110" y="80" width="580" height="340"/><line x1="110" y1="105" x2="690" y2="105"/><line x1="110" y1="395" x2="690" y2="395"/><line x1="400" y1="80" x2="400" y2="420" stroke-width="9" stroke-dasharray="4 6"/><line x1="320" y1="80" x2="320" y2="420"/><line x1="480" y1="80" x2="480" y2="420"/><line x1="110" y1="250" x2="320" y2="250"/><line x1="480" y1="250" x2="690" y2="250"/><line x1="140" y1="80" x2="140" y2="420"/><line x1="660" y1="80" x2="660" y2="420"/>'],
    tennis: ['#2A5C8A', '<rect x="80" y="70" width="640" height="360"/><line x1="80" y1="115" x2="720" y2="115"/><line x1="80" y1="385" x2="720" y2="385"/><line x1="400" y1="60" x2="400" y2="440" stroke-width="9" stroke-dasharray="4 6"/><line x1="250" y1="115" x2="250" y2="385"/><line x1="550" y1="115" x2="550" y2="385"/><line x1="250" y1="250" x2="550" y2="250"/>'],
    futsal: ['#2F7A3A', '<rect x="70" y="60" width="660" height="380"/><line x1="400" y1="60" x2="400" y2="440"/><circle cx="400" cy="250" r="60"/><path d="M70 150h60a100 100 0 0 1 0 200h-60"/><path d="M730 150h-60a100 100 0 0 0 0 200h60"/><rect x="45" y="210" width="25" height="80"/><rect x="730" y="210" width="25" height="80"/>'],
    pickleball: ['#3C6E8F', '<rect x="160" y="70" width="480" height="360"/><line x1="400" y1="60" x2="400" y2="440" stroke-width="9" stroke-dasharray="4 6"/><line x1="330" y1="70" x2="330" y2="430"/><line x1="470" y1="70" x2="470" y2="430"/><line x1="160" y1="250" x2="330" y2="250"/><line x1="470" y1="250" x2="640" y2="250"/>'],
    volleyball: ['#9A5B1E', '<rect x="100" y="90" width="600" height="320"/><line x1="400" y1="80" x2="400" y2="420" stroke-width="9" stroke-dasharray="4 6"/><line x1="300" y1="90" x2="300" y2="410"/><line x1="500" y1="90" x2="500" y2="410"/>'],
    generic: ['#5A3A4A', '<rect x="100" y="80" width="600" height="340"/><line x1="400" y1="80" x2="400" y2="420"/><circle cx="400" cy="250" r="50"/>'],
};
function courtSVG(type) {
    const key = COURTS[String(type).toLowerCase()] ? String(type).toLowerCase() : 'generic';
    const [floor, lines] = COURTS[key];
    return `<svg class="court-svg" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(type)} court layout">
        <defs><radialGradient id="glow-${key}" cx="0.85" cy="0.1" r="0.9"><stop offset="0" stop-color="#DC143C" stop-opacity=".55"/><stop offset="1" stop-color="#DC143C" stop-opacity="0"/></radialGradient>
        <linearGradient id="floor-${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${floor}" stop-opacity=".95"/><stop offset="1" stop-color="#1E1E1E"/></linearGradient></defs>
        <rect width="800" height="500" fill="#1E1E1E"/><rect width="800" height="500" fill="url(#floor-${key})" opacity=".75"/><rect width="800" height="500" fill="url(#glow-${key})"/>
        <g fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="5" stroke-linejoin="round">${lines}</g></svg>`;
}
function facilityCard(f, i = 0) {
    return `<div class="col-12 col-sm-6 col-lg-4" data-aos="fade-up" data-aos-delay="${(i % 3) * 80}">
        <article class="card facility-card card-hover h-100">
            <div class="facility-media">${courtSVG(f.type)}
                <span class="type-badge"><i class="bi ${typeIcon(f.type)} me-1" aria-hidden="true"></i>${esc(f.type)}</span>
                ${f.outdoor ? '<span class="io-badge"><i class="bi bi-cloud-sun me-1" aria-hidden="true"></i>Outdoor</span>' : ''}</div>
            <div class="card-body d-flex flex-column p-4">
                <h3 class="h5 card-title mb-2">${esc(f.name)}</h3>
                <p class="card-text text-muted mb-3">${esc(excerpt(f.description))}</p>
                <div class="mt-auto d-flex justify-content-between align-items-center gap-2">
                    <span class="price">${money(f.rate)} <small>/ hour</small></span>
                    <span class="meta"><i class="bi bi-people me-1" aria-hidden="true"></i>Up to ${Number(f.capacity)}</span>
                </div>
                <a href="#facility/${f.id}" class="stretched-link" aria-label="View ${esc(f.name)}"></a>
            </div>
        </article></div>`;
}
function holidayNotice(h) {
    if (!h) return '';
    return `<div class="alert alert-warning d-flex gap-2 small mt-3 mb-0" role="note"><i class="bi bi-flag-fill" aria-hidden="true"></i>
        <div><strong>${esc(h.name)}</strong>${h.localName && h.localName !== h.name ? ` (${esc(h.localName)})` : ''} is a Philippine public holiday.
        We're open regular hours, so expect a busier day.</div></div>`;
}

/* ---------- Weather helpers ---------- */
/** Weather for a booking's hours: {hours:[...], maxRain, minT, maxT} or null */
function weatherFor(b, weather) {
    if (!weather) return null;
    const hours = [];
    for (let h = b.start; h < b.end; h++) if (weather[h]) hours.push({ h, ...weather[h] });
    if (!hours.length) return null;
    const temps = hours.map(x => x.temp).filter(v => v !== null), rains = hours.map(x => x.rain).filter(v => v !== null);
    return { hours, maxRain: rains.length ? Math.max(...rains) : null, minT: temps.length ? Math.min(...temps) : null, maxT: temps.length ? Math.max(...temps) : null };
}
function rainWarning(f, wx) {
    if (!f || !wx || wx.maxRain === null || wx.maxRain < CONFIG.rainWarnPercent) return '';
    return f.outdoor
        ? `<div class="alert alert-danger d-flex gap-2 small mb-0 mt-3"><i class="bi bi-cloud-rain-heavy" aria-hidden="true"></i><div><strong>Rain warning:</strong> up to ${wx.maxRain}% chance of rain on an <strong>outdoor</strong> court. Consider an indoor facility or another time.</div></div>`
        : `<div class="small text-muted mt-2"><i class="bi bi-umbrella"></i> Rain likely outside (${wx.maxRain}%), but this facility is indoor.</div>`;
}
const wxLine = wx => {
    if (!wx) return '';
    const t = wx.minT === null ? '' : (Math.round(wx.minT) === Math.round(wx.maxT) ? `${Math.round(wx.minT)}°C` : `${Math.round(wx.minT)}–${Math.round(wx.maxT)}°C`);
    return `${t}${wx.maxRain !== null ? ` · up to ${wx.maxRain}% chance of rain` : ''}`;
};
function wxHoursHTML(wx) {
    return `<div class="wx-hours">${wx.hours.map(x => { const i = weatherInfo(x.code); return `<div class="wx-hour"><div class="small text-muted">${fmtHour(x.h)}</div>
        <i class="bi ${i.icon}" aria-hidden="true"></i><div class="fw-semibold">${x.temp === null ? '–' : Math.round(x.temp) + '°'}</div>
        <div class="small"><i class="bi bi-droplet"></i> ${x.rain ?? '–'}%</div><span class="visually-hidden">${esc(i.label)}</span></div>`; }).join('')}</div>`;
}

/** Footer indicator showing whether each API is live, cached or offline. */
function renderApiStatus() {
    const el = $('#apiStatus');
    if (!el) return;
    const word = { idle: 'not used yet', live: 'live', cached: 'cached', offline: 'offline' };
    el.innerHTML = Object.entries({ Holidays: 'holidays', Weather: 'weather', QR: 'qr' }).map(([label, k]) => {
        const s = ApiClient.status[k];
        return `<span class="api-pill ${s}"><span class="d" aria-hidden="true"></span>${label}: ${word[s] || s}</span>`;
    }).join('');
}

const Charts = { list: [], destroyAll() { this.list.forEach(c => c.destroy()); this.list = []; } };

/* ============================ ROUTER ============================ */
const STAFF = ['staff', 'admin'];
const ROUTES = {
    home: {}, facilities: {}, facility: {}, availability: {},
    login: { guestOnly: true }, signup: { guestOnly: true },
    dashboard: { roles: ['customer'] }, book: { roles: ['customer'] }, bookings: { roles: ['customer'] }, pay: { roles: ['customer'] },
    booking: { roles: ['customer', 'staff', 'admin'] }, profile: { roles: ['customer', 'staff', 'admin'] },
    checkin: { roles: STAFF }, schedule: { roles: STAFF }, walkin: { roles: STAFF }, pos: { roles: STAFF },
    admin: { roles: ['admin'] },
};
const homeFor = u => u.role === 'admin' ? '#admin' : u.role === 'staff' ? '#checkin' : '#dashboard';

const Router = {
    token: 0,            // bumps on every render, so late API responses for old pages are ignored
    afterLogin: null,    // where to go after logging in
    parse() {
        const raw = location.hash.slice(1) || 'home';
        const [path, qs = ''] = raw.split('?');
        let parts;
        try { parts = path.split('/').filter(Boolean).map(decodeURIComponent); } catch { parts = ['notfound']; }
        return { name: parts[0] || 'home', param: parts[1] || '', query: new URLSearchParams(qs), hash: '#' + raw };
    },
    go(hash) { if (location.hash === hash) this.render(); else location.hash = hash; },
    render() {
        this.token++;
        Charts.destroyAll();
        closeMenus();
        document.body.classList.remove('has-mobile-bar');
        BookingService.maintain();

        const r = this.parse(), route = ROUTES[r.name], user = Auth.user();
        let out;
        if (!route) out = Views.notFound();
        else if (route.guestOnly && user) return this.go(homeFor(user));
        else if (route.roles && !user) {
            this.afterLogin = r.hash;
            toast('Please log in to continue.', 'info');
            return this.go('#login');
        } else if (route.roles && !route.roles.includes(user.role)) out = Views.denied(user);
        else out = Views[r.name](r, user);

        if (out.redirect) return this.go(out.redirect);
        $('#app').innerHTML = out.html;
        document.title = `${out.title ? out.title + ' · ' : ''}${APP_NAME}`;
        renderNav(r.name);
        if (out.after) out.after();
        window.scrollTo(0, 0);
        $('#app').focus({ preventScroll: true });
        if (window.AOS) setTimeout(() => AOS.refreshHard(), 30);
    },
};
function closeMenus() {
    if (!window.bootstrap) return;
    const nav = $('#mainNav');
    if (nav.classList.contains('show')) bootstrap.Collapse.getOrCreateInstance(nav, { toggle: false }).hide();
    const oc = bootstrap.Offcanvas.getInstance($('#adminMenu'));
    if (oc) oc.hide();
}

function renderNav(active) {
    const u = Auth.user();
    let links = [['home', 'Home'], ['facilities', 'Facilities'], ['availability', 'Availability']];
    if (u && u.role === 'customer') links.push(['dashboard', 'Dashboard'], ['book', 'Book'], ['bookings', 'My Bookings']);
    if (u && u.role === 'staff') links = [['checkin', 'Check-in'], ['walkin', 'Walk-in'], ['pos', 'POS'], ['schedule', 'Schedule'], ['availability', 'Availability']];
    if (u && u.role === 'admin') links = [['admin', 'Admin'], ['checkin', 'Front desk'], ['pos', 'POS'], ['facilities', 'Facilities'], ['availability', 'Availability']];
    const isActive = route => route === active || (route === 'checkin' && u && u.role === 'admin' && ['walkin', 'schedule'].includes(active));
    const item = ([route, label]) => `<li class="nav-item"><a class="nav-link${isActive(route) ? ' active' : ''}" href="#${route}"${isActive(route) ? ' aria-current="page"' : ''}>${esc(label)}</a></li>`;
    $('#navLinks').innerHTML = links.map(item).join('') + (u ? `
        <li class="nav-item dropdown ms-lg-2">
            <a class="nav-link dropdown-toggle d-flex align-items-center gap-2" href="#" role="button" data-bs-toggle="dropdown" aria-expanded="false">
                <span class="avatar-circle" aria-hidden="true">${esc(u.name.charAt(0).toUpperCase())}</span><span>${esc(u.name.split(' ')[0])}</span></a>
            <ul class="dropdown-menu dropdown-menu-end shadow">
                <li><span class="dropdown-item-text small text-muted text-capitalize">${esc(u.role)} account</span></li>
                <li><a class="dropdown-item" href="#profile"><i class="bi bi-person me-2"></i>Profile</a></li>
                <li><hr class="dropdown-divider"></li>
                <li><button type="button" class="dropdown-item" data-action="logout"><i class="bi bi-box-arrow-right me-2"></i>Log out</button></li>
            </ul></li>`
        : `<li class="nav-item ms-lg-2"><a class="nav-link${active === 'login' ? ' active' : ''}" href="#login">Log in</a></li>
           <li class="nav-item ms-lg-1 mt-2 mt-lg-0"><a class="btn btn-primary btn-sm px-3 nav-btn" href="#signup">Sign up</a></li>`);
}
