/* =====================================================================
   views-admin.js: Admin panel
   Dashboard · Facilities · Reservations · Payments & sales · Inventory ·
   Accounting (journal, ledger, trial balance, income statement,
   balance sheet, expenses) · Users · Audit log
   ===================================================================== */
'use strict';

const ADMIN_MENU = [
    ['dashboard', 'Dashboard', 'bi-speedometer2'], ['facilities', 'Facilities', 'bi-building'], ['bookings', 'Reservations', 'bi-calendar-check'],
    ['payments', 'Payments & sales', 'bi-credit-card'], ['inventory', 'Inventory', 'bi-box-seam'], ['accounting', 'Accounting', 'bi-journal-text'],
    ['users', 'Users', 'bi-people'], ['audit', 'Audit log', 'bi-clock-history'],
];
function adminNav(active) {
    return `<nav class="nav flex-column admin-nav gap-1" aria-label="Admin">${ADMIN_MENU.map(([k, label, icon]) =>
        `<a class="nav-link ${k === active ? 'active' : ''}" href="#admin/${k}" ${k === active ? 'aria-current="page"' : ''}><i class="bi ${icon}" aria-hidden="true"></i>${label}</a>`).join('')}
        <hr><a class="nav-link" href="#checkin"><i class="bi bi-qr-code-scan" aria-hidden="true"></i>Front desk</a><a class="nav-link" href="#pos"><i class="bi bi-cart3" aria-hidden="true"></i>Point of sale</a></nav>`;
}
function adminLayout(active, content) {
    $('#adminMenuBody').innerHTML = adminNav(active);
    const label = ADMIN_MENU.find(m => m[0] === active)[1];
    return `<section class="py-4"><div class="container-xl"><div class="row g-4">
        <aside class="col-lg-3 col-xl-2 d-none d-lg-block"><div class="card p-2 sticky-top sticky-offset">${adminNav(active)}</div></aside>
        <div class="col-12 col-lg-9 col-xl-10">
            <div class="d-flex align-items-center gap-2 mb-3">
                <button class="btn btn-light d-lg-none" type="button" data-bs-toggle="offcanvas" data-bs-target="#adminMenu" aria-controls="adminMenu"><i class="bi bi-list"></i> Menu</button>
                <h1 class="h3 mb-0">${esc(label)}</h1></div>
            ${content}
        </div></div></div></section>`;
}
const validDate = s => isValidDateStr(s || '') ? s : '';
const signedQty = q => q > 0 ? `<span class="amount-pos">+${q}</span>` : `<span class="amount-neg">${q}</span>`;

Views.admin = function (r, user) {
    const sub = r.param || 'dashboard';
    if (!AdminViews[sub]) return Views.notFound();
    const out = AdminViews[sub](r, user);
    return { title: `Admin · ${ADMIN_MENU.find(m => m[0] === sub)[1]}`, html: adminLayout(sub, out.html), after: out.after };
};

