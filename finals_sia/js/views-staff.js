/* =====================================================================
   views-staff.js: Front desk (staff + admin)
   Check-in, Today's schedule, Walk-in reservation, Point of sale
   ===================================================================== */
'use strict';

const deskButtons = active => [['checkin', 'Check-in', 'bi-qr-code-scan'], ['walkin', 'Walk-in', 'bi-person-plus'], ['pos', 'POS', 'bi-cart3'], ['schedule', 'Schedule', 'bi-list-task']]
    .filter(([k]) => k !== active).map(([k, l, i]) => `<a class="btn btn-outline-primary" href="#${k}"><i class="bi ${i}"></i> ${l}</a>`).join('');

/** Result panel for the staff code lookup. */
function checkinResultHTML(code) {
    code = String(code).trim().toUpperCase();
    if (!V.code(code)) return '<div class="alert alert-danger small mb-0">Codes look like BK-7F3A9C2D (BK- plus 8 letters/numbers A–F, 0–9).</div>';
    const b = CheckinService.find(code);
    if (!b) return '<div class="alert alert-danger small mb-0"><i class="bi bi-x-circle"></i> No booking found with that code.</div>';
    const f = Q.facility(b.facilityId), u = Q.user(b.userId), problem = CheckinService.problem(b), ci = Q.checkin(b.id);
    return `<div class="border rounded-3 p-3 ${ci ? 'border-success' : ''}">
        <div class="d-flex justify-content-between gap-2 mb-2"><span class="code fw-semibold">${esc(b.code)}</span>${statusBadge(b.status)}</div>
        <dl class="kv small mb-3"><dt>Customer</dt><dd>${esc(u ? u.name : '')}</dd><dt>Facility</dt><dd>${esc(f ? f.name : '')}</dd><dt>When</dt><dd>${esc(fmtDate(b.date))}<br>${fmtRange(b.start, b.end)}</dd>
            ${b.addons && b.addons.length ? `<dt>Rentals</dt><dd>${esc(addonsText(b))}</dd>` : ''}</dl>
        ${problem ? `<div class="alert ${ci ? 'alert-success' : 'alert-warning'} small mb-2">${ci ? '<i class="bi bi-check2-circle"></i> ' : ''}${esc(problem)}</div>` : ''}
        ${!problem && b.addons && b.addons.length ? `<div class="alert alert-info small mb-2"><i class="bi bi-bag-check"></i> Hand out: <strong>${esc(addonsText(b))}</strong></div>` : ''}
        ${!problem ? `<button class="btn btn-primary w-100" data-action="doCheckin" data-code="${b.code}"><i class="bi bi-check2-circle"></i> Check in</button>` : ''}
        ${b.status === 'pending' && b.date === todayStr() ? `<button class="btn btn-outline-primary w-100" data-action="collectCash" data-code="${b.code}"><i class="bi bi-cash"></i> Collect cash ${money(b.total)}</button>` : ''}
    </div>`;
}

/** POS cart lives in memory while the POS page is open: { itemId: qty } */
const PosState = { cart: {}, method: 'cash', lastSale: null };

