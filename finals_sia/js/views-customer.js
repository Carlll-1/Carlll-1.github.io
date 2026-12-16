/* =====================================================================
   views-customer.js: Dashboard, Book, My bookings, Booking details (QR),
   Simulated payment, Profile
   ===================================================================== */
'use strict';

/** Court + rentals price breakdown for a booking. */
function priceLines(b, f) {
    return `<ul class="line-items"><li><span>Court · ${money(f ? f.rate : 0)} × ${b.end - b.start} hr</span><span>${money(b.facilityAmount ?? b.total)}</span></li>
        ${(b.addons || []).map(a => `<li><span>${a.qty}× ${esc(a.name)}</span><span>${money(a.amount)}</span></li>`).join('')}</ul>`;
}

/** One booking as a card (My Bookings). */
function bookingItem(b) {
    const f = Q.facility(b.facilityId), ci = Q.checkin(b.id), canCancel = BookingService.canCustomerCancel(b);
    return `<div class="card p-3 p-md-4"><div class="d-flex flex-column flex-md-row gap-3 justify-content-between">
        <div class="d-flex gap-3"><div class="date-tile"><span class="m">${esc(fmtDate(b.date, { month: 'short' }))}</span><span class="d">${parseDate(b.date).getDate()}</span></div>
            <div><div class="d-flex flex-wrap gap-2 align-items-center mb-1"><h3 class="h6 mb-0">${esc(f ? f.name : 'Facility')}</h3>${statusBadge(b.status)}${ci ? '<span class="badge text-bg-light border"><i class="bi bi-check2-circle"></i> Checked in</span>' : ''}</div>
            <div class="text-muted small">${esc(fmtDate(b.date))} · ${fmtRange(b.start, b.end)}</div>
            ${b.addons && b.addons.length ? `<div class="small text-muted"><i class="bi bi-bag"></i> ${esc(addonsText(b))}</div>` : ''}
            <div class="small mt-1"><span class="code">${esc(b.code)}</span> · ${money(b.total)}</div></div></div>
        <div class="d-flex flex-wrap gap-2 align-items-start justify-content-md-end">
            <a class="btn btn-outline-secondary btn-sm" href="#booking/${b.code}"><i class="bi bi-qr-code"></i> Details</a>
            ${b.status === 'pending' ? `<a class="btn btn-primary btn-sm" href="#pay/${b.code}">Pay now</a>` : ''}
            ${canCancel ? `<button class="btn btn-outline-danger btn-sm" data-action="cancelBooking" data-code="${b.code}">Cancel</button>` : ''}
        </div></div>
        ${['pending', 'confirmed'].includes(b.status) && !canCancel && bookingEnd(b) > new Date() ? `<div class="small text-muted mt-2"><i class="bi bi-info-circle"></i> Cancellation closed (less than ${CONFIG.cancelCutoffHours} hours to start).</div>` : ''}
    </div>`;
}