/* ---------- Form bodies for the shared form dialog ---------- */
function facilityFormBody(f) {
    const v = f || { id: '', name: '', type: '', rate: '', capacity: '', description: '', outdoor: false, active: true, hours: { weekday: [6, 22], weekend: [7, 21] } };
    return `<input type="hidden" name="id" value="${v.id}"><div class="row g-2">
        <div class="col-12 col-md-7">${field({ name: 'name', label: 'Name', value: v.name, attrs: 'maxlength="60" required' })}</div>
        <div class="col-12 col-md-5">${field({ name: 'type', label: 'Sport / type', value: v.type, attrs: 'maxlength="30" required list="typeList"' })}
            <datalist id="typeList">${Object.keys(TYPE_ICONS).map(t => `<option>${t}</option>`).join('')}</datalist></div>
        <div class="col-6">${field({ name: 'rate', label: 'Hourly rate (₱)', type: 'number', value: v.rate, attrs: 'min="1" max="100000" step="0.01" inputmode="decimal" required' })}</div>
        <div class="col-6">${field({ name: 'capacity', label: 'Capacity', type: 'number', value: v.capacity, attrs: 'min="1" max="500" inputmode="numeric" required' })}</div>
        <div class="col-6 col-md-3">${field({ name: 'wkOpen', label: 'Weekday open', type: 'number', value: v.hours.weekday[0], attrs: 'min="0" max="23" inputmode="numeric"' })}</div>
        <div class="col-6 col-md-3">${field({ name: 'wkClose', label: 'Weekday close', type: 'number', value: v.hours.weekday[1], attrs: 'min="1" max="24" inputmode="numeric"' })}</div>
        <div class="col-6 col-md-3">${field({ name: 'weOpen', label: 'Weekend open', type: 'number', value: v.hours.weekend[0], attrs: 'min="0" max="23" inputmode="numeric"' })}</div>
        <div class="col-6 col-md-3">${field({ name: 'weClose', label: 'Weekend close', type: 'number', value: v.hours.weekend[1], attrs: 'min="1" max="24" inputmode="numeric"' })}</div>
        <div class="col-12 form-text mt-0 mb-2">Hours use the 24-hour clock, e.g. 6 = 6 AM, 22 = 10 PM.</div>
        <div class="col-12 mb-3"><label class="form-label" for="ff_desc">Description</label><textarea class="form-control" id="ff_desc" name="description" rows="3" maxlength="300">${esc(v.description)}</textarea><div class="invalid-feedback" data-for="description"></div></div>
        <div class="col-6"><div class="form-check"><input class="form-check-input" type="checkbox" id="ff_out" name="outdoor" ${v.outdoor ? 'checked' : ''}><label class="form-check-label" for="ff_out">Outdoor</label></div></div>
        <div class="col-6"><div class="form-check"><input class="form-check-input" type="checkbox" id="ff_act" name="active" ${v.active ? 'checked' : ''}><label class="form-check-label" for="ff_act">Active (bookable)</label></div></div>
    </div>`;
}
function itemFormBody(i) {
    const v = i || { id: '', sku: '', name: '', category: 'retail', unit: 'pcs', price: '', unitCost: '', reorderLevel: 5, sports: [], active: true };
    const types = [...new Set(Store.data.facilities.map(f => f.type))];
    return `<input type="hidden" name="id" value="${v.id}"><div class="row g-2">
        <div class="col-12 col-md-8">${field({ name: 'name', label: 'Item name', value: v.name, attrs: 'maxlength="60" required' })}</div>
        <div class="col-12 col-md-4">${field({ name: 'sku', label: 'SKU', value: v.sku, attrs: 'maxlength="20" required style="text-transform:uppercase" placeholder="RET-XXXX"' })}</div>
        <div class="col-6">${i ? `<div class="mb-3"><label class="form-label">Category</label><input class="form-control" value="${esc(ITEM_CATEGORIES[v.category])}" disabled></div>`
            : selectField({ name: 'category', label: 'Category', value: v.category, options: Object.entries(ITEM_CATEGORIES) })}</div>
        <div class="col-6">${field({ name: 'unit', label: 'Unit', value: v.unit, attrs: 'maxlength="15" required placeholder="pcs, bottles…"' })}</div>
        <div class="col-6">${field({ name: 'price', label: 'Price (₱)', type: 'number', value: v.price, attrs: 'min="0" max="100000" step="0.01" inputmode="decimal" required', help: 'Selling price, or rental fee per session.' })}</div>
        <div class="col-6">${field({ name: 'reorderLevel', label: 'Reorder level', type: 'number', value: v.reorderLevel, attrs: 'min="0" max="10000" inputmode="numeric" required', help: 'Alert when stock falls to this.' })}</div>
        ${i ? `<div class="col-12 small text-muted mb-3">On hand: <strong>${v.qty} ${esc(v.unit)}</strong> · average cost ${money(v.unitCost)}. Use <em>Restock</em> or <em>Count</em> to change stock.</div>`
        : `<div class="col-4">${field({ name: 'openingQty', label: 'Opening qty', type: 'number', value: 0, attrs: 'min="0" max="10000" inputmode="numeric"' })}</div>
           <div class="col-4">${field({ name: 'unitCost', label: 'Unit cost (₱)', type: 'number', value: '', attrs: 'min="0" max="1000000" step="0.01" inputmode="decimal" required' })}</div>
           <div class="col-4">${selectField({ name: 'paidFrom', label: 'Paid from', options: Object.entries(PAID_FROM) })}</div>`}
        <div class="col-12 mb-3"><span class="form-label d-block">Rentable with <span class="small text-muted">(rental items only)</span></span>
            <div class="d-flex flex-wrap gap-3">${types.map((t, n) => `<div class="form-check"><input class="form-check-input" type="checkbox" name="sports" value="${esc(t)}" id="sp_${n}" ${(v.sports || []).includes(t) ? 'checked' : ''}><label class="form-check-label" for="sp_${n}">${esc(t)}</label></div>`).join('')}</div>
            <div class="form-text">Leave all unticked to offer it with every facility.</div></div>
        <div class="col-12"><div class="form-check"><input class="form-check-input" type="checkbox" id="it_act" name="active" ${v.active ? 'checked' : ''}><label class="form-check-label" for="it_act">Active</label></div></div>
    </div>`;
}
const restockFormBody = i => `<p class="mb-3"><strong>${esc(i.name)}</strong> <span class="text-muted">· on hand ${i.qty} ${esc(i.unit)} · avg. cost ${money(i.unitCost)}</span></p>
    <div class="row g-2"><div class="col-6">${field({ name: 'qty', label: 'Quantity received', type: 'number', attrs: 'min="1" max="10000" inputmode="numeric" required' })}</div>
    <div class="col-6">${field({ name: 'unitCost', label: 'Unit cost (₱)', type: 'number', value: i.unitCost, attrs: 'min="0" max="1000000" step="0.01" inputmode="decimal" required' })}</div>
    <div class="col-12">${selectField({ name: 'paidFrom', label: 'Paid from', options: Object.entries(PAID_FROM) })}</div>
    <div class="col-12">${field({ name: 'note', label: 'Note / supplier', attrs: 'maxlength="80"' })}</div></div>
    <p class="small text-muted mb-0">Posts: Dr ${i.category === 'rental' ? 'Rental Equipment' : 'Merchandise Inventory'} / Cr the account paid from.</p>`;
const adjustFormBody = i => `<p class="mb-3"><strong>${esc(i.name)}</strong> <span class="text-muted">· system count ${i.qty} ${esc(i.unit)}</span></p>
    <div class="row g-2"><div class="col-6">${field({ name: 'counted', label: 'Counted quantity', type: 'number', value: i.qty, attrs: 'min="0" max="100000" inputmode="numeric" required' })}</div>
    <div class="col-6">${selectField({ name: 'reason', label: 'Reason', options: ADJUST_REASONS.map(x => [x, x]) })}</div>
    <div class="col-12">${field({ name: 'note', label: 'Note', attrs: 'maxlength="80"' })}</div></div>
    <p class="small text-muted mb-0">Differences are valued at average cost and posted to Inventory Shrinkage.</p>`;