Object.assign(Views, {

    /* ---------- Check-in ---------- */
    checkin(r) {
        const code = (r.query.get('code') || '').toUpperCase();
        const today = todayStr();
        const arrivals = Store.data.bookings.filter(b => b.date === today && ['confirmed', 'pending', 'completed'].includes(b.status)).sort((a, b) => a.start - b.start);
        return {
            title: 'Check-in',
            html: `${pageHead('Front desk check-in', fmtDate(today), deskButtons('checkin'))}
            <section class="py-4 py-md-5"><div class="container"><div class="row g-4">
                <div class="col-12 col-lg-5"><div class="card p-4">
                    <h2 class="h5 mb-3"><i class="bi bi-qr-code-scan text-crimson me-2"></i>Look up a booking</h2>
                    <form data-form="checkinLookup" novalidate>
                        ${field({ name: 'code', label: 'Booking code', value: code, attrs: 'required maxlength="11" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="BK-XXXXXXXX" style="text-transform:uppercase;letter-spacing:.06em"', help: "Type the code under the customer's QR code." })}
                        <button class="btn btn-primary w-100" type="submit"><i class="bi bi-search"></i> Find booking</button>
                    </form>
                    <div id="checkinResult" class="mt-3">${code ? checkinResultHTML(code) : ''}</div>
                </div></div>
                <div class="col-12 col-lg-7"><h2 class="h5 mb-3">Today's arrivals (${arrivals.length})</h2>
                    ${table([
                        { label: 'Time', render: b => fmtRange(b.start, b.end) },
                        { label: 'Booking', render: b => `<a class="code" href="#booking/${b.code}">${esc(b.code)}</a><br><span class="small text-muted">${esc(userName(b.userId))}</span>` },
                        { label: 'Facility', render: b => esc((Q.facility(b.facilityId) || {}).name || '') + (b.addons && b.addons.length ? `<br><span class="small text-muted"><i class="bi bi-bag"></i> ${esc(addonsText(b))}</span>` : '') },
                        { label: 'Status', render: b => Q.checkin(b.id) ? '<span class="badge text-bg-dark"><i class="bi bi-check2"></i> Checked in</span>' : statusBadge(b.status) },
                        { label: '', cls: 'td-actions', render: b => Q.checkin(b.id) ? '' : b.status === 'pending'
                            ? `<button class="btn btn-sm btn-outline-primary" data-action="collectCash" data-code="${b.code}"><i class="bi bi-cash"></i> Cash</button>`
                            : `<button class="btn btn-sm btn-primary" data-action="doCheckin" data-code="${b.code}">Check in</button>` },
                    ], arrivals, 'No bookings today.')}
                </div>
            </div></div></section>`,
        };
    },

    /* ---------- Today's schedule ---------- */
    schedule() {
        const today = todayStr();
        const todays = Store.data.bookings.filter(b => b.date === today && b.status !== 'cancelled');
        const gearOut = sum(todays.filter(b => Q.checkin(b.id) && b.status === 'confirmed'), b => sum(b.addons || [], a => a.qty));
        return {
            title: "Today's schedule",
            html: `${pageHead("Today's schedule", fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), deskButtons('schedule'))}
            <section class="py-4 py-md-5"><div class="container">
                <div class="row g-3 mb-4">
                    <div class="col-6 col-md-3">${statCard('bi-calendar-check', todays.length, 'Bookings today')}</div>
                    <div class="col-6 col-md-3">${statCard('bi-person-check', todays.filter(b => Q.checkin(b.id)).length, 'Checked in')}</div>
                    <div class="col-6 col-md-3">${statCard('bi-hourglass', todays.filter(b => b.status === 'pending').length, 'Awaiting payment')}</div>
                    <div class="col-6 col-md-3">${statCard('bi-bag', gearOut, 'Rental items out')}</div>
                </div>
                <div class="row g-4">${Q.activeFacilities().map(f => {
                    const list = todays.filter(b => b.facilityId === f.id).sort((a, b) => a.start - b.start);
                    const { open, close } = BookingService.hoursFor(f, today);
                    return `<div class="col-12 col-md-6 col-xl-4"><div class="card p-4 h-100">
                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2"><h2 class="h6 mb-0">${esc(f.name)}</h2><span class="small text-muted text-nowrap">${fmtRange(open, close)}</span></div>
                        ${list.length ? `<ul class="list-unstyled mb-0">${list.map(b => { const ci = Q.checkin(b.id);
                            return `<li class="py-2 border-top d-flex justify-content-between align-items-center gap-2"><div><div class="fw-semibold small">${fmtRange(b.start, b.end)}</div>
                                <a class="small code" href="#booking/${b.code}">${esc(b.code)}</a> <span class="small text-muted">${esc(userName(b.userId))}</span>
                                ${b.addons && b.addons.length ? `<div class="small text-muted"><i class="bi bi-bag"></i> ${esc(addonsText(b))}</div>` : ''}</div>
                                ${ci ? '<span class="badge text-bg-dark">In</span>' : statusBadge(b.status)}</li>`; }).join('')}</ul>`
                        : '<p class="small text-muted mb-0">No bookings. All slots are free.</p>'}</div></div>`; }).join('')}</div>
            </div></section>`,
        };
    },

    /* ---------- Walk-in reservation ---------- */
    walkin(r) {
        if (!Q.activeFacilities().length) return { title: 'Walk-in', html: pageHead('Walk-in reservation') + `<div class="container py-5">${emptyState('bi-building', 'No facilities are open for booking.')}</div>` };
        Picker.setup('walkin', r);
        return { title: 'Walk-in reservation', html: pageHead('Walk-in reservation', 'Book a slot for a customer at the counter and take payment right away.', deskButtons('walkin'))
            + `<section class="py-4 py-md-5"><div class="container">${Picker.html()}</div></section>`, after: () => Picker.after() };
    },

    /* ---------- Point of sale ---------- */
    pos() {
        const items = InventoryService.items().filter(i => i.active && i.category === 'retail');
        Object.keys(PosState.cart).forEach(id => { const it = Q.item(Number(id)); if (!it || !it.active || it.category !== 'retail') delete PosState.cart[id]; });
        const todaySales = Store.data.sales.filter(s => toDateStr(new Date(s.at)) === todayStr()).slice().reverse();
        return {
            title: 'Point of sale',
            html: `${pageHead('Point of sale', 'Sell drinks and gear at the front desk. Stock and accounting update automatically.', deskButtons('pos'))}
            <section class="py-4 py-md-5"><div class="container"><div class="row g-4">
                <div class="col-12 col-lg-7">
                    <div class="row g-3">${items.map(i => `<div class="col-6 col-md-4"><div class="card pos-item ${InventoryService.isLow(i) ? 'row-low' : ''}">
                        <span class="name">${esc(i.name)}</span><span class="price">${money(i.price)}</span>
                        <span class="small ${i.qty ? (InventoryService.isLow(i) ? 'text-danger fw-semibold' : 'text-muted') : 'text-danger fw-semibold'}">${i.qty ? `${i.qty} ${esc(i.unit)} in stock${InventoryService.isLow(i) ? ' · low' : ''}` : 'Out of stock'}</span>
                        <button class="btn btn-sm btn-outline-primary mt-2" data-action="posAdd" data-id="${i.id}" ${i.qty ? '' : 'disabled'}><i class="bi bi-plus-lg"></i> Add</button></div></div>`).join('') || '<div class="col-12">' + emptyState('bi-box', 'No retail items. Add some in Admin → Inventory.') + '</div>'}</div>
                </div>
                <div class="col-12 col-lg-5"><div class="card p-4 sticky-lg-top sticky-offset" id="posCart"></div></div>
            </div>
            <h2 class="h5 mt-5 mb-3">Today's sales (${todaySales.length})</h2>
            ${table([
                { label: 'Sale', render: s => `<span class="code">${esc(s.code)}</span>` },
                { label: 'Time', render: s => esc(new Date(s.at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })) },
                { label: 'Items', render: s => `<span class="small">${esc(s.lines.map(l => `${l.qty}× ${l.name}`).join(', '))}</span>` },
                { label: 'Paid', render: s => esc(PaymentGatewayMock.METHODS[s.method]) },
                { label: 'Total', render: s => money(s.total) },
            ], todaySales, 'No sales yet today.')}
            </div></section>`,
            after() { paintCart(); },
        };
    },
});

