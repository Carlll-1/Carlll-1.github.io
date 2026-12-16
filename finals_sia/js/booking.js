/* =====================================================================
   booking.js: BookingService (facility reservations) + CheckinService
   ---------------------------------------------------------------------
   Reservations are hourly. A request is rejected when its time overlaps
   an active (pending / confirmed / completed) booking on the same
   facility and date. Rental equipment can be added to a reservation;
   InventoryService checks that enough units are free for that time.
   ===================================================================== */
'use strict';

const BookingService = {
    ACTIVE: ['pending', 'confirmed', 'completed'],   // statuses that occupy a slot

    hoursFor(f, date) {
        const dow = parseDate(date).getDay();
        const [open, close] = (dow === 0 || dow === 6) ? f.hours.weekend : f.hours.weekday;
        return { open, close };
    },
    isPastSlot(date, hour) { return new Date(`${date}T${pad(hour)}:00:00`) <= new Date(); },
    activeOn(facilityId, date) { return Store.data.bookings.filter(b => b.facilityId === facilityId && b.date === date && this.ACTIVE.includes(b.status)); },

    /** The active booking that overlaps [start, end), if any. */
    findOverlap(facilityId, date, start, end, ignoreId = null) {
        return this.activeOn(facilityId, date).find(b => b.id !== ignoreId && b.start < end && start < b.end) || null;
    },

    /** Hourly slots for one facility and date: [{hour, status: free|booked|past}] */
    slots(facilityId, date) {
        const f = Q.facility(facilityId);
        if (!f) return [];
        const { open, close } = this.hoursFor(f, date);
        const taken = this.activeOn(facilityId, date);
        const out = [];
        for (let h = open; h < close; h++) {
            const booked = taken.some(b => b.start <= h && h < b.end);
            out.push({ hour: h, status: booked ? 'booked' : this.isPastSlot(date, h) ? 'past' : 'free' });
        }
        return out;
    },

    /** Returns an error message, or null when the time request is valid. */
    validate({ facilityId, date, start, end }) {
        const f = Q.facility(facilityId);
        if (!f || !f.active) return 'This facility is not available for booking.';
        if (!isValidDateStr(date)) return 'Choose a valid date.';
        const today = todayStr();
        if (date < today) return 'You cannot book a date in the past.';
        if (date > addDays(today, CONFIG.bookingWindowDays)) return `Bookings open up to ${CONFIG.bookingWindowDays} days ahead.`;
        if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) return 'Choose a valid time range.';
        const { open, close } = this.hoursFor(f, date);
        if (start < open || end > close) return `Open hours that day are ${fmtRange(open, close)}.`;
        if (end - start > CONFIG.maxBookingHours) return `You can book at most ${CONFIG.maxBookingHours} hours at a time.`;
        if (this.isPastSlot(date, start)) return 'That start time has already passed.';
        const clash = this.findOverlap(facilityId, date, start, end);
        if (clash) return `Sorry, ${fmtRange(clash.start, clash.end)} is already taken on that day. Please pick another time.`;
        return null;
    },

    newCode() {
        let code;
        do { code = 'BK-' + randHex(8); } while (Store.data.bookings.some(b => b.code === code));
        return code;
    },

    /**
     * Create a pending reservation for `customer`.
     * input: {facilityId, date, start, end, addons: [{itemId, qty}]}
     * opts:  {source: 'online'|'walkin', createdBy: userId}
     * Re-reads storage first so another open tab can't double-book.
     */
    create(customer, input, opts = {}) {
        const fresh = Store.read(); if (fresh) Store.data = fresh;
        const error = this.validate(input);
        if (error) throw new Error(error);
        const f = Q.facility(input.facilityId);
        const rentals = InventoryService.priceAddons(input.addons, f, input.date, input.start, input.end);
        const facilityAmount = round2(f.rate * (input.end - input.start));
        const b = {
            id: Store.nextId('bookings'), code: this.newCode(), userId: customer.id, facilityId: f.id, date: input.date, start: input.start, end: input.end,
            addons: rentals.lines, facilityAmount, addonsAmount: rentals.total, total: round2(facilityAmount + rentals.total),
            status: 'pending', source: opts.source || 'online', createdBy: opts.createdBy || customer.id, createdAt: nowIso(),
        };
        Store.data.bookings.push(b);
        AuditService.log('booking.created', `${b.code} · ${f.name} · ${b.date} ${fmtRange(b.start, b.end)}${b.addons.length ? ` · +${b.addons.length} rental(s)` : ''}${b.source === 'walkin' ? ' · walk-in' : ''}`, opts.createdBy || customer.id);
        Store.save();
        return b;
    },

    confirm(b) {
        if (b.status !== 'pending') return;
        b.status = 'confirmed'; b.confirmedAt = nowIso();
        AuditService.log('booking.confirmed', b.code, null);
        IntegrationLog.add('Booking service', `Booking ${b.code} status: pending → confirmed`);
    },

    canCustomerCancel(b) {
        return ['pending', 'confirmed'].includes(b.status) && (bookingStart(b) - new Date()) / 3600e3 > CONFIG.cancelCutoffHours;
    },

    cancel(b, actor) {
        if (!['pending', 'confirmed'].includes(b.status)) throw new Error('This booking can no longer be cancelled.');
        if (actor.role === 'customer') {
            if (b.userId !== actor.id) throw new Error('You can only cancel your own bookings.');
            if (!this.canCustomerCancel(b)) throw new Error(`Bookings can only be cancelled more than ${CONFIG.cancelCutoffHours} hours before the start time.`);
        }
        b.status = 'cancelled'; b.cancelledAt = nowIso(); b.cancelledBy = actor.id;
        Q.payments(b.id).filter(p => p.status === 'pending').forEach(p => { p.status = 'failed'; });
        const paid = Q.paidPayment(b.id);
        if (paid) PaymentGatewayMock.refund(paid, b);
        AuditService.log('booking.cancelled', `${b.code} by ${actor.email}`, actor.id);
        EventBus.emit('booking.cancelled', { booking: b, refunded: !!paid });
        Store.save();
    },

    /** Housekeeping on every page view: expire unpaid holds, mark no-shows, complete finished visits. */
    maintain() {
        const now = new Date(), today = todayStr();
        let changed = false;
        for (const b of Store.data.bookings) {
            if (b.status === 'pending' && bookingStart(b) <= now) {
                b.status = 'cancelled'; b.cancelledAt = nowIso(); b.cancelReason = 'Payment not received before start time';
                Q.payments(b.id).filter(p => p.status === 'pending').forEach(p => { p.status = 'failed'; });
                AuditService.log('booking.expired', b.code, null); changed = true;
            } else if (b.status === 'confirmed') {
                const checkedIn = Q.checkin(b.id);
                if (checkedIn && bookingEnd(b) <= now) { b.status = 'completed'; changed = true; }
                else if (!checkedIn && b.date < today) { b.status = 'no_show'; AuditService.log('booking.no_show', b.code, null); changed = true; }
            }
        }
        if (changed) Store.save();
    },
};