const expenseFormBody = () => `<div class="row g-2">
    <div class="col-6">${field({ name: 'date', label: 'Date', type: 'date', value: todayStr(), attrs: `max="${todayStr()}" required` })}</div>
    <div class="col-6">${field({ name: 'amount', label: 'Amount (₱)', type: 'number', attrs: 'min="1" max="10000000" step="0.01" inputmode="decimal" required' })}</div>
    <div class="col-12 col-md-6">${selectField({ name: 'account', label: 'Expense account', options: EXPENSE_ACCOUNTS.map(c => [c, `${c} · ${ACCOUNTS[c][0]}`]) })}</div>
    <div class="col-12 col-md-6">${selectField({ name: 'paidFrom', label: 'Paid from', options: Object.entries(PAID_FROM) })}</div>
    <div class="col-12">${field({ name: 'description', label: 'Description', attrs: 'maxlength="100" required placeholder="e.g. Electricity bill for May"' })}</div></div>`;

/* ---------- Accounting helpers ---------- */
const ACCT_TABS = [['journal', 'Journal', 'bi-journal-text'], ['ledger', 'General ledger', 'bi-book'], ['trial', 'Trial balance', 'bi-list-check'],
    ['income', 'Income statement', 'bi-graph-up'], ['balance', 'Balance sheet', 'bi-bank'], ['expenses', 'Expenses', 'bi-receipt']];
