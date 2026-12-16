/* =====================================================================
   wiring.js: the integration layer
   ---------------------------------------------------------------------
   Which module reacts to which event. Modules never call each other for
   these side effects; they publish an event and every subscriber runs.

     Reservation ─┐                 ┌─► Booking confirmed
     Payment  ────┼─► EventBus ─────┼─► Notification (email)
     Inventory ───┤                 ├─► Accounting (journal entry)
     Front desk ──┘                 └─► Low-stock alerts
   ===================================================================== */
'use strict';

// Payments (online gateway webhook, or front-desk payment)
EventBus.on('payment.paid', ({ booking }) => BookingService.confirm(booking));
EventBus.on('payment.paid', ({ payment, booking }) => NotificationService.bookingConfirmed(booking, payment));
EventBus.on('payment.paid', ({ payment, booking }) => AccountingService.postBookingPayment(payment, booking));
EventBus.on('payment.failed', ({ booking }) => NotificationService.paymentFailed(booking));
EventBus.on('payment.refunded', ({ payment, booking }) => AccountingService.reverseBookingPayment(payment, booking));

// Reservations
EventBus.on('booking.cancelled', ({ booking, refunded }) => NotificationService.bookingCancelled(booking, refunded));
EventBus.on('checkin.created', ({ booking }) => NotificationService.checkedIn(booking));

// Inventory → Accounting
EventBus.on('sale.completed', ({ sale }) => AccountingService.postSale(sale));
EventBus.on('inventory.restocked', e => AccountingService.postRestock(e));
EventBus.on('inventory.adjusted', e => AccountingService.postAdjustment(e));
EventBus.on('inventory.low', ({ item }) => {
    NotificationService.lowStock(item);
    AuditService.log('inventory.low_stock', `${item.name}: ${item.qty} left (reorder at ${item.reorderLevel})`, null);
});
