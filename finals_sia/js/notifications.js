/* =====================================================================
   notifications.js: NotificationService
   Logs "emails" to customers and staff (simulated; nothing is sent).
   ===================================================================== */
'use strict';

const NotificationService = {
    send({ userId, bookingId = null, subject, message, at }) {
        const u = Q.user(userId);
        if (!u) return null;
        const n = { id: Store.nextId('notifications'), userId, bookingId, channel: 'email', to: u.email, subject, message, status: 'sent', createdAt: at || nowIso() };
        Store.data.notifications.push(n);
        IntegrationLog.add('Notification service', `Email sent to ${u.email}: "${subject}"`);
        return n;
    },
    describe(b) { const f = Q.facility(b.facilityId); return `${f ? f.name : 'facility'} on ${fmtDate(b.date)}, ${fmtRange(b.start, b.end)}`; },
    rentals(b) { return b.addons && b.addons.length ? ` Rentals: ${b.addons.map(a => `${a.qty}× ${a.name}`).join(', ')}.` : ''; },

    bookingConfirmed(b, p, at) {
        const u = Q.user(b.userId);
        return this.send({ userId: b.userId, bookingId: b.id, at, subject: `Booking confirmed: ${b.code}`,
            message: `Hi ${u ? u.name.split(' ')[0] : 'there'}, your booking ${b.code} for ${this.describe(b)} is confirmed.${this.rentals(b)} Paid ${money(p.amount)} via ${PaymentGatewayMock.METHODS[p.method]}. Show your QR code at the front desk.` });
    },
    paymentFailed(b) {
        return this.send({ userId: b.userId, bookingId: b.id, subject: `Payment failed: ${b.code}`,
            message: `We couldn't complete payment for ${this.describe(b)}. Your slot is still held as pending; you can try again from My Bookings.` });
    },
    bookingCancelled(b, refunded) {
        return this.send({ userId: b.userId, bookingId: b.id, subject: `Booking cancelled: ${b.code}`,
            message: `Your booking for ${this.describe(b)} was cancelled.${refunded ? ` A refund of ${money(b.total)} has been issued.` : ''}` });
    },
    checkedIn(b) {
        return this.send({ userId: b.userId, bookingId: b.id, subject: `Welcome! Checked in: ${b.code}`, message: `You're checked in for ${this.describe(b)}.${this.rentals(b)} Have a great game!` });
    },
    /** Low-stock alert goes to every admin. */
    lowStock(item) {
        Store.data.users.filter(u => u.role === 'admin').forEach(a => this.send({ userId: a.id, subject: `Low stock: ${item.name}`,
            message: `${item.name} (${item.sku}) is down to ${item.qty} ${item.unit}. Reorder level is ${item.reorderLevel}.` }));
    },
};
