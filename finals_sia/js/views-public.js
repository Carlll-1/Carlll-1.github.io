/* =====================================================================
   views-public.js: Home, Facilities, Facility details, Availability,
   Log in, Sign up, Access denied, Not found
   ===================================================================== */
'use strict';

Object.assign(Views, {

    /* ---------- Home ---------- */
    home(r, user) {
        const facs = Q.activeFacilities();
        const today = todayStr();
        const steps = [
            ['bi-search', 'Choose a facility', 'Browse courts and fields, compare rates and check live availability.'],
            ['bi-calendar2-check', 'Pick a slot + gear', 'Tap a start time, extend up to 4 hours, and rent rackets or balls if you need them.'],
            ['bi-wallet2', 'Pay online', 'Pay with GCash, Maya or card. Your booking is confirmed as soon as payment clears.'],
            ['bi-qr-code-scan', 'Check in with QR', 'Show the QR code at the front desk, collect your rental gear and play.'],
        ];
        const faqs = [
            ['How far ahead can I book?', `Any open one-hour slot from today up to ${CONFIG.bookingWindowDays} days ahead, within the facility's opening hours. You can book up to ${CONFIG.maxBookingHours} hours in one go.`],
            ['Can I rent equipment?', 'Yes. When you book, add rackets, paddles, balls or team bibs for a flat fee per session. We only offer what is still free for your time slot.'],
            ['What payment methods do you accept?', 'GCash, Maya and cards online, or cash at the front desk. On this demo site payments are simulated; no real money moves.'],
            ['Can I cancel a booking?', `Yes, from My Bookings, as long as the start time is more than ${CONFIG.cancelCutoffHours} hours away. Paid bookings are refunded.`],
            ['What if it rains?', 'Each time slot shows the forecast. If you pick an outdoor court and rain is likely, we warn you before you pay.'],
        ];
        return {
            title: 'Book sports facilities online',
            html: `
<section class="hero" aria-labelledby="heroTitle">
    <svg class="hero-bg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="1600" height="900" fill="#2a211d"/>
        <g fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="6"><rect x="120" y="110" width="1360" height="680"/><line x1="800" y1="110" x2="800" y2="790"/><circle cx="800" cy="450" r="110"/>
        <rect x="120" y="320" width="230" height="260"/><rect x="1250" y="320" width="230" height="260"/><path d="M120 170 h120 a280 280 0 0 1 0 560 h-120"/><path d="M1480 170 h-120 a280 280 0 0 0 0 560 h120"/></g>
    </svg>
    <div class="hero-overlay"></div>
    <div class="container">
        <div class="row align-items-center g-4 g-lg-5">
            <div class="col-12 col-lg-7">
                <span class="hero-badge fade-in"><span class="dot" aria-hidden="true"></span> Open today · book in under a minute</span>
                <h1 id="heroTitle" class="mt-3 mb-3 fade-in d1">Your court is <span class="accent">ready</span>.<br class="d-none d-sm-inline"> Are you?</h1>
                <p class="lead mb-4 fade-in d2">Reserve basketball, badminton, tennis, futsal and more at ${esc(APP_NAME)}. Pick a slot, rent your gear, pay with GCash or Maya, and check in with your QR code.</p>
                <div class="d-flex flex-column flex-sm-row gap-2 fade-in d3">
                    <a href="#book" class="btn btn-primary btn-lg px-4"><i class="bi bi-calendar2-plus" aria-hidden="true"></i> Book a slot</a>
                    <a href="#facilities" class="btn btn-outline-light btn-lg px-4">Browse facilities</a>
                </div>
                <div class="hero-stats mt-4 pt-4 fade-in d3"><div class="row g-3">
                    <div class="col-4"><div class="v">${facs.length}</div><div class="l">Facilities</div></div>
                    <div class="col-4"><div class="v">${new Set(facs.map(f => f.type)).size}</div><div class="l">Sports</div></div>
                    <div class="col-4"><div class="v">16h</div><div class="l">Open daily</div></div>
                </div></div>
            </div>
            <div class="col-12 col-lg-5">
                <form class="hero-card fade-in d2" data-form="quickCheck" novalidate aria-labelledby="qcTitle">
                    <h2 id="qcTitle" class="h5 mb-3"><i class="bi bi-search text-crimson me-2" aria-hidden="true"></i>Check availability</h2>
                    <div class="mb-3"><label for="qcFacility" class="form-label">Facility</label>
                        <select id="qcFacility" name="facility" class="form-select" required>
                            ${facs.map(f => `<option value="${f.id}">${esc(f.name)} · ${money(f.rate)}/hr</option>`).join('')}
                        </select></div>
                    <div class="mb-3"><label for="qcDate" class="form-label">Date</label>
                        <input id="qcDate" name="date" type="date" class="form-control" required min="${today}" max="${addDays(today, CONFIG.bookingWindowDays)}" value="${today}"></div>
                    <button type="submit" class="btn btn-primary w-100">See open slots <i class="bi bi-arrow-right" aria-hidden="true"></i></button>
                </form>
            </div>
        </div>
    </div>
</section>

<section class="section" aria-labelledby="featuredTitle">
    <div class="container">
        <div class="d-flex flex-column flex-md-row justify-content-between align-items-md-end gap-3 mb-4" data-aos="fade-up">
            <div><span class="section-eyebrow">Featured facilities</span><h2 id="featuredTitle" class="section-title mb-2">Pick your game</h2>
                <p class="section-lead mb-0">Indoor and outdoor venues, maintained daily and priced by the hour.</p></div>
            <a href="#facilities" class="btn btn-outline-primary align-self-start align-self-md-end">View all facilities <i class="bi bi-arrow-right" aria-hidden="true"></i></a>
        </div>
        <div class="row g-4">${facs.slice(0, 6).map(facilityCard).join('') || '<div class="col-12">' + emptyState('bi-building', 'No facilities yet.') + '</div>'}</div>
    </div>
</section>

<section class="section bg-white" id="how" aria-labelledby="howTitle">
    <div class="container">
        <div class="text-center mx-auto mb-5" style="max-width:40rem" data-aos="fade-up">
            <span class="section-eyebrow">How it works</span><h2 id="howTitle" class="section-title mb-2">From booking to tip-off in four steps</h2>
            <p class="section-lead mx-auto mb-0">No phone calls, no waiting at the counter.</p></div>
        <div class="row g-4">${steps.map(([icon, t, d], i) => `<div class="col-12 col-sm-6 col-lg-3" data-aos="fade-up" data-aos-delay="${i * 80}">
            <div class="card step-card card-hover"><span class="step-number" aria-hidden="true">${i + 1}</span><div class="step-icon"><i class="bi ${icon}" aria-hidden="true"></i></div>
            <h3 class="h6 fw-semibold mb-2">${t}</h3><p class="text-muted small mb-0">${d}</p></div></div>`).join('')}</div>
        <div class="integration-strip p-4 mt-5" data-aos="fade-up">
            <div class="d-flex flex-column flex-lg-row align-items-lg-center gap-3">
                <div class="flex-shrink-0"><div class="small text-uppercase fw-semibold" style="letter-spacing:.08em;color:var(--crimson)">Behind the scenes</div>
                    <div class="fw-semibold text-white">One system, connected modules</div></div>
                <div class="d-flex flex-wrap align-items-center gap-2 ms-lg-auto">
                    <span class="chip"><i class="bi bi-calendar-check"></i>Reservations</span>
                    <span class="chip"><i class="bi bi-credit-card"></i>Payments</span>
                    <span class="chip"><i class="bi bi-box-seam"></i>Inventory</span>
                    <span class="chip"><i class="bi bi-journal-text"></i>Accounting</span>
                    <span class="chip"><i class="bi bi-envelope"></i>Notifications</span>
                    <span class="chip"><i class="bi bi-qr-code"></i>Front desk</span>
                    <span class="chip"><i class="bi bi-cloud-sun"></i>Public APIs</span>
                </div>
            </div>
        </div>
    </div>
</section>

<section class="section faq" id="faq" aria-labelledby="faqTitle">
    <div class="container"><div class="row g-4 g-lg-5">
        <div class="col-12 col-lg-4" data-aos="fade-up"><span class="section-eyebrow">FAQ</span><h2 id="faqTitle" class="section-title mb-3">Questions, answered</h2>
            <p class="section-lead">Can't find what you need? Ask the front desk.</p></div>
        <div class="col-12 col-lg-8" data-aos="fade-up"><div class="accordion" id="faqAcc">
            ${faqs.map(([q, a], i) => `<div class="accordion-item"><h3 class="accordion-header">
                <button class="accordion-button ${i ? 'collapsed' : ''}" type="button" data-bs-toggle="collapse" data-bs-target="#faq${i}" aria-expanded="${i ? 'false' : 'true'}" aria-controls="faq${i}">${q}</button></h3>
                <div id="faq${i}" class="accordion-collapse collapse ${i ? '' : 'show'}" data-bs-parent="#faqAcc"><div class="accordion-body text-muted">${a}</div></div></div>`).join('')}
        </div></div>
    </div></div>
</section>

<section class="pb-5" aria-label="Get started"><div class="container">
    <div class="cta-band p-4 p-md-5" data-aos="fade-up"><div class="row align-items-center g-3">
        <div class="col-12 col-md-8"><h2 class="h3 mb-1">Ready to play?</h2><p class="mb-0 opacity-75">${user ? 'Grab your next slot before someone else does.' : 'Create a free account and book your first slot today.'}</p></div>
        <div class="col-12 col-md-4 text-md-end"><a href="${user ? homeFor(user) : '#signup'}" class="btn btn-light btn-lg px-4 w-md-auto" style="color:var(--crimson-dark)">${user ? 'Go to my account' : 'Create account'}</a></div>
    </div></div>
</div></section>`,
            after() {
                let target = null;
                try { target = sessionStorage.getItem('scrollTo'); sessionStorage.removeItem('scrollTo'); } catch { /* storage blocked */ }
                if (target) setTimeout(() => { const el = document.getElementById(target); if (el) el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }); }, 60);
            },
        };
    },

    /* ---------- Facilities list ---------- */
    facilities(r) {
        const all = Q.activeFacilities();
        const types = [...new Set(all.map(f => f.type))].sort();
        const type = types.includes(r.query.get('type')) ? r.query.get('type') : '';
        const list = type ? all.filter(f => f.type === type) : all;
        return {
            title: 'Facilities',
            html: `${pageHead('Facilities', `${all.length} courts and fields you can book by the hour.`)}
            <section class="py-4 py-md-5"><div class="container">
                <nav class="chip-row mb-4" aria-label="Filter by sport">
                    <a class="chip-filter ${type ? '' : 'active'}" href="#facilities"${type ? '' : ' aria-current="true"'}>All</a>
                    ${types.map(t => `<a class="chip-filter ${t === type ? 'active' : ''}" href="#facilities?type=${encodeURIComponent(t)}"${t === type ? ' aria-current="true"' : ''}><i class="bi ${typeIcon(t)}" aria-hidden="true"></i>${esc(t)}</a>`).join('')}
                </nav>
                <div class="row g-4">${list.map(facilityCard).join('') || '<div class="col-12">' + emptyState('bi-search', 'No facilities match that filter.') + '</div>'}</div>
            </div></section>`,
        };
    },

    /* ---------- Facility details ---------- */
    facility(r, user) {
        const f = Q.facility(Number(r.param));
        if (!f || (!f.active && !(user && user.role === 'admin'))) return Views.notFound();
        const today = todayStr();
        const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const order = [1, 2, 3, 4, 5, 6, 0];
        const todayDow = new Date().getDay();
        const gear = InventoryService.rentalItemsFor(f);
        return {
            title: f.name,
            html: `${pageHead(f.name, `${f.type} · ${f.outdoor ? 'Outdoor' : 'Indoor'} · up to ${f.capacity} players`, '', '#facilities')}
            <section class="py-4 py-md-5"><div class="container"><div class="row g-4">
                <div class="col-12 col-lg-7">
                    <div class="facility-media rounded-all mb-4">${courtSVG(f.type)}<span class="type-badge"><i class="bi ${typeIcon(f.type)} me-1"></i>${esc(f.type)}</span>${f.outdoor ? '<span class="io-badge"><i class="bi bi-cloud-sun me-1"></i>Outdoor</span>' : ''}</div>
                    ${f.active ? '' : '<div class="alert alert-secondary">This facility is deactivated and cannot be booked.</div>'}
                    <div class="card p-4 mb-4"><h2 class="h5">About this facility</h2><p class="text-muted mb-0">${esc(f.description) || 'No description yet.'}</p>
                        ${f.outdoor ? '<p class="small mt-3 mb-0"><i class="bi bi-cloud-rain text-crimson"></i> Outdoor: check the hourly rain forecast on the availability page before you book.</p>' : ''}</div>
                    <div class="card p-4"><h2 class="h5"><i class="bi bi-bag-plus text-crimson me-2"></i>Equipment for rent</h2>
                        ${gear.length ? `<ul class="line-items">${gear.map(i => `<li><span>${esc(i.name)}</span><span class="fw-semibold">${money(i.price)} <span class="small text-muted fw-normal">/ session</span></span></li>`).join('')}</ul>
                        <p class="small text-muted mt-2 mb-0">Add gear when you book. You collect it at the front desk.</p>` : '<p class="text-muted mb-0">Bring your own equipment for this facility.</p>'}</div>
                </div>
                <div class="col-12 col-lg-5">
                    <div class="card p-4 mb-4">
                        <div class="price fs-3 mb-1">${money(f.rate)} <small>/ hour</small></div>
                        <p class="text-muted small">Book 1 to ${CONFIG.maxBookingHours} hours. Pay online or at the desk.</p>
                        <div class="d-grid gap-2">
                            <a class="btn btn-primary" href="#book?f=${f.id}"><i class="bi bi-calendar2-plus"></i> Book this facility</a>
                            <a class="btn btn-outline-primary" href="#availability?f=${f.id}&d=${today}">Check availability</a>
                        </div>
                    </div>
                    <div class="card p-4 mb-4"><h2 class="h6 mb-3"><i class="bi bi-clock me-2 text-crimson"></i>Opening hours</h2>
                        <dl class="kv">${order.map(d => { const [o, c] = (d === 0 || d === 6) ? f.hours.weekend : f.hours.weekday;
                            return `<dt class="${d === todayDow ? 'text-crimson' : ''}">${names[d]}${d === todayDow ? ' (today)' : ''}</dt><dd>${fmtRange(o, c)}</dd>`; }).join('')}</dl></div>
                    <div class="card p-4"><h2 class="h6 mb-3"><i class="bi bi-flag me-2 text-crimson"></i>Upcoming PH holidays</h2>
                        <div id="holidayList"><div class="text-muted small"><span class="spinner-border spinner-border-sm"></span> Loading holidays…</div></div>
                        <p class="small text-muted mt-3 mb-0">We're open regular hours on holidays. Expect a busier day.</p></div>
                </div>
            </div></div></section>`,
            async after() {
                const token = Router.token, y = new Date().getFullYear();
                const map = await ApiClient.holidayMap([y, y + 1]);
                if (token !== Router.token) return;
                const upcoming = Object.values(map).filter(h => h.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
                $('#holidayList').innerHTML = upcoming.length
                    ? `<ul class="list-unstyled mb-0">${upcoming.map(h => `<li class="d-flex justify-content-between gap-3 py-2 border-bottom"><span>${esc(h.name)}</span><span class="text-muted small text-nowrap">${esc(fmtDate(h.date, { month: 'short', day: 'numeric', weekday: 'short' }))}</span></li>`).join('')}</ul>`
                    : '<p class="text-muted small mb-0"><i class="bi bi-wifi-off"></i> Holiday data is unavailable right now (offline?).</p>';
            },
        };
    },

    /* ---------- Availability ---------- */
    availability(r) {
        if (!Q.activeFacilities().length) return { title: 'Availability', html: pageHead('Availability') + `<div class="container py-5">${emptyState('bi-building', 'No facilities are open for booking.')}</div>` };
        Picker.setup('view', r);
        return { title: 'Availability', html: pageHead('Availability', 'Live slot grid with the hourly weather forecast.') + `<section class="py-4 py-md-5"><div class="container">${Picker.html()}</div></section>`, after: () => Picker.after() };
    },

    /* ---------- Login ---------- */
    login() {
        const demos = [['admin@demo.com', 'Admin', 'bi-shield-lock'], ['staff@demo.com', 'Staff', 'bi-person-badge'], ['customer@demo.com', 'Customer', 'bi-person']];
        return {
            title: 'Log in',
            html: `<section class="py-5"><div class="container"><div class="row justify-content-center"><div class="col-12 col-sm-10 col-md-7 col-lg-5">
                <div class="card p-4 p-md-5">
                    <h1 class="h3 mb-1">Welcome back</h1><p class="text-muted">Log in to book and manage your slots.</p>
                    <form data-form="login" novalidate>
                        ${field({ name: 'email', label: 'Email', type: 'email', attrs: 'autocomplete="email" required maxlength="120"' })}
                        ${field({ name: 'password', label: 'Password', type: 'password', attrs: 'autocomplete="current-password" required maxlength="64"' })}
                        <button type="submit" class="btn btn-primary w-100">Log in</button>
                    </form>
                    <div class="divider">or one-tap demo login</div>
                    <div class="row g-2">${demos.map(([email, label, icon]) => `<div class="col-12 col-sm-4"><button type="button" class="btn btn-outline-secondary w-100" data-action="demoLogin" data-email="${email}"><i class="bi ${icon}"></i>${label}</button></div>`).join('')}</div>
                    <p class="small text-muted text-center mt-2 mb-0">Demo password: <span class="code">Demo@1234</span></p>
                    <p class="text-center mt-4 mb-0">New here? <a href="#signup">Create an account</a></p>
                </div></div></div></div></section>`,
        };
    },

    /* ---------- Sign up ---------- */
    signup() {
        return {
            title: 'Sign up',
            html: `<section class="py-5"><div class="container"><div class="row justify-content-center"><div class="col-12 col-sm-10 col-md-8 col-lg-6">
                <div class="card p-4 p-md-5">
                    <h1 class="h3 mb-1">Create your account</h1><p class="text-muted">It takes less than a minute.</p>
                    <form data-form="signup" novalidate>
                        ${field({ name: 'name', label: 'Full name', attrs: 'autocomplete="name" required maxlength="80"' })}
                        ${field({ name: 'email', label: 'Email', type: 'email', attrs: 'autocomplete="email" required maxlength="120"' })}
                        ${field({ name: 'phone', label: 'Mobile number', type: 'tel', attrs: 'autocomplete="tel" inputmode="tel" required maxlength="13" placeholder="09XXXXXXXXX"', help: 'Philippine mobile number, e.g. 09171234567' })}
                        <div class="row"><div class="col-12 col-md-6">${field({ name: 'password', label: 'Password', type: 'password', attrs: 'autocomplete="new-password" required maxlength="64"', help: 'At least 8 characters, with letters and a number.' })}</div>
                        <div class="col-12 col-md-6">${field({ name: 'confirm', label: 'Confirm password', type: 'password', attrs: 'autocomplete="new-password" required maxlength="64"' })}</div></div>
                        <button type="submit" class="btn btn-primary w-100">Create account</button>
                    </form>
                    <p class="text-center mt-4 mb-0">Already have an account? <a href="#login">Log in</a></p>
                </div></div></div></div></section>`,
        };
    },

    denied(user) {
        return { title: 'Access denied', html: `<section class="py-5"><div class="container">${emptyState('bi-shield-lock', 'Access denied. Your account does not have permission to view this page.',
            `<a class="btn btn-primary mt-3" href="${user ? homeFor(user) : '#home'}">Go to my home page</a>`)}</div></section>` };
    },
    notFound(msg = 'Page not found.') {
        return { title: 'Not found', html: `<section class="py-5"><div class="container">${emptyState('bi-signpost-split', msg, '<a class="btn btn-primary mt-3" href="#home">Back to home</a>')}</div></section>` };
    },
});
