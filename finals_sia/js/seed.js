/* =====================================================================
   seed.js: sample data (created on first visit and by "Reset demo data")
   ---------------------------------------------------------------------
   Dates are relative to today, so the demo always has history, bookings
   for today (to test check-in) and future bookings. Money events are
   replayed in time order through the real services, so the journal,
   stock levels and reports all agree.
   ===================================================================== */
'use strict';

async function seedData() {
    const now = Date.now(), today = todayStr();
    const ago = days => new Date(now - days * 864e5).toISOString();
    /** A past timestamp: `days` ago at the given hour. */
    const pastAt = (days, hour) => { const d = new Date(now - days * 864e5); d.setHours(hour, 0, 0, 0); return d.toISOString(); };

    Store.data = { version: DATA_VERSION, seededAt: nowIso(), seq: {}, users: [], facilities: [], bookings: [], payments: [], checkins: [], notifications: [], audit: [],
                   items: [], stockMoves: [], sales: [], journal: [] };
    const D = Store.data;

    /* ---------- Users (password Demo@1234) ---------- */
    const people = [
        ['Alex Admin', 'admin@demo.com', '09170000001', 'admin', 60],
        ['Sam Staff', 'staff@demo.com', '09170000002', 'staff', 60],
        ['Casey Customer', 'customer@demo.com', '09170000003', 'customer', 45],
        ['Juan Dela Cruz', 'juan@demo.com', '09170000004', 'customer', 30],
        ['Maria Santos', 'maria@demo.com', '09170000005', 'customer', 20],
    ];
    for (const [name, email, phone, role, days] of people) {
        const salt = randHex(16);
        D.users.push({ id: Store.nextId('users'), name, email, phone, role, salt, passwordHash: await Auth.hash(salt, 'Demo@1234'), createdAt: ago(days) });
    }
    // Front-desk account for walk-in customers without an online account (cannot log in)
    D.users.push({ id: Store.nextId('users'), name: 'Walk-in Guest', email: 'walkin@crimsonarena.local', phone: '09170000000', role: 'customer', noLogin: true,
                   salt: randHex(16), passwordHash: await sha256(randHex(32)), createdAt: ago(60) });

    /* ---------- Facilities ---------- */
    const facilities = [
        ['Basketball Court A', 'Basketball', 1200, 20, false, 'Full-size indoor hardwood court with electronic scoreboard, LED lighting and bleacher seating.'],
        ['Badminton Court 1', 'Badminton', 350, 4, false, 'BWF-standard synthetic mat court with anti-glare lighting. Nets and posts included.'],
        ['Badminton Court 2', 'Badminton', 350, 4, false, 'Twin of Court 1, next to the lounge. Great for doubles and coaching sessions.'],
        ['Tennis Court', 'Tennis', 500, 4, true, 'Outdoor hard court with night lights. Ball machine available on request.'],
        ['Futsal Field', 'Futsal', 1500, 14, false, 'Covered 5-a-side artificial turf with rebound boards and goal nets.'],
        ['Pickleball Court', 'Pickleball', 400, 4, false, 'Dedicated pickleball court with permanent lines. Paddles for rent at the front desk.'],
        ['Volleyball Court', 'Volleyball', 900, 12, false, 'Indoor volleyball court with adjustable net height for training and league games.'],
    ];
    for (const [name, type, rate, capacity, outdoor, description] of facilities) {
        D.facilities.push({ id: Store.nextId('facilities'), name, type, rate, capacity, outdoor, description, hours: { weekday: [6, 22], weekend: [7, 21] }, active: true, createdAt: ago(60) });
    }

    /* ---------- Inventory items (qty filled by the opening purchase below) ---------- */
    // [sku, name, category, unit, price, unitCost, qtyOnHandToday, reorderLevel, sports]
    const itemRows = [
        ['RNT-BBALL', 'Basketball', 'rental', 'pcs', 50, 1200, 6, 2, ['Basketball']],
        ['RNT-BRKT', 'Badminton racket', 'rental', 'pcs', 80, 900, 10, 4, ['Badminton']],
        ['RNT-TRKT', 'Tennis racket', 'rental', 'pcs', 100, 2500, 6, 2, ['Tennis']],
        ['RNT-PADL', 'Pickleball paddle', 'rental', 'pcs', 60, 1500, 8, 4, ['Pickleball']],
        ['RNT-FBALL', 'Futsal ball', 'rental', 'pcs', 50, 1100, 4, 2, ['Futsal']],
        ['RNT-VBALL', 'Volleyball', 'rental', 'pcs', 50, 1300, 4, 2, ['Volleyball']],
        ['RNT-BIBS', 'Team bibs (set of 10)', 'rental', 'sets', 100, 800, 4, 1, ['Basketball', 'Futsal', 'Volleyball']],
        ['RET-SHUT', 'Shuttlecock tube (12 pcs)', 'retail', 'tubes', 450, 300, 18, 6, []],
        ['RET-TBALL', 'Tennis balls (can of 3)', 'retail', 'cans', 350, 220, 12, 5, []],
        ['RET-WATER', 'Bottled water 500 ml', 'retail', 'bottles', 30, 15, 4, 24, []],
        ['RET-DRINK', 'Sports drink', 'retail', 'bottles', 60, 35, 36, 12, []],
        ['RET-GRIP', 'Overgrip tape', 'retail', 'rolls', 120, 70, 3, 5, []],
        ['RET-SOCKS', 'Sports socks', 'retail', 'pairs', 150, 90, 20, 6, []],
    ];
    const bySku = {};
    for (const [sku, name, category, unit, price, unitCost, , reorderLevel, sports] of itemRows) {
        const item = { id: Store.nextId('items'), sku, name, category, unit, qty: 0, unitCost, price, reorderLevel, sports, active: true, createdAt: ago(58) };
        D.items.push(item); bySku[sku] = item;
    }

    // POS sales history: [daysAgo, method, [[sku, qty], ...]]
    const salesRows = [
        [18, 'cash', [['RET-WATER', 10], ['RET-DRINK', 4]]], [15, 'gcash', [['RET-SHUT', 2], ['RET-GRIP', 2]]],
        [12, 'cash', [['RET-WATER', 12], ['RET-TBALL', 1]]], [9, 'maya', [['RET-SHUT', 2], ['RET-SOCKS', 2], ['RET-GRIP', 3]]],
        [6, 'cash', [['RET-WATER', 14], ['RET-DRINK', 6]]], [4, 'card', [['RET-TBALL', 2], ['RET-SOCKS', 2]]],
        [2, 'cash', [['RET-WATER', 8], ['RET-DRINK', 2], ['RET-GRIP', 2]]], [1, 'gcash', [['RET-SHUT', 2]]],
    ];
    const sold = {};
    salesRows.forEach(([, , lines]) => lines.forEach(([sku, q]) => { sold[sku] = (sold[sku] || 0) + q; }));

    /* ---------- Money events, replayed in time order ---------- */
    const events = [];
    const add = (iso, run) => events.push({ t: new Date(iso).getTime(), run: () => run(iso) });

    add(pastAt(60, 8), at => AccountingService.post({ date: AccountingService.dateOf(at), at, source: 'opening', ref: 'OPEN-1', userId: 1, description: "Owner's capital invested",
        lines: [{ account: '1000', debit: 250000 }, { account: '3000', credit: 250000 }] }));

    add(pastAt(58, 10), at => itemRows.forEach(([sku, , , , , unitCost, finalQty]) => {
        const item = bySku[sku], qty = finalQty + (sold[sku] || 0), ref = 'PO-' + randHex(6);
        item.qty += qty;
        InventoryService.move({ item, type: 'opening', qty, unitCost, ref, note: 'Opening stock purchase', userId: 1, at });
        AccountingService.postRestock({ item, qty, unitCost, paidFrom: '1000', ref, userId: 1, at });
    }));

    salesRows.forEach(([days, method, lines]) => add(pastAt(days, 15), at => {
        const sale = { id: Store.nextId('sales'), code: 'POS-' + randHex(6), lines: [], total: 0, cost: 0, method, staffId: 2, customerName: '', at };
        for (const [sku, qty] of lines) {
            const item = bySku[sku];
            item.qty -= qty;
            sale.lines.push({ itemId: item.id, name: item.name, qty, price: item.price, cost: item.unitCost, amount: item.price * qty });
            InventoryService.move({ item, type: 'sale', qty: -qty, unitCost: item.unitCost, ref: sale.code, userId: 2, at });
        }
        sale.total = round2(sum(sale.lines, l => l.amount)); sale.cost = round2(sum(sale.lines, l => l.cost * l.qty));
        D.sales.push(sale);
        AccountingService.postSale(sale, at);
    }));

    // Operating expenses: [daysAgo, account, amount, paidFrom, description]
    [[30, '5100', 9800, '1000', 'Electricity bill (Meralco)'], [21, '5100', 2400, '1010', 'Water bill'], [14, '5110', 3500, '1000', 'Basketball ring and net repair'],
     [7, '5130', 1250, '1000', 'Cleaning supplies'], [1, '5120', 30000, '1000', 'Staff salaries (half month)']]
        .forEach(([days, account, amount, paidFrom, description]) => add(pastAt(days, 11), at =>
            AccountingService.postExpense({ account, amount, paidFrom, description, date: AccountingService.dateOf(at), userId: 1, at })));

    /* ---------- Reservations ---------- */
    // Today's bookings start in the next hour (or as late as possible), so check-in can be tested.
    const { open, close } = BookingService.hoursFor(D.facilities[0], today);
    const t = Math.min(Math.max(new Date().getHours() + 1, open), close - 2);
    // [dayOffset, userId, facilityId, start, end, status, method, paymentStatus, checkedIn, createdDaysAgo, rentals [[sku, qty]], walk-in?]
    const rows = [
        [-20, 4, 1, 18, 20, 'completed', 'gcash', 'paid', true, 23, [['RNT-BBALL', 2], ['RNT-BIBS', 1]]],
        [-16, 5, 2, 9, 10, 'completed', 'maya', 'paid', true, 18, [['RNT-BRKT', 2]]],
        [-12, 3, 5, 19, 21, 'completed', 'card', 'paid', true, 14, [['RNT-FBALL', 1]]],
        [-9, 4, 6, 7, 9, 'completed', 'gcash', 'paid', true, 10, [['RNT-PADL', 4]]],
        [-7, 5, 7, 17, 19, 'no_show', 'maya', 'paid', false, 9, []],
        [-5, 6, 1, 20, 21, 'completed', 'cash', 'paid', true, 5.1, [['RNT-BBALL', 1]], true],
        [-3, 3, 4, 8, 9, 'cancelled', 'gcash', 'failed', false, 5, []],
        [-2, 4, 3, 15, 17, 'completed', 'gcash', 'paid', true, 3, [['RNT-BRKT', 4]]],
        [0, 3, 2, t, t + 2, 'confirmed', 'gcash', 'paid', false, 2, [['RNT-BRKT', 2]]],
        [0, 4, 1, t, t + 1, 'confirmed', 'cash', 'paid', false, 1, []],
        [1, 3, 4, 16, 18, 'confirmed', 'gcash', 'paid', false, 1, [['RNT-TRKT', 2]]],
        [2, 5, 6, 10, 12, 'pending', 'maya', 'pending', false, 0.1, [['RNT-PADL', 2]]],
        [4, 3, 5, 19, 21, 'confirmed', 'card', 'paid', false, 1, [['RNT-FBALL', 1], ['RNT-BIBS', 2]]],
        [6, 4, 7, 8, 10, 'confirmed', 'gcash', 'paid', false, 0.2, [['RNT-VBALL', 2]]],
    ];
    for (const [off, userId, facilityId, start, end, status, method, payStatus, checkedIn, created, rentals, walkin] of rows) {
        const f = D.facilities[facilityId - 1], date = addDays(today, off);
        const addons = rentals.map(([sku, qty]) => { const i = bySku[sku]; return { itemId: i.id, name: i.name, qty, price: i.price, amount: i.price * qty }; });
        const facilityAmount = f.rate * (end - start), addonsAmount = sum(addons, a => a.amount);
        const b = { id: Store.nextId('bookings'), code: BookingService.newCode(), userId, facilityId, date, start, end, addons, facilityAmount, addonsAmount,
                    total: facilityAmount + addonsAmount, status, source: walkin ? 'walkin' : 'online', createdBy: walkin ? 2 : userId, createdAt: ago(created) };
        if (status === 'cancelled') { b.cancelledAt = ago(created - 0.5); b.cancelledBy = userId; }
        D.bookings.push(b);
        const p = { id: Store.nextId('payments'), bookingId: b.id, ref: (method === 'cash' ? 'CASH-' : 'MOCK-PI-') + randHex(10), method, amount: b.total, status: payStatus,
                    channel: method === 'cash' ? 'desk' : 'online', createdAt: b.createdAt, paidAt: payStatus === 'paid' ? b.createdAt : null, webhookProcessed: payStatus !== 'pending' };
        D.payments.push(p);
        if (payStatus === 'paid') add(p.paidAt, at => { AccountingService.postBookingPayment(p, b, at); NotificationService.bookingConfirmed(b, p, at); });
        if (checkedIn) D.checkins.push({ id: Store.nextId('checkins'), bookingId: b.id, staffId: 2, at: new Date(bookingStart(b).getTime() - 8 * 60e3).toISOString() });
    }

    events.sort((a, b) => a.t - b.t).forEach(e => e.run());
    AuditService.log('data.seeded', 'Demo data created', null);
    Store.save();
}