/** CheckinService: front desk looks up a booking code and checks the customer in. */
const CheckinService = {
    find(code) { return Q.booking(String(code).trim().toUpperCase()); },
    /** Why this booking cannot be checked in (or null if it can). */
    problem(b) {
        if (!b) return 'No booking found with that code.';
        const ci = Q.checkin(b.id);
        if (ci) return `Already checked in at ${fmtDateTime(ci.at)}.`;
        if (b.status === 'pending') return 'Payment not received yet. Collect payment first.';
        if (b.status !== 'confirmed') return `This booking is ${STATUS[b.status][0].toLowerCase()}; only confirmed bookings can check in.`;
        if (b.date !== todayStr()) return `This booking is for ${fmtDate(b.date)}, not today.`;
        return null;
    },
    checkIn(code, staff) {
        const b = this.find(code);
        const problem = this.problem(b);
        if (problem) throw new Error(problem);
        Store.data.checkins.push({ id: Store.nextId('checkins'), bookingId: b.id, staffId: staff.id, at: nowIso() });
        AuditService.log('checkin.created', `${b.code} checked in${b.addons && b.addons.length ? `; issued ${b.addons.map(a => `${a.qty}× ${a.name}`).join(', ')}` : ''}`, staff.id);
        EventBus.emit('checkin.created', { booking: b });
        Store.save();
        return b;
    },
};
