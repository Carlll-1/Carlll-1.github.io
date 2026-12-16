/* =====================================================================
   app.js: event handlers + start-up
   One delegated listener each for clicks (data-action), form submits
   (data-form) and changes (data-change).
   ===================================================================== */
'use strict';

const isStaff = u => u && STAFF.includes(u.role);
const isAdmin = u => u && u.role === 'admin';

const Actions = {
    /* ---------- Session ---------- */
    async logout() { Auth.logout(); toast('You are logged out.', 'info'); Router.go('#home'); },
    async demoLogin(el) {
        await withSpinner(el, 'Logging in…', async () => {
            const u = await Auth.login(el.dataset.email, 'Demo@1234');
            if (!u) { toast('Demo account not found. Try "Reset demo data" in the footer.', 'danger'); return; }
            toast(`Logged in as ${u.name} (${u.role}).`);
            const dest = Router.afterLogin || homeFor(u); Router.afterLogin = null; Router.go(dest);
        });
    },
    async resetDemo(el) {
        if (!await confirmDialog({ title: 'Reset demo data?', message: 'This deletes every booking, sale, journal entry and change saved in this browser and restores the original sample data.', confirmText: 'Reset', danger: true })) return;
        await withSpinner(el, 'Resetting…', async () => {
            Safe.remove(CONFIG.storageKey); Safe.remove(CONFIG.sessionKey);
            PosState.cart = {}; PosState.lastSale = null;
            await seedData();
            toast('Demo data restored.');
            Router.go('#home');
        });
    },

    /* ---------- Slot picker (availability / book / walk-in) ---------- */
    pkDay(el) { Picker.setDate(el.dataset.date); },
    pkWeek(el) { Picker.setDate(addDays(Picker.s.date, 7 * Number(el.dataset.dir))); },
    pkSlot(el) { Picker.tap(Number(el.dataset.hour)); },
    pkClear() { Picker.s.sel = null; Picker.s.addons = {}; Picker.paintGrid(); Picker.paintSide(); },
    pkReview() { const el = $('#pkSummary'); if (el) el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }); },
    pkAddon(el) {
        const s = Picker.s;
        if (!s || !s.sel) return;
        const id = Number(el.dataset.id);
        s.addons[id] = Math.max(0, (s.addons[id] || 0) + Number(el.dataset.delta));
        Picker.paintSide();   // rentalOptions() clamps to what is free
        const again = $(`[data-action="pkAddon"][data-id="${id}"][data-delta="${el.dataset.delta}"]`);
        if (again && !again.disabled) again.focus();
    },
    async pkConfirm(el) {
        const user = Auth.user(), s = Picker.s;
        if (!user || !s || !s.sel) return;
        const input = { facilityId: s.fid, date: s.date, start: s.sel.start, end: s.sel.end, addons: Picker.addonList() };

        if (s.mode === 'book') {
            if (user.role !== 'customer') return;
            await withSpinner(el, 'Holding your slot…', async () => {
                await sleep(350);
                try {
                    const b = BookingService.create(user, input);
                    toast(`Slot held: ${b.code}. Complete payment to confirm.`);
                    Router.go(`#pay/${b.code}`);
                } catch (e) { toast(e.message, 'danger'); s.sel = null; Picker.paintGrid(); Picker.paintSide(); }
            });
            return;
        }
        if (s.mode === 'walkin') {
            if (!isStaff(user)) return;
            const customer = Q.user(Number(s.customerId));
            if (!customer || customer.role !== 'customer') { toast('Choose the customer.', 'warning'); return; }
            const f = Picker.facility(), priced = InventoryService.priceAddons(input.addons, f, input.date, input.start, input.end);
            const total = round2(f.rate * (input.end - input.start) + priced.total);
            if (!await confirmDialog({ title: 'Book and take payment?', message: `${customer.name}: ${f.name}, ${fmtDate(input.date)} ${fmtRange(input.start, input.end)}. Collect ${money(total)} by ${PaymentGatewayMock.METHODS[s.payMethod]}.`, confirmText: 'Payment received' })) return;
            await withSpinner(el, 'Booking…', async () => {
                try {
                    const b = BookingService.create(customer, input, { source: 'walkin', createdBy: user.id });
                    await PaymentGatewayMock.recordDeskPayment(b, user, s.payMethod);
                    toast(`Walk-in booked and paid: ${b.code}.`);
                    Router.go(`#booking/${b.code}`);
                } catch (e) { toast(e.message, 'danger'); s.sel = null; Picker.paintGrid(); Picker.paintSide(); }
            });
        }
    },

    /* ---------- Customer payment (simulated gateway) ---------- */
    async simulatePay(el) {
        const user = Auth.user(), b = Q.booking(el.dataset.code);
        if (!user || !b || b.userId !== user.id) return;
        const method = ($('input[name="payMethod"]:checked') || {}).value;
        if (!method) { toast('Choose a payment method.', 'warning'); return; }
        const logEl = $('#intLog'), result = $('#payResult');
        logEl.innerHTML = '';
        result.innerHTML = '';
        IntegrationLog.reset();
        IntegrationLog.onAdd = e => {
            const li = document.createElement('li');
            if (!e.ok) li.className = 'bad';
            li.innerHTML = `<span class="mod"></span><span class="flex-grow-1"></span><span class="small text-muted text-nowrap"></span>`;
            li.children[0].textContent = e.module; li.children[1].textContent = e.message;
            li.children[2].textContent = e.at.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
            logEl.append(li);
        };
        $$('[data-action="simulatePay"]').forEach(btn => { btn.disabled = true; });
        await withSpinner(el, 'Processing…', async () => {
            try {
                IntegrationLog.add('Booking service', `Checkout started for ${b.code} (${money(b.total)})`);
                const intent = PaymentGatewayMock.createIntent(b, method);
                const p = await PaymentGatewayMock.checkout(intent.ref, el.dataset.outcome);
                if (p.status === 'paid') {
                    $('#payPanel').innerHTML = `<div class="text-center py-3"><i class="bi bi-check-circle-fill text-success" style="font-size:3rem"></i>
                        <h2 class="h4 mt-2">Payment successful</h2><p class="text-muted">Booking <span class="code">${esc(b.code)}</span> is confirmed. We emailed your receipt (simulated).</p>
                        <div class="d-grid d-sm-flex gap-2 justify-content-center"><a class="btn btn-primary" href="#booking/${b.code}"><i class="bi bi-qr-code"></i> View QR code</a><a class="btn btn-outline-secondary" href="#bookings">My bookings</a></div></div>`;
                    toast('Payment successful. Booking confirmed!');
                } else {
                    result.innerHTML = `<div class="alert alert-danger small mt-3 mb-0"><i class="bi bi-x-circle"></i> Payment failed. Your slot is still held as pending, so you can try again.</div>`;
                    toast('Payment failed. Try again or choose another method.', 'danger');
                }
            } catch (e) { toast(e.message, 'danger'); }
            finally { IntegrationLog.onAdd = null; $$('[data-action="simulatePay"]').forEach(btn => { btn.disabled = false; }); }
        });
    },

    /* ---------- Reservations ---------- */
    async cancelBooking(el) {
        const user = Auth.user(), b = Q.booking(el.dataset.code);
        if (!user || !b) return;
        const paid = Q.paidPayment(b.id);
        if (!await confirmDialog({ title: 'Cancel this booking?', message: `${b.code}: ${fmtDate(b.date)}, ${fmtRange(b.start, b.end)}.${paid ? ` ${money(paid.amount)} will be refunded.` : ''}${b.addons && b.addons.length ? ' Reserved gear is released.' : ''}`, confirmText: 'Cancel booking', danger: true })) return;
        try { BookingService.cancel(b, user); toast(`Booking ${b.code} cancelled.${paid ? ' Refund issued.' : ''}`); Router.render(); }
        catch (e) { toast(e.message, 'danger'); }
    },
    async adminCancel(el) { return Actions.cancelBooking(el); },
    async doCheckin(el) {
        const user = Auth.user();
        if (!isStaff(user)) return;
        try {
            const b = CheckinService.checkIn(el.dataset.code, user);
            toast(`${userName(b.userId)} is checked in (${b.code}).${b.addons && b.addons.length ? ' Hand out the rental gear.' : ''}`);
            if (Router.parse().name === 'checkin') Router.go(`#checkin?code=${b.code}`); else Router.render();
        } catch (e) { toast(e.message, 'danger'); }
    },
    async collectCash(el) {
        const user = Auth.user(), b = Q.booking(el.dataset.code);
        if (!isStaff(user) || !b) return;
        if (!await confirmDialog({ title: 'Record cash payment?', message: `Collect ${money(b.total)} in cash for ${b.code}. This confirms the booking and posts it to accounting.`, confirmText: 'Cash received' })) return;
        try { await PaymentGatewayMock.recordDeskPayment(b, user, 'cash'); toast(`Cash payment recorded. ${b.code} confirmed.`); Router.render(); }
        catch (e) { toast(e.message, 'danger'); }
    },

    /* ---------- Point of sale ---------- */
    posAdd(el) {
        const item = Q.item(Number(el.dataset.id));
        if (!item) return;
        const cur = PosState.cart[item.id] || 0;
        if (cur >= item.qty) { toast(`Only ${item.qty} × ${item.name} in stock.`, 'warning'); return; }
        PosState.cart[item.id] = cur + 1;
        PosState.lastSale = null;
        paintCart();
    },
    posQty(el) {
        const item = Q.item(Number(el.dataset.id));
        if (!item) return;
        const q = Math.min(item.qty, Math.max(0, (PosState.cart[item.id] || 0) + Number(el.dataset.delta)));
        if (q) PosState.cart[item.id] = q; else delete PosState.cart[item.id];
        paintCart();
    },
    posClear() { PosState.cart = {}; paintCart(); },
    async posCheckout(el) {
        const user = Auth.user();
        if (!isStaff(user)) return;
        const cart = Object.entries(PosState.cart).map(([itemId, qty]) => ({ itemId: Number(itemId), qty }));
        const name = ($('#posCustomer') || {}).value || '';
        await withSpinner(el, 'Processing…', async () => {
            await sleep(250);
            try {
                const sale = InventoryService.sell(cart, PosState.method, user, name.trim());
                PosState.cart = {}; PosState.lastSale = sale;
                toast(`Sale ${sale.code} completed: ${money(sale.total)}.`);
                Router.render();
            } catch (e) { toast(e.message, 'danger'); }
        });
    },

    /* ---------- Admin: facilities ---------- */
    editFacility(el) {
        if (!isAdmin(Auth.user())) return;
        const f = el.dataset.id ? Q.facility(Number(el.dataset.id)) : null;
        openFormModal({ title: f ? `Edit ${f.name}` : 'Add facility', form: 'facility', body: facilityFormBody(f), submit: f ? 'Save changes' : 'Add facility' });
    },
    async toggleFacility(el) {
        const f = Q.facility(Number(el.dataset.id)), user = Auth.user();
        if (!f || !isAdmin(user)) return;
        if (f.active && !await confirmDialog({ title: `Deactivate ${f.name}?`, message: 'Customers will no longer be able to book it. Existing bookings are kept.', confirmText: 'Deactivate', danger: true })) return;
        f.active = !f.active;
        AuditService.log(f.active ? 'facility.activated' : 'facility.deactivated', f.name, user.id); Store.save();
        toast(`${f.name} ${f.active ? 'activated' : 'deactivated'}.`); Router.render();
    },

    /* ---------- Admin: inventory ---------- */
    editItem(el) {
        if (!isAdmin(Auth.user())) return;
        const i = el.dataset.id ? Q.item(Number(el.dataset.id)) : null;
        openFormModal({ title: i ? `Edit ${i.name}` : 'Add inventory item', form: 'item', body: itemFormBody(i), submit: i ? 'Save changes' : 'Add item' });
    },
    restockItem(el) {
        const i = Q.item(Number(el.dataset.id));
        if (!i || !isAdmin(Auth.user())) return;
        openFormModal({ title: 'Restock', form: 'restock', body: restockFormBody(i), submit: 'Record purchase', data: { id: i.id } });
    },
    adjustItem(el) {
        const i = Q.item(Number(el.dataset.id));
        if (!i || !isAdmin(Auth.user())) return;
        openFormModal({ title: 'Stock count', form: 'adjust', body: adjustFormBody(i), submit: 'Save count', data: { id: i.id } });
    },

    /* ---------- Admin: accounting ---------- */
    newExpense() {
        if (!isAdmin(Auth.user())) return;
        openFormModal({ title: 'Record expense', form: 'expense', body: expenseFormBody(), submit: 'Post expense' });
    },
    exportJournal(el) {
        const user = Auth.user(); if (!isAdmin(user)) return;
        AccountingService.exportJournal(user, validDate(el.dataset.from), validDate(el.dataset.to));
        toast('Journal CSV downloaded.'); Router.render();
    },
    exportTrial(el) {
        const user = Auth.user(); if (!isAdmin(user)) return;
        AccountingService.exportTrialBalance(user, validDate(el.dataset.to) || todayStr());
        toast('Trial balance CSV downloaded.');
    },
    exportIncome(el) {
        const user = Auth.user(); if (!isAdmin(user)) return;
        AccountingService.exportIncomeStatement(user, validDate(el.dataset.from) || monthStart(todayStr()), validDate(el.dataset.to) || todayStr());
        toast('Income statement CSV downloaded.');
    },
};

