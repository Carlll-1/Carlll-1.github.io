/* =====================================================================
   payments.js: PaymentGatewayMock + WebhookReceiver
   ---------------------------------------------------------------------
   THIS IS A SIMULATION. No money moves and no real gateway is contacted.
   Online flow (PayMongo-style):
     createIntent → checkout (customer approves/declines)
       → signed webhook → WebhookReceiver verifies → EventBus 'payment.paid'
   Front-desk payments (cash, or e-wallet scanned at the counter) use the
   same webhook path so every module reacts the same way.
   ===================================================================== */
'use strict';

const PaymentGatewayMock = {
    METHODS: { gcash: 'GCash', maya: 'Maya', card: 'Credit/Debit card', cash: 'Cash' },

    createIntent(booking, method) {
        if (!['gcash', 'maya', 'card'].includes(method)) throw new Error('Choose a payment method.');
        if (booking.status !== 'pending') throw new Error('This booking is not waiting for payment.');
        let p = Store.data.payments.find(x => x.bookingId === booking.id && x.status === 'pending');
        if (!p) {
            p = { id: Store.nextId('payments'), bookingId: booking.id, ref: 'MOCK-PI-' + randHex(10), method, amount: booking.total, status: 'pending', channel: 'online', createdAt: nowIso(), paidAt: null };
            Store.data.payments.push(p);
        } else { p.method = method; }
        Store.save();
        IntegrationLog.add('Payment gateway', `Payment intent ${p.ref} created: ${money(p.amount)} via ${this.METHODS[method]}`);
        return p;
    },

    /** The customer is "redirected" to checkout and taps approve (success) or decline (fail). */
    async checkout(ref, outcome) {
        IntegrationLog.add('Payment gateway', 'Customer redirected to the simulated checkout page');
        await sleep(reduceMotion ? 250 : 1100);
        const p = Store.data.payments.find(x => x.ref === ref);
        if (!p) throw new Error('Payment not found.');
        if (p.status !== 'pending') throw new Error('This payment was already processed.');
        p.status = outcome === 'success' ? 'paid' : 'failed';
        if (p.status === 'paid') p.paidAt = nowIso();
        Store.save();
        IntegrationLog.add('Payment gateway', p.status === 'paid' ? `Payment ${ref} approved` : `Payment ${ref} declined by the customer's wallet`, p.status === 'paid');
        await this.sendWebhook({ type: p.status === 'paid' ? 'payment.paid' : 'payment.failed', reference: ref, amount: p.amount, method: p.method, sentAt: nowIso() });
        return p;
    },

    /** Front desk takes payment for a pending booking (cash, or e-wallet/card at the counter). */
    async recordDeskPayment(booking, staff, method = 'cash') {
        if (!this.METHODS[method]) throw new Error('Choose a payment method.');
        if (booking.status !== 'pending') throw new Error('Only pending bookings can be paid at the desk.');
        Q.payments(booking.id).filter(p => p.status === 'pending').forEach(p => { p.status = 'failed'; });
        const p = { id: Store.nextId('payments'), bookingId: booking.id, ref: (method === 'cash' ? 'CASH-' : 'DESK-') + randHex(10), method, amount: booking.total,
                    status: 'paid', channel: 'desk', createdAt: nowIso(), paidAt: nowIso(), receivedBy: staff.id };
        Store.data.payments.push(p);
        AuditService.log('payment.desk_received', `${p.ref} for ${booking.code} (${money(p.amount)} ${this.METHODS[method]})`, staff.id);
        Store.save();
        await this.sendWebhook({ type: 'payment.paid', reference: p.ref, amount: p.amount, method, sentAt: nowIso() });
        return p;
    },

    refund(p, booking) {
        p.status = 'refunded'; p.refundedAt = nowIso();
        AuditService.log('payment.refunded', `${p.ref} (${money(p.amount)})`, null);
        EventBus.emit('payment.refunded', { payment: p, booking });
    },

    /** Signs the event body and "POSTs" it to the receiver, like a real webhook. */
    async sendWebhook(event) {
        const body = JSON.stringify(event);
        const signature = await sha256(CONFIG.webhookSecret + body);
        IntegrationLog.add('Payment gateway', `Webhook POST /webhooks/payment (${event.type}), signed`);
        await sleep(reduceMotion ? 50 : 300);
        return WebhookReceiver.handle(body, signature);
    },
};

/** WebhookReceiver: our side of the gateway callback. Verifies, de-duplicates, then publishes. */
const WebhookReceiver = {
    async handle(body, signature) {
        if (await sha256(CONFIG.webhookSecret + body) !== signature) { IntegrationLog.add('Webhook', 'Rejected: invalid signature', false); return false; }
        let event;
        try { event = JSON.parse(body); } catch { IntegrationLog.add('Webhook', 'Rejected: bad JSON', false); return false; }
        const p = Store.data.payments.find(x => x.ref === event.reference);
        if (!p || Number(event.amount) !== Number(p.amount)) { IntegrationLog.add('Webhook', 'Rejected: unknown payment or amount mismatch', false); return false; }
        if (p.webhookProcessed) { IntegrationLog.add('Webhook', 'Duplicate event ignored (idempotent)'); return true; }
        p.webhookProcessed = true;
        IntegrationLog.add('Webhook', `Signature verified, ${event.type} accepted`);
        AuditService.log(event.type, `${p.ref} via webhook`, null);
        EventBus.emit(event.type, { payment: p, booking: Q.bookingById(p.bookingId) });
        Store.save();
        return true;
    },
};