Object.assign(Views, {

    /* ---------- Customer dashboard ---------- */
    dashboard(r, user) {
        const mine = Store.data.bookings.filter(b => b.userId === user.id);
        const now = new Date();
        const upcoming = mine.filter(b => ['pending', 'confirmed'].includes(b.status) && bookingEnd(b) > now).sort((a, b) => bookingStart(a) - bookingStart(b));
        const hours = sum(mine.filter(b => b.status === 'completed'), b => b.end - b.start);
        const spent = sum(Store.data.payments.filter(p => p.status === 'paid' && mine.some(b => b.id === p.bookingId)), p => p.amount);
        const pending = upcoming.filter(b => b.status === 'pending');
        const next = upcoming.find(b => b.status === 'confirmed') || upcoming[0];
        const inbox = Store.data.notifications.filter(n => n.userId === user.id).slice(-4).reverse();
        const nf = next ? Q.facility(next.facilityId) : null;
        return {
            title: 'Dashboard',
            html: `${pageHead(`Hi, ${user.name.split(' ')[0]}!`, 'Here is what is coming up.', '<a class="btn btn-primary" href="#book"><i class="bi bi-calendar2-plus"></i> Book a slot</a>')}
            <section class="py-4 py-md-5"><div class="container">
                ${pending.length ? `<div class="alert alert-warning d-flex flex-column flex-sm-row gap-2 align-items-sm-center justify-content-between"><div><i class="bi bi-hourglass-split me-1"></i> You have ${pending.length} booking${pending.length > 1 ? 's' : ''} waiting for payment.</div><a class="btn btn-sm btn-warning" href="#pay/${pending[0].code}">Pay now</a></div>` : ''}
                <div class="row g-3 mb-4">
                    <div class="col-12 col-sm-4">${statCard('bi-calendar-event', upcoming.length, 'Upcoming bookings')}</div>
                    <div class="col-6 col-sm-4">${statCard('bi-stopwatch', hours, 'Hours played')}</div>
                    <div class="col-6 col-sm-4">${statCard('bi-wallet2', money(spent), 'Total paid')}</div>
                </div>
                <div class="row g-4">
                    <div class="col-12 col-lg-7">
                        <div class="card p-4 h-100"><h2 class="h5 mb-3">Next booking</h2>
                        ${next ? `<div class="d-flex gap-3 mb-3"><div class="date-tile"><span class="m">${esc(fmtDate(next.date, { month: 'short' }))}</span><span class="d">${parseDate(next.date).getDate()}</span></div>
                            <div><div class="fw-semibold">${esc(nf ? nf.name : '')}</div><div class="text-muted small">${esc(fmtDate(next.date))} · ${fmtRange(next.start, next.end)}</div>
                            ${next.addons && next.addons.length ? `<div class="small text-muted"><i class="bi bi-bag"></i> ${esc(addonsText(next))}</div>` : ''}
                            <div class="mt-1">${statusBadge(next.status)} <span class="code small ms-1">${esc(next.code)}</span></div></div></div>
                            <div id="nextWx" class="small text-muted"></div>
                            <div class="d-flex flex-wrap gap-2 mt-3"><a class="btn btn-primary" href="#booking/${next.code}"><i class="bi bi-qr-code"></i> View QR & details</a>
                            ${next.status === 'pending' ? `<a class="btn btn-outline-primary" href="#pay/${next.code}">Pay now</a>` : ''}</div>`
                        : `<p class="text-muted">No upcoming bookings.</p><a class="btn btn-outline-primary" href="#book">Find a slot</a>`}
                        </div>
                    </div>
                    <div class="col-12 col-lg-5">
                        <div class="card p-4 h-100"><h2 class="h5 mb-1">Emails we sent you</h2><p class="small text-muted">From the notification service (simulated inbox).</p>
                        ${inbox.length ? `<ul class="list-unstyled mb-0">${inbox.map(n => `<li class="py-2 border-bottom"><div class="fw-semibold small">${esc(n.subject)}</div><div class="small text-muted">${esc(fmtDateTime(n.createdAt))}</div></li>`).join('')}</ul>` : '<p class="text-muted small mb-0">Nothing yet.</p>'}
                        <a class="btn btn-link px-0 mt-2" href="#bookings">See all my bookings <i class="bi bi-arrow-right"></i></a></div>
                    </div>
                </div>
            </div></section>`,
            async after() {
                if (!next) return;
                const token = Router.token, el = $('#nextWx');
                if (!ApiClient.inForecastRange(next.date)) { el.textContent = 'Weather forecast appears 16 days before your game.'; return; }
                el.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Loading forecast…';
                const wx = weatherFor(next, await ApiClient.getWeather(next.date));
                if (token !== Router.token) return;
                el.innerHTML = wx ? `<i class="bi ${weatherInfo(wx.hours[0].code).icon} text-crimson"></i> Game-day forecast: ${wxLine(wx)}${rainWarning(nf, wx)}` : '<i class="bi bi-wifi-off"></i> Forecast unavailable right now.';
            },
        };
    },

    /* ---------- Book a slot ---------- */
    book(r) {
        if (!Q.activeFacilities().length) return { title: 'Book', html: pageHead('Book a slot') + `<div class="container py-5">${emptyState('bi-building', 'No facilities are open for booking.')}</div>` };
        Picker.setup('book', r);
        return { title: 'Book a slot', html: pageHead('Book a slot', `Tap a start time, then a later slot to extend (max ${CONFIG.maxBookingHours} hours). Add rental gear in the summary.`) + `<section class="py-4 py-md-5"><div class="container">${Picker.html()}</div></section>`, after: () => Picker.after() };
    },

    /* ---------- My bookings ---------- */
    bookings(r, user) {
        const tab = ['upcoming', 'past', 'cancelled'].includes(r.query.get('tab')) ? r.query.get('tab') : 'upcoming';
        const now = new Date();
        const mine = Store.data.bookings.filter(b => b.userId === user.id);
        const groups = {
            upcoming: mine.filter(b => ['pending', 'confirmed'].includes(b.status) && bookingEnd(b) > now).sort((a, b) => bookingStart(a) - bookingStart(b)),
            past: mine.filter(b => ['completed', 'no_show'].includes(b.status) || (b.status === 'confirmed' && bookingEnd(b) <= now)).sort((a, b) => bookingStart(b) - bookingStart(a)),
            cancelled: mine.filter(b => b.status === 'cancelled').sort((a, b) => bookingStart(b) - bookingStart(a)),
        };
        const list = groups[tab];
        return {
            title: 'My bookings',
            html: `${pageHead('My bookings', '', '<a class="btn btn-primary" href="#book"><i class="bi bi-plus-lg"></i> New booking</a>')}
            <section class="py-4 py-md-5"><div class="container">
                <nav class="tabs-scroll" aria-label="Booking lists">${['upcoming', 'past', 'cancelled'].map(t => `<a class="nav-link ${t === tab ? 'active' : ''}" href="#bookings?tab=${t}" ${t === tab ? 'aria-current="page"' : ''}>${t[0].toUpperCase() + t.slice(1)} <span class="badge ${t === tab ? 'bg-light text-dark' : 'bg-secondary'}">${groups[t].length}</span></a>`).join('')}</nav>
                <div class="d-grid gap-3">${list.map(bookingItem).join('') || emptyState('bi-calendar-x', tab === 'upcoming' ? 'No upcoming bookings.' : `No ${tab} bookings.`, tab === 'upcoming' ? '<a class="btn btn-primary mt-3" href="#book">Book a slot</a>' : '')}</div>
            </div></section>`,
        };
    },

    /* ---------- Booking details + QR ---------- */
    booking(r, user) {
        const b = Q.booking(String(r.param).toUpperCase());
        if (!b) return Views.notFound('Booking not found.');
        if (user.role === 'customer' && b.userId !== user.id) return Views.denied(user);
        const f = Q.facility(b.facilityId), owner = Q.user(b.userId), pay = Q.paidPayment(b.id) || Q.latestPayment(b.id), ci = Q.checkin(b.id);
        const staffView = user.role !== 'customer';
        const canCheckin = staffView && !CheckinService.problem(b);
        const showQR = ['confirmed', 'pending'].includes(b.status);
        return {
            title: `Booking ${b.code}`,
            html: `${pageHead(`Booking ${b.code}`, `${f ? f.name : ''} · ${fmtDate(b.date)}`, '', staffView ? (user.role === 'admin' ? '#admin/bookings' : '#schedule') : '#bookings')}
            <section class="py-4 py-md-5"><div class="container"><div class="row g-4">
                <div class="col-12 col-lg-7">
                    <div class="card p-4 mb-4">
                        <div class="d-flex flex-wrap gap-2 align-items-center mb-3">${statusBadge(b.status)}${ci ? '<span class="badge text-bg-light border"><i class="bi bi-check2-circle"></i> Checked in</span>' : ''}${b.source === 'walkin' ? '<span class="badge text-bg-light border">Walk-in</span>' : ''}</div>
                        <dl class="kv">
                            <dt>Facility</dt><dd>${esc(f ? f.name : '—')}</dd>
                            <dt>Date</dt><dd>${esc(fmtDate(b.date))}</dd>
                            <dt>Time</dt><dd>${fmtRange(b.start, b.end)} (${b.end - b.start} hr)</dd>
                            ${staffView ? `<dt>Customer</dt><dd>${esc(owner ? owner.name : '—')}<br><span class="small text-muted">${esc(owner ? owner.email : '')} · ${esc(owner ? owner.phone : '')}</span></dd>` : ''}
                            <dt>Payment</dt><dd>${pay ? `${payBadge(pay.status)} <span class="small">${esc(PaymentGatewayMock.METHODS[pay.method])}</span><br><span class="code small text-muted">${esc(pay.ref)}</span>` : '<span class="text-muted">None yet</span>'}</dd>
                            ${ci ? `<dt>Checked in</dt><dd>${esc(fmtDateTime(ci.at))}</dd>` : ''}
                            <dt>Booked on</dt><dd>${esc(fmtDateTime(b.createdAt))}</dd>
                        </dl>
                        <h3 class="h6 mt-3 mb-1">Charges</h3>${priceLines(b, f)}
                        <div class="total-row"><span class="fw-semibold">Total</span><span class="amount">${money(b.total)}</span></div>
                        ${staffView && b.addons && b.addons.length && b.status === 'confirmed' ? `<div class="alert alert-info small mt-3 mb-0"><i class="bi bi-bag-check"></i> Hand out at check-in: <strong>${esc(addonsText(b))}</strong></div>` : ''}
                        <div class="d-flex flex-wrap gap-2 mt-3">
                            ${b.status === 'pending' && !staffView ? `<a class="btn btn-primary" href="#pay/${b.code}"><i class="bi bi-wallet2"></i> Pay now</a>` : ''}
                            ${!staffView && BookingService.canCustomerCancel(b) ? `<button class="btn btn-outline-danger" data-action="cancelBooking" data-code="${b.code}">Cancel booking</button>` : ''}
                            ${canCheckin ? `<button class="btn btn-primary" data-action="doCheckin" data-code="${b.code}"><i class="bi bi-check2-circle"></i> Check in now</button>` : ''}
                            ${staffView && b.status === 'pending' ? `<button class="btn btn-outline-primary" data-action="collectCash" data-code="${b.code}"><i class="bi bi-cash"></i> Collect cash</button>` : ''}
                            ${staffView && ['pending', 'confirmed'].includes(b.status) ? `<button class="btn btn-outline-danger" data-action="cancelBooking" data-code="${b.code}">Cancel</button>` : ''}
                        </div>
                        ${!staffView && ['pending', 'confirmed'].includes(b.status) && !BookingService.canCustomerCancel(b) ? `<p class="small text-muted mt-3 mb-0"><i class="bi bi-info-circle"></i> Online cancellation closes ${CONFIG.cancelCutoffHours} hours before the start time.</p>` : ''}
                    </div>
                    <div class="card p-4"><h2 class="h6 mb-3"><i class="bi bi-cloud-sun text-crimson me-2"></i>Game-day weather</h2><div id="bookingWx" class="small text-muted"></div><div id="bookingHoliday"></div></div>
                </div>
                <div class="col-12 col-lg-5">
                    <div class="card p-4 text-center">
                        <h2 class="h6">Check-in QR code</h2>
                        ${showQR ? `<div class="qr-box mx-auto my-2"><img id="qrImg" src="${ApiClient.qrUrl(b.code)}" alt="QR code for booking ${esc(b.code)}" width="220" height="220"></div>` : '<p class="text-muted small my-3">QR code is only shown for upcoming bookings.</p>'}
                        <div class="code fs-5 fw-semibold">${esc(b.code)}</div>
                        <p class="small text-muted mb-0 mt-2">${b.status === 'pending' ? 'Complete payment first. Staff can only check in confirmed bookings.' : 'Show this at the front desk. Staff can also type the code.'}</p>
                    </div>
                </div>
            </div></div></section>`,
            async after() {
                const img = $('#qrImg');
                if (img) {
                    const fail = () => { ApiClient.setStatus('qr', 'offline'); img.parentElement.outerHTML = `<div class="qr-fallback mx-auto my-2"><div><i class="bi bi-wifi-off fs-3 text-muted"></i><div class="small text-muted mt-2">QR image unavailable offline.<br>Show the booking code below instead.</div></div></div>`; };
                    if (img.complete && img.naturalWidth === 0 && img.src) fail();
                    img.addEventListener('error', fail, { once: true });
                    img.addEventListener('load', () => ApiClient.setStatus('qr', 'live'), { once: true });
                }
                const token = Router.token, el = $('#bookingWx');
                ApiClient.getHolidays(parseDate(b.date).getFullYear()).then(list => {
                    if (token !== Router.token) return;
                    $('#bookingHoliday').innerHTML = holidayNotice((list || []).find(h => h.date === b.date));
                });
                if (!ApiClient.inForecastRange(b.date)) { el.textContent = b.date < todayStr() ? 'This game is in the past.' : 'The forecast appears 16 days before your game.'; return; }
                el.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Loading forecast…';
                const wx = weatherFor(b, await ApiClient.getWeather(b.date));
                if (token !== Router.token) return;
                el.innerHTML = wx ? `<p class="mb-2">${wxLine(wx)}</p>${wxHoursHTML(wx)}${rainWarning(f, wx)}` : '<i class="bi bi-wifi-off"></i> Forecast unavailable right now. Your booking is not affected.';
            },
        };
    },

    /* ---------- Simulated payment ---------- */
    pay(r, user) {
        const b = Q.booking(String(r.param).toUpperCase());
        if (!b) return Views.notFound('Booking not found.');
        if (b.userId !== user.id) return Views.denied(user);
        const f = Q.facility(b.facilityId);
        if (b.status !== 'pending') {
            return { title: 'Payment', html: `${pageHead('Payment', b.code, '', '#bookings')}<section class="py-5"><div class="container">
                ${emptyState(b.status === 'confirmed' ? 'bi-check-circle' : 'bi-info-circle', b.status === 'confirmed' ? 'This booking is already paid and confirmed.' : `This booking is ${STATUS[b.status][0].toLowerCase()} and can't be paid.`, `<a class="btn btn-primary mt-3" href="#booking/${b.code}">View booking</a>`)}</div></section>` };
        }
        const methods = [['gcash', 'GCash', '#007DFE', 'G'], ['maya', 'Maya', '#00A86B', 'M'], ['card', 'Credit / Debit card', '#1E1E1E', '<i class="bi bi-credit-card"></i>']];
        return {
            title: 'Payment',
            html: `${pageHead('Complete your payment', `Booking ${b.code}`, '', '#bookings')}
            <section class="py-4 py-md-5"><div class="container"><div class="row g-4">
                <div class="col-12 col-lg-7">
                    <div class="sim-banner mb-4" role="note"><i class="bi bi-exclamation-triangle-fill me-1"></i> SIMULATION: mock payment gateway. No real money is charged and no real GCash/Maya account is used.</div>
                    <div class="card p-4" id="payPanel">
                        <h2 class="h5 mb-3">Choose a payment method</h2>
                        <div class="d-grid gap-2 mb-4" role="radiogroup" aria-label="Payment method">
                            ${methods.map(([v, label, color, logo], i) => `<input type="radio" class="btn-check" name="payMethod" id="pm_${v}" value="${v}" ${i === 0 ? 'checked' : ''}>
                            <label class="pay-option" for="pm_${v}"><span class="pay-logo" style="background:${color}">${logo}</span><span class="fw-semibold">${label}</span><i class="bi bi-check-circle-fill ms-auto text-crimson"></i></label>`).join('')}
                        </div>
                        <p class="small text-muted">On a real site you'd be sent to the provider's checkout here. In this simulation, pick the result:</p>
                        <div class="d-grid d-sm-flex gap-2">
                            <button type="button" class="btn btn-primary flex-fill" data-action="simulatePay" data-outcome="success" data-code="${b.code}"><i class="bi bi-check2-circle"></i> Simulate successful payment</button>
                            <button type="button" class="btn btn-outline-danger flex-fill" data-action="simulatePay" data-outcome="fail" data-code="${b.code}"><i class="bi bi-x-circle"></i> Simulate failed payment</button>
                        </div>
                        <div id="payResult"></div>
                    </div>
                    <div class="card p-4 mt-4"><h2 class="h6 mb-1"><i class="bi bi-diagram-3 text-crimson me-2"></i>Integration log</h2>
                        <p class="small text-muted">Messages passed between the modules for this payment.</p>
                        <ol class="int-log" id="intLog"><li class="text-muted border-0">Waiting for payment…</li></ol></div>
                </div>
                <div class="col-12 col-lg-5">
                    <div class="card p-4 sticky-lg-top sticky-offset"><h2 class="h5 mb-3">Order summary</h2>
                        <dl class="kv"><dt>Facility</dt><dd>${esc(f.name)}</dd><dt>Date</dt><dd>${esc(fmtDate(b.date))}</dd><dt>Time</dt><dd>${fmtRange(b.start, b.end)}</dd><dt>Code</dt><dd class="code">${esc(b.code)}</dd></dl>
                        <div class="mt-3">${priceLines(b, f)}</div>
                        <div class="total-row"><span class="fw-semibold">Amount due</span><span class="amount">${money(b.total)}</span></div>
                        <a class="btn btn-link px-0 mt-2" href="#bookings">Pay later</a>
                    </div>
                </div>
            </div></div></section>`,
        };
    },

    /* ---------- Profile ---------- */
    profile(r, user) {
        return {
            title: 'Profile',
            html: `${pageHead('Profile', `${user.role[0].toUpperCase() + user.role.slice(1)} account · ${user.email}`)}
            <section class="py-4 py-md-5"><div class="container"><div class="row g-4">
                <div class="col-12 col-lg-6"><div class="card p-4"><h2 class="h5 mb-3">Your details</h2>
                    <form data-form="profile" novalidate>
                        ${field({ name: 'name', label: 'Full name', value: user.name, attrs: 'required maxlength="80" autocomplete="name"' })}
                        ${field({ name: 'phone', label: 'Mobile number', type: 'tel', value: user.phone, attrs: 'required maxlength="13" inputmode="tel" autocomplete="tel"', help: 'e.g. 09171234567' })}
                        <div class="mb-3"><label class="form-label" for="pf_email">Email</label><input class="form-control" id="pf_email" value="${esc(user.email)}" disabled><div class="form-text">Email can't be changed.</div></div>
                        <button class="btn btn-primary" type="submit">Save changes</button>
                    </form></div></div>
                <div class="col-12 col-lg-6"><div class="card p-4"><h2 class="h5 mb-3">Change password</h2>
                    <form data-form="password" novalidate>
                        ${field({ name: 'current', label: 'Current password', type: 'password', attrs: 'required maxlength="64" autocomplete="current-password"' })}
                        ${field({ name: 'next', label: 'New password', type: 'password', attrs: 'required maxlength="64" autocomplete="new-password"', help: 'At least 8 characters, with letters and a number.' })}
                        ${field({ name: 'confirm', label: 'Confirm new password', type: 'password', attrs: 'required maxlength="64" autocomplete="new-password"' })}
                        <button class="btn btn-primary" type="submit">Update password</button>
                    </form></div></div>
            </div></div></section>`,
        };
    },
});