/** Read a number field: integers via V.int, money via V.amount. Returns NaN when invalid. */
const intOf = (v, min, max) => V.int(v, min, max) ? Number(v) : NaN;
const amountOf = (v, min, max) => V.amount(v, min, max) ? Number(v) : NaN;

const Forms = {
    quickCheck(form) {
        const v = formValues(form);
        Router.go(`#availability?f=${Number(v.facility) || ''}&d=${isValidDateStr(v.date) ? v.date : todayStr()}`);
    },
    async login(form) {
        const v = formValues(form), errors = {};
        if (!V.email(v.email || '')) errors.email = 'Enter a valid email address.';
        if (!v.password) errors.password = 'Enter your password.';
        if (!showErrors(form, errors)) return;
        await withSpinner(form.querySelector('[type=submit]'), 'Logging in…', async () => {
            await sleep(300);
            const u = await Auth.login(v.email, form.elements.password.value);
            if (!u) { showErrors(form, { password: 'Wrong email or password.' }); return; }
            toast(`Welcome back, ${u.name.split(' ')[0]}!`);
            const dest = Router.afterLogin || homeFor(u); Router.afterLogin = null; Router.go(dest);
        });
    },
    async signup(form) {
        const v = formValues(form), pw = form.elements.password.value, errors = {};
        if (!V.name(v.name || '')) errors.name = 'Enter your name (2–80 letters).';
        if (!V.email(v.email || '')) errors.email = 'Enter a valid email address.';
        else if (Store.data.users.some(u => u.email === v.email.toLowerCase())) errors.email = 'This email already has an account.';
        if (!V.phone((v.phone || '').replace(/[\s-]/g, ''))) errors.phone = 'Use a PH mobile number like 09171234567.';
        if (!V.password(pw)) errors.password = 'At least 8 characters, with letters and a number.';
        if (pw !== form.elements.confirm.value) errors.confirm = 'Passwords do not match.';
        if (!showErrors(form, errors)) return;
        await withSpinner(form.querySelector('[type=submit]'), 'Creating account…', async () => {
            await sleep(300);
            try {
                const u = await Auth.register({ name: v.name, email: v.email, phone: v.phone.replace(/[\s-]/g, ''), password: pw });
                toast(`Welcome, ${u.name.split(' ')[0]}! Your account is ready.`);
                const dest = Router.afterLogin || '#dashboard'; Router.afterLogin = null; Router.go(dest);
            } catch (e) { showErrors(form, { email: e.message }); }
        });
    },
    async profile(form) {
        const user = Auth.user(), v = formValues(form), errors = {};
        if (!V.name(v.name || '')) errors.name = 'Enter your name (2–80 letters).';
        if (!V.phone((v.phone || '').replace(/[\s-]/g, ''))) errors.phone = 'Use a PH mobile number like 09171234567.';
        if (!showErrors(form, errors)) return;
        await withSpinner(form.querySelector('[type=submit]'), 'Saving…', async () => {
            await sleep(250);
            user.name = v.name; user.phone = v.phone.replace(/[\s-]/g, '');
            AuditService.log('user.profile_updated', user.email, user.id); Store.save();
            toast('Profile saved.'); renderNav(Router.parse().name);
        });
    },
    async password(form) {
        const user = Auth.user(), cur = form.elements.current.value, next = form.elements.next.value, errors = {};
        if (!cur) errors.current = 'Enter your current password.';
        if (!V.password(next)) errors.next = 'At least 8 characters, with letters and a number.';
        else if (next === cur) errors.next = 'Choose a password different from the current one.';
        if (next !== form.elements.confirm.value) errors.confirm = 'Passwords do not match.';
        if (!showErrors(form, errors)) return;
        await withSpinner(form.querySelector('[type=submit]'), 'Updating…', async () => {
            try { await Auth.changePassword(user, cur, next); form.reset(); toast('Password updated.'); }
            catch (e) { showErrors(form, { current: e.message }); }
        });
    },
    checkinLookup(form) {
        const code = (form.elements.code.value || '').trim().toUpperCase();
        form.elements.code.value = code;
        if (!V.code(code)) { showErrors(form, { code: 'Codes look like BK-7F3A9C2D.' }); return; }
        showErrors(form, {});
        history.replaceState(null, '', `#checkin?code=${code}`);
        $('#checkinResult').innerHTML = checkinResultHTML(code);
    },
    adminBookingFilter(form) {
        const v = formValues(form), p = new URLSearchParams();
        if (v.q) p.set('q', v.q.slice(0, 60));
        if (v.status) p.set('status', v.status);
        if (v.date && isValidDateStr(v.date)) p.set('date', v.date);
        Router.go('#admin/bookings' + (p.toString() ? '?' + p : ''));
    },
    acctPeriod(form) {
        const v = formValues(form), p = new URLSearchParams({ tab: ACCT_TABS.some(t => t[0] === v.tab) ? v.tab : 'journal' });
        if (v.from && isValidDateStr(v.from)) p.set('from', v.from);
        if (v.to && isValidDateStr(v.to)) p.set('to', v.to);
        if (p.get('from') && p.get('to') && p.get('from') > p.get('to')) { toast('"From" must be on or before "To".', 'warning'); return; }
        if (v.acct && ACCOUNTS[v.acct]) p.set('acct', v.acct);
        if (v.source && JOURNAL_SOURCES[v.source]) p.set('source', v.source);
        Router.go('#admin/accounting?' + p);
    },

    /* ---------- Admin dialogs (shared #formModal) ---------- */
    facility(form) {
        const user = Auth.user();
        if (!isAdmin(user)) return;
        const v = formValues(form), errors = {};
        const id = Number(v.id) || null;
        const rate = amountOf(v.rate, 1, 100000), cap = intOf(v.capacity, 1, 500);
        const wo = intOf(v.wkOpen, 0, 23), wc = intOf(v.wkClose, 1, 24), eo = intOf(v.weOpen, 0, 23), ec = intOf(v.weClose, 1, 24);
        if (!v.name || v.name.length < 2 || v.name.length > 60) errors.name = 'Name must be 2–60 characters.';
        else if (Store.data.facilities.some(f => f.name.toLowerCase() === v.name.toLowerCase() && f.id !== id)) errors.name = 'Another facility already has this name.';
        if (!v.type || v.type.length < 2 || v.type.length > 30) errors.type = 'Type must be 2–30 characters.';
        if (Number.isNaN(rate)) errors.rate = 'Enter a rate from 1 to 100,000.';
        if (Number.isNaN(cap)) errors.capacity = 'Enter a capacity from 1 to 500.';
        if (Number.isNaN(wo)) errors.wkOpen = '0–23';
        if (Number.isNaN(wc) || !(wc > wo)) errors.wkClose = 'Must be after opening (max 24).';
        if (Number.isNaN(eo)) errors.weOpen = '0–23';
        if (Number.isNaN(ec) || !(ec > eo)) errors.weClose = 'Must be after opening (max 24).';
        if ((v.description || '').length > 300) errors.description = 'Keep it under 300 characters.';
        if (!showErrors(form, errors)) return;
        const data = { name: v.name, type: v.type, rate, capacity: cap, description: v.description || '', outdoor: form.elements.outdoor.checked, active: form.elements.active.checked, hours: { weekday: [wo, wc], weekend: [eo, ec] } };
        if (id) { Object.assign(Q.facility(id), data); AuditService.log('facility.updated', data.name, user.id); }
        else { Store.data.facilities.push({ id: Store.nextId('facilities'), ...data, createdAt: nowIso() }); AuditService.log('facility.created', data.name, user.id); }
        Store.save();
        closeFormModal();
        toast(`${data.name} saved.`); Router.render();
    },
    item(form) {
        const user = Auth.user();
        if (!isAdmin(user)) return;
        const v = formValues(form), errors = {}, id = Number(v.id) || null;
        const sku = (v.sku || '').toUpperCase();
        const data = {
            name: v.name, sku, unit: v.unit, category: id ? Q.item(id).category : v.category,
            price: amountOf(v.price, 0, 100000), reorderLevel: intOf(v.reorderLevel, 0, 10000),
            sports: $$('input[name="sports"]:checked', form).map(c => c.value), active: form.elements.active.checked,
        };
        if (!data.name || data.name.length < 2 || data.name.length > 60) errors.name = 'Name must be 2–60 characters.';
        if (!/^[A-Z0-9-]{3,20}$/.test(sku)) errors.sku = '3–20 letters, numbers or dashes.';
        else if (Store.data.items.some(i => i.sku === sku && i.id !== id)) errors.sku = 'Another item already uses this SKU.';
        if (!ITEM_CATEGORIES[data.category]) errors.category = 'Choose a category.';
        if (!data.unit || data.unit.length > 15) errors.unit = 'Enter a unit (e.g. pcs).';
        if (Number.isNaN(data.price)) errors.price = 'Enter a price from 0 to 100,000.';
        if (Number.isNaN(data.reorderLevel)) errors.reorderLevel = 'Enter 0 to 10,000.';
        if (!id) {
            data.openingQty = intOf(v.openingQty || '0', 0, 10000);
            data.unitCost = amountOf(v.unitCost, 0, 1000000);
            data.paidFrom = v.paidFrom;
            if (Number.isNaN(data.openingQty)) errors.openingQty = '0 to 10,000.';
            if (Number.isNaN(data.unitCost)) errors.unitCost = 'Enter the cost per unit.';
            if (!PAID_FROM[data.paidFrom]) errors.paidFrom = 'Choose an account.';
        }
        if (!showErrors(form, errors)) return;
        try {
            const item = InventoryService.saveItem(data, id, user);
            closeFormModal(); toast(`${item.name} saved.`); Router.render();
        } catch (e) { toast(e.message, 'danger'); }
    },
    restock(form) {
        const user = Auth.user();
        if (!isAdmin(user)) return;
        const v = formValues(form), errors = {};
        const qty = intOf(v.qty, 1, 10000), cost = amountOf(v.unitCost, 0, 1000000);
        if (Number.isNaN(qty)) errors.qty = 'Enter 1 to 10,000.';
        if (Number.isNaN(cost)) errors.unitCost = 'Enter the cost per unit.';
        if (!PAID_FROM[v.paidFrom]) errors.paidFrom = 'Choose an account.';
        if ((v.note || '').length > 80) errors.note = 'Keep it under 80 characters.';
        if (!showErrors(form, errors)) return;
        try {
            const item = InventoryService.restock(Number(form.dataset.id), qty, cost, v.paidFrom, user, v.note || '');
            closeFormModal(); toast(`${item.name}: +${qty} received. Now ${item.qty} ${item.unit}.`); Router.render();
        } catch (e) { toast(e.message, 'danger'); }
    },
    adjust(form) {
        const user = Auth.user();
        if (!isAdmin(user)) return;
        const v = formValues(form), counted = intOf(v.counted, 0, 100000);
        if (Number.isNaN(counted)) { showErrors(form, { counted: 'Enter the counted quantity (0 or more).' }); return; }
        if ((v.note || '').length > 80) { showErrors(form, { note: 'Keep it under 80 characters.' }); return; }
        try {
            const item = InventoryService.adjust(Number(form.dataset.id), counted, v.reason, user, v.note || '');
            closeFormModal(); toast(`${item.name} count saved: ${item.qty} ${item.unit}.`); Router.render();
        } catch (e) { showErrors(form, { counted: e.message }); }
    },
    expense(form) {
        const user = Auth.user();
        if (!isAdmin(user)) return;
        const v = formValues(form), errors = {}, amount = amountOf(v.amount, 1, 10000000);
        if (!isValidDateStr(v.date || '') || v.date > todayStr()) errors.date = 'Choose a date up to today.';
        if (Number.isNaN(amount)) errors.amount = 'Enter an amount from 1 to 10,000,000.';
        if (!EXPENSE_ACCOUNTS.includes(v.account)) errors.account = 'Choose an expense account.';
        if (!PAID_FROM[v.paidFrom]) errors.paidFrom = 'Choose an account.';
        if (!v.description || v.description.length < 3 || v.description.length > 100) errors.description = 'Describe it in 3–100 characters.';
        if (!showErrors(form, errors)) return;
        try {
            const e = AccountingService.postExpense({ account: v.account, amount, paidFrom: v.paidFrom, description: v.description, date: v.date, userId: user.id });
            AuditService.log('accounting.expense', `${e.no} ${money(amount)} ${AccountingService.name(v.account)}`, user.id); Store.save();
            closeFormModal(); toast(`Expense posted as ${e.no}.`); Router.render();
        } catch (e) { toast(e.message, 'danger'); }
    },
};