function jeCard(e) {
    return `<div class="card je"><div class="d-flex flex-wrap justify-content-between gap-2">
        <div class="d-flex flex-wrap gap-2 align-items-center"><span class="code fw-semibold">${esc(e.no)}</span><span class="badge text-bg-light border">${esc(JOURNAL_SOURCES[e.source] || e.source)}</span><span class="small text-muted">${esc(fmtShort(e.date))}</span></div>
        <span class="small text-muted code">${esc(e.ref)}</span></div>
        <div class="small mt-1">${esc(e.description)}</div>
        <div class="table-responsive"><table class="table table-sm je-lines mb-0"><thead><tr><th>Account</th><th class="text-end">Debit</th><th class="text-end">Credit</th></tr></thead>
        <tbody>${e.lines.map(l => `<tr><td class="${l.credit ? 'cr' : ''}">${esc(l.account)} ${esc(AccountingService.name(l.account))}</td><td class="text-end">${l.debit ? money(l.debit) : ''}</td><td class="text-end">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
}
function periodForm(tab, { from, to, acct, source, single }) {
    return `<form class="card p-3 mb-3" data-form="acctPeriod" novalidate><input type="hidden" name="tab" value="${tab}"><div class="row g-2 align-items-end">
        ${acct !== undefined ? `<div class="col-12 col-md-4"><label class="form-label small" for="ap_acct">Account</label><select class="form-select" id="ap_acct" name="acct">${Object.entries(ACCOUNTS).map(([c, [n]]) => `<option value="${c}" ${c === acct ? 'selected' : ''}>${c} · ${esc(n)}</option>`).join('')}</select></div>` : ''}
        ${source !== undefined ? `<div class="col-12 col-md-3"><label class="form-label small" for="ap_src">Source</label><select class="form-select" id="ap_src" name="source"><option value="">All</option>${Object.entries(JOURNAL_SOURCES).map(([k, l]) => `<option value="${k}" ${k === source ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
        ${single ? '' : `<div class="col-6 col-md"><label class="form-label small" for="ap_from">From</label><input class="form-control" type="date" id="ap_from" name="from" value="${from || ''}"></div>`}
        <div class="col-6 col-md"><label class="form-label small" for="ap_to">${single ? 'As of' : 'To'}</label><input class="form-control" type="date" id="ap_to" name="to" value="${to || ''}"></div>
        <div class="col-12 col-md-auto"><button class="btn btn-primary w-100" type="submit">Apply</button></div></div></form>`;
}
const stLine = (label, amount, cls = '') => `<div class="line ${cls}"><span>${label}</span><span>${money(amount)}</span></div>`;

const AdminViews = {

    /* ---------- Dashboard ---------- */
    dashboard() {
        const D = Store.data, today = todayStr(), ms = monthStart(today);
        const is = AccountingService.incomeStatement(ms, today);
        const low = InventoryService.lowStock();
        return {
            html: `<div class="row g-3 mb-4">
                <div class="col-6 col-xl-3">${statCard('bi-calendar-day', D.bookings.filter(b => b.date === today && b.status !== 'cancelled').length, 'Reservations today')}</div>
                <div class="col-6 col-xl-3">${statCard('bi-cash-stack', money(is.totalRevenue), 'Revenue this month')}</div>
                <div class="col-6 col-xl-3">${statCard(is.net >= 0 ? 'bi-graph-up-arrow' : 'bi-graph-down-arrow', money(is.net), 'Net income this month')}</div>
                <div class="col-6 col-xl-3">${statCard('bi-exclamation-triangle', low.length, 'Low-stock items')}</div>
            </div>
            <div class="row g-4">
                <div class="col-12 col-xl-7"><div class="card p-4 h-100"><h2 class="h6">Reservations per day (last 14 days)</h2><div class="chart-box"><canvas id="chBookings" role="img" aria-label="Reservations per day chart"></canvas></div></div></div>
                <div class="col-12 col-xl-5"><div class="card p-4 h-100"><h2 class="h6">Revenue mix this month</h2><div class="chart-box"><canvas id="chMix" role="img" aria-label="Revenue mix chart"></canvas></div></div></div>
                <div class="col-12 col-xl-7"><div class="card p-4 h-100"><h2 class="h6">Court revenue per facility (all time)</h2><div class="chart-box"><canvas id="chRevenue" role="img" aria-label="Revenue per facility chart"></canvas></div></div></div>
                <div class="col-12 col-xl-5"><div class="card p-4 h-100"><h2 class="h6 mb-3"><i class="bi bi-box-seam text-crimson me-1"></i>Low stock</h2>
                    ${low.length ? `<ul class="list-unstyled mb-0">${low.map(i => `<li class="d-flex justify-content-between gap-2 py-2 border-bottom small"><span>${esc(i.name)}</span><span class="text-danger fw-semibold text-nowrap">${i.qty} ${esc(i.unit)} (min ${i.reorderLevel})</span></li>`).join('')}</ul>`
                    : '<p class="text-muted small mb-0">All items are above their reorder level.</p>'}
                    <a class="btn btn-link px-0 mt-2" href="#admin/inventory">Go to inventory <i class="bi bi-arrow-right"></i></a></div></div>
                <div class="col-12"><div class="card p-4"><h2 class="h6 mb-3">Recent activity</h2>
                    <ul class="list-unstyled mb-0">${D.audit.slice(-6).reverse().map(a => `<li class="d-flex flex-column flex-sm-row justify-content-between gap-1 gap-sm-3 py-2 border-bottom small"><span><span class="badge text-bg-light border me-2">${esc(a.action)}</span>${esc(a.details)}</span><span class="text-muted text-nowrap">${esc(fmtDateTime(a.at))}</span></li>`).join('')}</ul>
                    <a class="btn btn-link px-0 mt-2" href="#admin/audit">Full audit log <i class="bi bi-arrow-right"></i></a></div></div>
            </div>`,
            after() {
                if (!window.Chart) { $$('.chart-box').forEach(el => { el.innerHTML = '<p class="text-muted small">Charts need an internet connection (Chart.js CDN).</p>'; }); return; }
                Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
                const anim = reduceMotion ? false : { duration: 500 };
                const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
                Charts.list.push(new Chart($('#chBookings'), {
                    type: 'bar',
                    data: { labels: days.map(d => fmtDate(d, { month: 'short', day: 'numeric' })), datasets: [{ label: 'Reservations', data: days.map(d => D.bookings.filter(b => b.date === d && b.status !== 'cancelled').length), backgroundColor: days.map(d => d === today ? '#A50F2D' : '#DC143C'), borderRadius: 6 }] },
                    options: { responsive: true, maintainAspectRatio: false, animation: anim, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } } },
                }));
                const mix = is.revenue;
                Charts.list.push(new Chart($('#chMix'), {
                    type: 'doughnut',
                    data: { labels: mix.map(m => m.name), datasets: [{ data: mix.map(m => m.amount), backgroundColor: ['#DC143C', '#1E1E1E', '#9AA0A6'], borderWidth: 0 }] },
                    options: { responsive: true, maintainAspectRatio: false, animation: anim, cutout: '62%', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.label}: ${money(c.raw)}` } } } },
                }));
                const paid = D.payments.filter(p => p.status === 'paid');
                const facs = D.facilities;
                Charts.list.push(new Chart($('#chRevenue'), {
                    type: 'bar',
                    data: { labels: facs.map(f => f.name), datasets: [{ label: 'Court revenue', data: facs.map(f => sum(paid.filter(p => { const b = Q.bookingById(p.bookingId); return b && b.facilityId === f.id; }), p => { const b = Q.bookingById(p.bookingId); return b.facilityAmount ?? p.amount; })), backgroundColor: '#1E1E1E', borderRadius: 6 }] },
                    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: anim, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => money(c.raw) } } },
                               scales: { x: { beginAtZero: true, ticks: { callback: v => '₱' + Number(v).toLocaleString() } }, y: { grid: { display: false } } } },
                }));
            },
        };
    },

    /* ---------- Facilities ---------- */
    facilities() {
        return {
            html: `<div class="d-flex justify-content-between align-items-center gap-2 mb-3"><p class="text-muted mb-0">Deactivated facilities can't be booked; existing reservations stay.</p>
                <button class="btn btn-primary flex-shrink-0" data-action="editFacility" data-id=""><i class="bi bi-plus-lg"></i> Add</button></div>
            ${table([
                { label: 'Facility', render: f => `<span class="fw-semibold">${esc(f.name)}</span><br><span class="small text-muted">${esc(f.type)} · ${f.outdoor ? 'Outdoor' : 'Indoor'}</span>` },
                { label: 'Rate', render: f => `${money(f.rate)}/hr` },
                { label: 'Capacity', render: f => Number(f.capacity) },
                { label: 'Hours', render: f => `<span class="small">Wkdy ${fmtRange(...f.hours.weekday)}<br>Wknd ${fmtRange(...f.hours.weekend)}</span>` },
                { label: 'Status', render: f => f.active ? '<span class="badge text-bg-success">Active</span>' : '<span class="badge text-bg-secondary">Inactive</span>' },
                { label: '', cls: 'td-actions', render: f => `<div class="d-flex gap-2 justify-content-end"><button class="btn btn-sm btn-outline-secondary" data-action="editFacility" data-id="${f.id}"><i class="bi bi-pencil"></i> Edit</button>
                    <button class="btn btn-sm ${f.active ? 'btn-outline-danger' : 'btn-outline-success'}" data-action="toggleFacility" data-id="${f.id}">${f.active ? 'Deactivate' : 'Activate'}</button></div>` },
            ], Store.data.facilities)}`,
        };
    },

    /* ---------- Reservations ---------- */
    bookings(r) {
        const status = Object.keys(STATUS).includes(r.query.get('status')) ? r.query.get('status') : '';
        const date = validDate(r.query.get('date'));
        const q = (r.query.get('q') || '').trim().slice(0, 60), ql = q.toLowerCase();
        const list = Store.data.bookings.filter(b => (!status || b.status === status) && (!date || b.date === date) &&
            (!ql || b.code.toLowerCase().includes(ql) || userName(b.userId).toLowerCase().includes(ql)))
            .sort((a, b) => bookingStart(b) - bookingStart(a));
        return {
            html: `<form class="card p-3 mb-3" data-form="adminBookingFilter" novalidate><div class="row g-2 align-items-end">
                <div class="col-12 col-md-4"><label class="form-label small" for="abq">Search</label><input class="form-control" id="abq" name="q" value="${esc(q)}" placeholder="Code or customer" maxlength="60"></div>
                <div class="col-6 col-md-3"><label class="form-label small" for="abs">Status</label><select class="form-select" id="abs" name="status"><option value="">All</option>${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${k === status ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
                <div class="col-6 col-md-3"><label class="form-label small" for="abd">Date</label><input class="form-control" type="date" id="abd" name="date" value="${date}"></div>
                <div class="col-12 col-md-2 d-flex gap-2"><button class="btn btn-primary flex-fill" type="submit">Filter</button>${status || date || q ? '<a class="btn btn-light" href="#admin/bookings" aria-label="Clear filters"><i class="bi bi-x-lg"></i></a>' : ''}</div>
            </div></form>
            <div class="d-flex justify-content-between align-items-center mb-2"><p class="small text-muted mb-0">${list.length} reservation${list.length === 1 ? '' : 's'}</p><a class="btn btn-sm btn-outline-primary" href="#walkin"><i class="bi bi-person-plus"></i> Walk-in</a></div>
            ${table([
                { label: 'Code', render: b => `<a class="code" href="#booking/${b.code}">${esc(b.code)}</a>${b.source === 'walkin' ? '<br><span class="badge text-bg-light border">Walk-in</span>' : ''}` },
                { label: 'Customer', render: b => esc(userName(b.userId)) },
                { label: 'Facility', render: b => esc((Q.facility(b.facilityId) || {}).name || '') + (b.addons && b.addons.length ? `<br><span class="small text-muted"><i class="bi bi-bag"></i> ${esc(addonsText(b))}</span>` : '') },
                { label: 'When', render: b => `${esc(fmtShort(b.date))}<br><span class="small text-muted">${fmtRange(b.start, b.end)}</span>` },
                { label: 'Total', render: b => money(b.total) },
                { label: 'Status', render: b => statusBadge(b.status) + (Q.checkin(b.id) ? ' <span class="badge text-bg-light border">In</span>' : '') },
                { label: '', cls: 'td-actions', render: b => `<div class="d-flex gap-2 justify-content-end flex-wrap">
                    ${b.status === 'pending' ? `<button class="btn btn-sm btn-outline-primary" data-action="collectCash" data-code="${b.code}"><i class="bi bi-cash"></i> Cash paid</button>` : ''}
                    ${['pending', 'confirmed'].includes(b.status) ? `<button class="btn btn-sm btn-outline-danger" data-action="cancelBooking" data-code="${b.code}">Cancel</button>` : ''}</div>` },
            ], list, 'No reservations match these filters.')}`,
        };
    },

    /* ---------- Payments & POS sales ---------- */
    payments(r) {
        const tab = r.query.get('tab') === 'sales' ? 'sales' : 'bookings';
        const P = Store.data.payments, S = Store.data.sales;
        const total = s => sum(P.filter(p => p.status === s), p => p.amount);
        return {
            html: `${tabNav('#admin/payments', [['bookings', 'Reservation payments', 'bi-credit-card'], ['sales', 'POS sales', 'bi-cart3']], tab)}
            ${tab === 'bookings' ? `<div class="row g-3 mb-3"><div class="col-6 col-md-4">${statCard('bi-check-circle', money(total('paid')), 'Paid')}</div>
                <div class="col-6 col-md-4">${statCard('bi-arrow-counterclockwise', money(total('refunded')), 'Refunded')}</div>
                <div class="col-12 col-md-4">${statCard('bi-hourglass', money(total('pending')), 'Pending')}</div></div>
            ${table([
                { label: 'Reference', render: p => `<span class="code small">${esc(p.ref)}</span>` },
                { label: 'Booking', render: p => { const b = Q.bookingById(p.bookingId); return b ? `<a class="code small" href="#booking/${b.code}">${esc(b.code)}</a>` : '—'; } },
                { label: 'Customer', render: p => { const b = Q.bookingById(p.bookingId); return esc(b ? userName(b.userId) : '—'); } },
                { label: 'Method', render: p => esc(PaymentGatewayMock.METHODS[p.method] || p.method) + `<br><span class="small text-muted">${p.channel === 'desk' ? 'Front desk' : 'Online'}</span>` },
                { label: 'Amount', render: p => money(p.amount) },
                { label: 'Status', render: p => payBadge(p.status) },
                { label: 'Paid at', render: p => `<span class="small">${esc(fmtDateTime(p.paidAt))}</span>` },
            ], P.slice().reverse())}`
            : `<div class="row g-3 mb-3"><div class="col-6 col-md-4">${statCard('bi-cart-check', S.length, 'Sales')}</div>
                <div class="col-6 col-md-4">${statCard('bi-cash-stack', money(sum(S, s => s.total)), 'Sales revenue')}</div>
                <div class="col-12 col-md-4">${statCard('bi-percent', money(sum(S, s => s.total - s.cost)), 'Gross profit')}</div></div>
            ${table([
                { label: 'Sale', render: s => `<span class="code small">${esc(s.code)}</span>` },
                { label: 'When', render: s => `<span class="small">${esc(fmtDateTime(s.at))}</span>` },
                { label: 'Items', render: s => `<span class="small">${esc(s.lines.map(l => `${l.qty}× ${l.name}`).join(', '))}</span>` },
                { label: 'Method', render: s => esc(PaymentGatewayMock.METHODS[s.method]) },
                { label: 'Total', render: s => money(s.total) },
                { label: 'Cost', render: s => `<span class="small text-muted">${money(s.cost)}</span>` },
                { label: 'Staff', render: s => `<span class="small">${esc(userName(s.staffId))}</span>` },
            ], S.slice().reverse(), 'No POS sales yet.')}`}`,
        };
    },

    /* ---------- Inventory ---------- */
    inventory(r) {
        const tab = r.query.get('tab') === 'moves' ? 'moves' : 'stock';
        const cat = ['rental', 'retail'].includes(r.query.get('cat')) ? r.query.get('cat') : '';
        const items = InventoryService.items().filter(i => !cat || i.category === cat);
        const nowH = new Date().getHours();
        const inUse = i => i.category === 'rental' ? InventoryService.reserved(i.id, todayStr(), nowH, nowH + 1) : 0;
        const head = `${tabNav('#admin/inventory', [['stock', 'Stock on hand', 'bi-box-seam'], ['moves', 'Stock movements', 'bi-arrow-left-right']], tab)}`;
        if (tab === 'moves') {
            const moves = Store.data.stockMoves.slice(-200).reverse();
            return { html: head + `<p class="small text-muted">Latest 200 movements, newest first.</p>` + table([
                { label: 'When', render: m => `<span class="small text-nowrap">${esc(fmtDateTime(m.at))}</span>` },
                { label: 'Item', render: m => esc((Q.item(m.itemId) || {}).name || '') },
                { label: 'Type', render: m => `<span class="badge ${(MOVE_TYPES[m.type] || [])[1] || 'text-bg-light'}">${esc((MOVE_TYPES[m.type] || [m.type])[0])}</span>` },
                { label: 'Qty', render: m => signedQty(m.qty) },
                { label: 'Balance', render: m => m.balance },
                { label: 'Unit cost', render: m => money(m.unitCost) },
                { label: 'Reference', render: m => `<span class="code small">${esc(m.ref)}</span>${m.note ? `<br><span class="small text-muted">${esc(m.note)}</span>` : ''}` },
                { label: 'By', render: m => `<span class="small">${esc(userName(m.userId))}</span>` },
            ], moves) };
        }
        return {
            html: head + `<div class="row g-3 mb-3">
                <div class="col-6 col-md-3">${statCard('bi-basket', money(InventoryService.value('retail')), 'Retail stock (cost)')}</div>
                <div class="col-6 col-md-3">${statCard('bi-dribbble', money(InventoryService.value('rental')), 'Rental equipment')}</div>
                <div class="col-6 col-md-3">${statCard('bi-exclamation-triangle', InventoryService.lowStock().length, 'Low stock')}</div>
                <div class="col-6 col-md-3">${statCard('bi-tags', InventoryService.items().filter(i => i.active).length, 'Active items')}</div></div>
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div class="chip-row">${[['', 'All'], ['rental', 'Rental'], ['retail', 'Retail']].map(([k, l]) => `<a class="chip-filter ${k === cat ? 'active' : ''}" href="#admin/inventory${k ? '?cat=' + k : ''}">${l}</a>`).join('')}</div>
                <button class="btn btn-primary" data-action="editItem" data-id=""><i class="bi bi-plus-lg"></i> Add item</button></div>
            ${table([
                { label: 'Item', render: i => `<span class="fw-semibold">${esc(i.name)}</span><br><span class="small text-muted code">${esc(i.sku)}</span> <span class="badge text-bg-light border">${esc(ITEM_CATEGORIES[i.category])}</span>` },
                { label: 'On hand', render: i => `<span class="fw-semibold ${InventoryService.isLow(i) ? 'text-danger' : ''}">${i.qty}</span> ${esc(i.unit)}${i.category === 'rental' ? `<br><span class="small text-muted">${inUse(i)} in use now</span>` : ''}` },
                { label: 'Reorder at', render: i => i.reorderLevel },
                { label: 'Avg. cost', render: i => money(i.unitCost) },
                { label: 'Price', render: i => money(i.price) + (i.category === 'rental' ? '<br><span class="small text-muted">per session</span>' : '') },
                { label: 'Value', render: i => money(i.qty * i.unitCost) },
                { label: 'Status', render: i => !i.active ? '<span class="badge text-bg-secondary">Inactive</span>' : InventoryService.isLow(i) ? '<span class="badge text-bg-danger">Low</span>' : '<span class="badge text-bg-success">OK</span>' },
                { label: '', cls: 'td-actions', render: i => `<div class="d-flex gap-2 justify-content-end flex-wrap">
                    <button class="btn btn-sm btn-primary" data-action="restockItem" data-id="${i.id}"><i class="bi bi-plus-circle"></i> Restock</button>
                    <button class="btn btn-sm btn-outline-secondary" data-action="adjustItem" data-id="${i.id}"><i class="bi bi-clipboard-check"></i> Count</button>
                    <button class="btn btn-sm btn-outline-secondary" data-action="editItem" data-id="${i.id}" aria-label="Edit ${esc(i.name)}"><i class="bi bi-pencil"></i></button></div>` },
            ], items, 'No items yet.', i => InventoryService.isLow(i) ? 'row-low' : '')}`,
        };
    },

    /* ---------- Accounting ---------- */
    accounting(r) {
        const q = r.query, today = todayStr();
        const tab = ACCT_TABS.some(t => t[0] === q.get('tab')) ? q.get('tab') : 'journal';
        const nav = tabNav('#admin/accounting', ACCT_TABS, tab);
        const tb = AccountingService.trialBalance(today);
        const badge = `<span class="badge ${tb.balanced ? 'text-bg-success' : 'text-bg-danger'}"><i class="bi ${tb.balanced ? 'bi-check2-all' : 'bi-exclamation-triangle'}"></i> Ledger ${tb.balanced ? 'balanced' : 'NOT balanced'}</span>`;
        const head = nav + `<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">${badge}<span class="small text-muted">Total debits ${money(tb.debit)} · Total credits ${money(tb.credit)}</span></div>`;

        if (tab === 'journal') {
            const from = validDate(q.get('from')), to = validDate(q.get('to')), source = JOURNAL_SOURCES[q.get('source')] ? q.get('source') : '';
            const list = AccountingService.entries(from, to).filter(e => !source || e.source === source).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
            return { html: head + periodForm('journal', { from, to, source }) + `<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <span class="small text-muted">${list.length} entr${list.length === 1 ? 'y' : 'ies'}${list.length > 100 ? ' (showing latest 100)' : ''} · ${Store.data.journal.filter(e => !e.exportedAt).length} not yet exported</span>
                <button class="btn btn-outline-primary" data-action="exportJournal" data-from="${from}" data-to="${to}"><i class="bi bi-download"></i> Export CSV</button></div>
                <div class="d-grid gap-3">${list.slice(0, 100).map(jeCard).join('') || emptyState('bi-journal', 'No entries for this filter.')}</div>` };
        }
        if (tab === 'ledger') {
            const acct = ACCOUNTS[q.get('acct')] ? q.get('acct') : '1000';
            const from = validDate(q.get('from')), to = validDate(q.get('to'));
            const L = AccountingService.ledger(acct, from, to);
            return { html: head + periodForm('ledger', { from, to, acct }) + `<div class="row g-3 mb-3">
                <div class="col-6">${statCard('bi-door-open', money(L.opening), 'Opening balance')}</div><div class="col-6">${statCard('bi-door-closed', money(L.closing), 'Closing balance')}</div></div>
                <p class="small text-muted">${esc(acct)} · ${esc(AccountingService.name(acct))} (${AccountingService.debitNormal(acct) ? 'debit' : 'credit'}-normal ${esc(AccountingService.type(acct))} account)</p>` + table([
                { label: 'Date', render: x => esc(fmtShort(x.entry.date)) },
                { label: 'Entry', render: x => `<span class="code small">${esc(x.entry.no)}</span>` },
                { label: 'Description', render: x => `<span class="small">${esc(x.entry.description)}</span>` },
                { label: 'Debit', render: x => x.debit ? money(x.debit) : '' },
                { label: 'Credit', render: x => x.credit ? money(x.credit) : '' },
                { label: 'Balance', render: x => `<span class="fw-semibold">${money(x.balance)}</span>` },
            ], L.rows, 'No postings to this account in the period.') };
        }
        if (tab === 'trial') {
            const to = validDate(q.get('to')) || today;
            const t = AccountingService.trialBalance(to);
            return { html: head + periodForm('trial', { to, single: true }) + `<div class="d-flex justify-content-end mb-2"><button class="btn btn-outline-primary" data-action="exportTrial" data-to="${to}"><i class="bi bi-download"></i> Export CSV</button></div>`
                + table([
                    { label: 'Code', render: x => esc(x.code) },
                    { label: 'Account', render: x => `<a href="#admin/accounting?tab=ledger&acct=${x.code}&to=${to}">${esc(x.name)}</a>` },
                    { label: 'Type', render: x => `<span class="text-capitalize small">${esc(x.type)}</span>` },
                    { label: 'Debit', render: x => x.debit ? money(x.debit) : '' },
                    { label: 'Credit', render: x => x.credit ? money(x.credit) : '' },
                ], t.rows) + `<div class="card p-3 mt-3 d-flex flex-row flex-wrap justify-content-between gap-2 fw-semibold"><span>Totals as of ${esc(fmtShort(to))}</span><span>Dr ${money(t.debit)} · Cr ${money(t.credit)} ${t.balanced ? '<i class="bi bi-check2-all text-success"></i>' : '<i class="bi bi-x-circle text-danger"></i>'}</span></div>` };
        }
        if (tab === 'income') {
            const from = validDate(q.get('from')) || monthStart(today), to = validDate(q.get('to')) || today;
            const s = AccountingService.incomeStatement(from, to);
            const lm = monthStart(addDays(monthStart(today), -1)), lmEnd = addDays(monthStart(today), -1);
            const presets = [['This month', monthStart(today), today], ['Last month', lm, lmEnd], ['This year', today.slice(0, 4) + '-01-01', today], ['All time', '2000-01-01', today]];
            return { html: head + `<div class="chip-row mb-3">${presets.map(([l, f, t]) => `<a class="chip-filter ${f === from && t === to ? 'active' : ''}" href="#admin/accounting?tab=income&from=${f}&to=${t}">${l}</a>`).join('')}</div>`
                + periodForm('income', { from, to }) + `<div class="card p-4 statement">
                <div class="d-flex flex-wrap justify-content-between gap-2"><h2 class="h5 mb-0">Income statement</h2><span class="small text-muted">${esc(fmtShort(from))} – ${esc(fmtShort(to))}</span></div>
                <h3>Revenue</h3>${s.revenue.map(x => stLine(esc(x.name), x.amount, 'sub')).join('') || '<div class="line sub text-muted">No revenue</div>'}${stLine('Total revenue', s.totalRevenue, 'total')}
                <h3>Expenses</h3>${s.expenses.map(x => stLine(esc(x.name), x.amount, 'sub')).join('') || '<div class="line sub text-muted">No expenses</div>'}${stLine('Total expenses', s.totalExpenses, 'total')}
                <div class="line total grand mt-3"><span>Net ${s.net >= 0 ? 'income' : 'loss'}</span><span class="${s.net >= 0 ? 'amount-pos' : 'amount-neg'}">${money(s.net)}</span></div>
                <p class="small text-muted mt-3 mb-0">Merchandise gross profit (sales − cost of goods sold): ${money(s.grossMerch)}</p></div>
                <div class="text-end mt-3"><button class="btn btn-outline-primary" data-action="exportIncome" data-from="${from}" data-to="${to}"><i class="bi bi-download"></i> Export CSV</button></div>` };
        }
        if (tab === 'balance') {
            const to = validDate(q.get('to')) || today;
            const s = AccountingService.balanceSheet(to);
            return { html: head + periodForm('balance', { to, single: true }) + `<div class="card p-4 statement">
                <div class="d-flex flex-wrap justify-content-between gap-2"><h2 class="h5 mb-0">Balance sheet</h2><span class="small text-muted">As of ${esc(fmtShort(to))}</span></div>
                <h3>Assets</h3>${s.assets.map(x => stLine(esc(x.name), x.amount, 'sub')).join('')}${stLine('Total assets', s.totalAssets, 'total')}
                <h3>Liabilities</h3>${s.liabilities.map(x => stLine(esc(x.name), x.amount, 'sub')).join('') || '<div class="line sub text-muted"><span>None</span><span>' + money(0) + '</span></div>'}
                <h3>Equity</h3>${s.equity.map(x => stLine(esc(x.name), x.amount, 'sub')).join('')}${stLine('Current earnings (net income to date)', s.earnings, 'sub')}
                ${stLine('Total liabilities + equity', s.totalLE, 'total')}
                <p class="small mt-3 mb-0 ${s.balanced ? 'text-success' : 'text-danger'}"><i class="bi ${s.balanced ? 'bi-check2-all' : 'bi-x-circle'}"></i> Assets ${s.balanced ? '=' : '≠'} Liabilities + Equity</p></div>` };
        }
        // expenses
        const exp = Store.data.journal.filter(e => e.source === 'expense').sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
        const month = exp.filter(e => e.date >= monthStart(today));
        const amt = e => sum(e.lines, l => l.debit);
        return { html: head + `<div class="row g-3 mb-3"><div class="col-6">${statCard('bi-receipt', money(sum(month, amt)), 'Expenses this month')}</div><div class="col-6">${statCard('bi-collection', exp.length, 'Expense entries')}</div></div>
            <div class="d-flex justify-content-end mb-3"><button class="btn btn-primary" data-action="newExpense"><i class="bi bi-plus-lg"></i> Record expense</button></div>` + table([
            { label: 'Date', render: e => esc(fmtShort(e.date)) },
            { label: 'Account', render: e => esc(AccountingService.name(e.lines.find(l => l.debit).account)) },
            { label: 'Description', render: e => `<span class="small">${esc(e.description)}</span>` },
            { label: 'Paid from', render: e => `<span class="small">${esc(AccountingService.name(e.lines.find(l => l.credit).account))}</span>` },
            { label: 'Amount', render: e => money(amt(e)) },
            { label: 'Entry', render: e => `<span class="code small">${esc(e.no)}</span>` },
        ], exp, 'No expenses recorded.') };
    },

    /* ---------- Users ---------- */
    users(r, me) {
        return {
            html: table([
                { label: 'Name', render: u => `<span class="fw-semibold">${esc(u.name)}</span>${u.id === me.id ? ' <span class="badge text-bg-light border">You</span>' : ''}${u.noLogin ? ' <span class="badge text-bg-light border">Desk only</span>' : ''}` },
                { label: 'Email', render: u => `<span class="small">${esc(u.email)}</span>` },
                { label: 'Phone', render: u => `<span class="small">${esc(u.phone)}</span>` },
                { label: 'Bookings', render: u => Store.data.bookings.filter(b => b.userId === u.id).length },
                { label: 'Joined', render: u => `<span class="small">${esc(fmtShort(toDateStr(new Date(u.createdAt))))}</span>` },
                { label: 'Role', render: u => u.id === me.id || u.noLogin ? `<span class="text-capitalize">${esc(u.role)}</span>`
                    : `<select class="form-select form-select-sm" style="min-width:120px" data-change="userRole" data-id="${u.id}" aria-label="Role for ${esc(u.name)}">${['customer', 'staff', 'admin'].map(x => `<option value="${x}" ${x === u.role ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select>` },
            ], Store.data.users),
        };
    },

    /* ---------- Audit log ---------- */
    audit() {
        return {
            html: `<p class="small text-muted">Latest 200 events, newest first.</p>` + table([
                { label: 'When', render: a => `<span class="small text-nowrap">${esc(fmtDateTime(a.at))}</span>` },
                { label: 'User', render: a => esc(userName(a.userId)) },
                { label: 'Action', render: a => `<span class="badge text-bg-light border">${esc(a.action)}</span>` },
                { label: 'Details', render: a => `<span class="small">${esc(a.details)}</span>` },
            ], Store.data.audit.slice(-200).reverse()),
        };
    },
};