/** Draw the POS cart (and the receipt after a sale). */
function paintCart() {
    const el = $('#posCart');
    if (!el) return;
    const lines = Object.entries(PosState.cart).map(([id, qty]) => ({ item: Q.item(Number(id)), qty })).filter(l => l.item && l.qty > 0);
    const total = sum(lines, l => l.item.price * l.qty);
    const receipt = PosState.lastSale ? `<div class="receipt mb-3"><div class="d-flex justify-content-between"><strong>Receipt ${esc(PosState.lastSale.code)}</strong><span>${esc(PaymentGatewayMock.METHODS[PosState.lastSale.method])}</span></div>
        <ul class="line-items mt-2">${PosState.lastSale.lines.map(l => `<li><span>${l.qty}× ${esc(l.name)}</span><span>${money(l.amount)}</span></li>`).join('')}</ul>
        <div class="d-flex justify-content-between fw-bold border-top pt-2"><span>Total</span><span>${money(PosState.lastSale.total)}</span></div></div>` : '';
    el.innerHTML = `${receipt}<h2 class="h5 mb-2"><i class="bi bi-cart3 text-crimson me-2"></i>Cart</h2>
        ${lines.length ? lines.map(({ item, qty }) => `<div class="cart-line"><div class="flex-grow-1 small"><div class="fw-semibold">${esc(item.name)}</div><div class="text-muted">${money(item.price)} each</div></div>
            <div class="stepper" role="group" aria-label="${esc(item.name)} quantity"><button type="button" data-action="posQty" data-id="${item.id}" data-delta="-1" aria-label="One less">−</button><span class="q">${qty}</span>
            <button type="button" data-action="posQty" data-id="${item.id}" data-delta="1" ${qty >= item.qty ? 'disabled' : ''} aria-label="One more">+</button></div></div>`).join('')
        : '<p class="text-muted small">Tap <strong>Add</strong> on an item to start a sale.</p>'}
        <div class="total-row"><span class="fw-semibold">Total</span><span class="amount">${money(total)}</span></div>
        <label class="form-label small fw-semibold mt-3" for="posMethod">Payment</label>
        <select class="form-select mb-2" id="posMethod" data-change="posMethod">${['cash', 'gcash', 'maya', 'card'].map(m => `<option value="${m}" ${m === PosState.method ? 'selected' : ''}>${PaymentGatewayMock.METHODS[m]}</option>`).join('')}</select>
        <label class="form-label small fw-semibold" for="posCustomer">Customer name <span class="text-muted fw-normal">(optional)</span></label>
        <input class="form-control mb-3" id="posCustomer" maxlength="60" autocomplete="off">
        <button class="btn btn-primary w-100" data-action="posCheckout" ${lines.length ? '' : 'disabled'}><i class="bi bi-check2-circle"></i> Complete sale</button>
        ${lines.length ? '<button class="btn btn-link w-100" data-action="posClear">Clear cart</button>' : ''}`;
}