const Changes = {
    pkFacility(el) { Picker.s.addons = {}; Picker.setFacility(Number(el.value)); },
    pkDate(el) { if (el.value) Picker.setDate(el.value); },
    pkCustomer(el) { Picker.s.customerId = Number(el.value); },
    pkMethod(el) { if (PaymentGatewayMock.METHODS[el.value]) Picker.s.payMethod = el.value; },
    posMethod(el) { if (PaymentGatewayMock.METHODS[el.value]) PosState.method = el.value; },
    async userRole(el) {
        const me = Auth.user(), u = Q.user(Number(el.dataset.id)), role = el.value;
        if (!isAdmin(me) || !u || u.id === me.id || u.noLogin || !['customer', 'staff', 'admin'].includes(role)) return;
        if (!await confirmDialog({ title: 'Change role?', message: `Make ${u.name} a ${role}?`, confirmText: 'Change role' })) { el.value = u.role; return; }
        const old = u.role; u.role = role;
        AuditService.log('user.role_changed', `${u.email}: ${old} → ${role}`, me.id); Store.save();
        toast(`${u.name} is now ${role}.`);
    },
};

document.addEventListener('click', e => {
    // Footer "How it works" / "FAQ": scroll now if already on home, otherwise after the home page renders
    const scroll = e.target.closest('[data-scroll]');
    if (scroll) {
        const target = document.getElementById(scroll.dataset.scroll);
        if (Router.parse().name === 'home' && target) { e.preventDefault(); target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
        try { sessionStorage.setItem('scrollTo', scroll.dataset.scroll); } catch { /* storage blocked */ }
    }
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled || !Actions[el.dataset.action]) return;
    e.preventDefault();
    Actions[el.dataset.action](el, e);
});
document.addEventListener('submit', e => {
    const form = e.target.closest('form[data-form]');
    if (!form || !Forms[form.dataset.form]) return;
    e.preventDefault();
    Forms[form.dataset.form](form, e);
});
document.addEventListener('change', e => {
    const el = e.target.closest('[data-change]');
    if (el && Changes[el.dataset.change]) Changes[el.dataset.change](el, e);
});

/* ============================ START-UP ============================ */
(async function init() {
    $('#brandText').textContent = APP_NAME;
    $('#footerBrand').textContent = APP_NAME;
    $('#footerBrand2').textContent = APP_NAME;
    $('#year').textContent = new Date().getFullYear();

    const nav = $('#siteNavbar');
    const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 24);
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

    if (window.AOS) AOS.init({ duration: 600, easing: 'ease-out-cubic', once: true, offset: 30, disable: reduceMotion });

    if (!Store.load()) await seedData();
    ApiClient.prune();
    renderApiStatus();

    // Another tab changed the data → reload and redraw (unless a dialog is open).
    window.addEventListener('storage', e => {
        if (e.key !== CONFIG.storageKey && e.key !== CONFIG.sessionKey) return;
        if (document.querySelector('.modal.show')) return;
        if (!Store.load()) return;
        Router.render();
    });
    window.addEventListener('hashchange', () => Router.render());
    window.addEventListener('online', () => toast('Back online.', 'info'));
    window.addEventListener('offline', () => toast("You're offline. Booking still works; weather and holidays may be unavailable.", 'warning'));
    Router.render();
})();
