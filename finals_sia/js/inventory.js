/* =====================================================================
   inventory.js: InventoryService
   ---------------------------------------------------------------------
   Two kinds of stock:
     rental: equipment lent out with a reservation (rackets, balls…).
             The fleet stays ours; availability for a time slot = units
             owned − units already reserved on overlapping bookings.
     retail: goods sold at the front-desk POS (water, shuttlecocks…).
             Selling reduces stock and records cost of goods sold.
   Every stock change is recorded as a stock movement, and money-related
   changes are published as events that the AccountingService books.
   ===================================================================== */
'use strict';

const ITEM_CATEGORIES = { rental: 'Rental equipment', retail: 'Retail stock' };
const MOVE_TYPES = {
    restock: ['Restock', 'text-bg-success'], sale: ['Sale', 'text-bg-primary'], adjustment: ['Count adjustment', 'text-bg-warning'],
    opening: ['Opening stock', 'text-bg-secondary'],
};
const ADJUST_REASONS = ['Stock count correction', 'Damaged', 'Lost / missing', 'Found / returned', 'Expired'];

const InventoryService = {
    items() { return Store.data.items; },
    isLow(i) { return i.active && i.qty <= i.reorderLevel; },
    lowStock() { return this.items().filter(i => this.isLow(i)); },
    value(category) { return round2(sum(this.items().filter(i => !category || i.category === category), i => i.qty * i.unitCost)); },

    /** Record a stock movement (positive qty = in, negative = out). */
    move({ item, type, qty, unitCost, ref = '', note = '', userId = null, at }) {
        Store.data.stockMoves.push({ id: Store.nextId('stockMoves'), itemId: item.id, type, qty, unitCost: round2(unitCost), balance: item.qty, ref, note, userId, at: at || nowIso() });
    },
    /** Publish a low-stock alert the first time an item drops to its reorder level. */
    checkLow(item, before) {
        if (item.active && before > item.reorderLevel && item.qty <= item.reorderLevel) EventBus.emit('inventory.low', { item });
    },

    /* ---------------- Rentals (linked to reservations) ---------------- */

    /** Rental items that suit a facility's sport (an empty sports list = suits every facility). */
    rentalItemsFor(facility) {
        return this.items().filter(i => i.active && i.category === 'rental' && (!i.sports || !i.sports.length || i.sports.includes(facility.type)));
    },
    /** Units of an item already reserved on active bookings that overlap the time range (any facility). */
    reserved(itemId, date, start, end, ignoreBookingId = null) {
        return sum(Store.data.bookings.filter(b => b.date === date && b.id !== ignoreBookingId && BookingService.ACTIVE.includes(b.status) && b.start < end && start < b.end),
            b => sum((b.addons || []).filter(a => a.itemId === itemId), a => a.qty));
    },
    available(item, date, start, end) { return Math.max(0, item.qty - this.reserved(item.id, date, start, end)); },

    /**
     * Validate and price the rental add-ons for a reservation.
     * addons: [{itemId, qty}] → { lines: [{itemId, name, qty, price, amount}], total }
     */
    priceAddons(addons, facility, date, start, end) {
        const lines = [];
        for (const a of addons || []) {
            const qty = Number(a.qty);
            if (!qty) continue;
            const item = Q.item(Number(a.itemId));
            if (!item || !item.active || item.category !== 'rental') throw new Error('One of the selected rental items is not available.');
            if (!this.rentalItemsFor(facility).includes(item)) throw new Error(`${item.name} can't be rented with ${facility.name}.`);
            if (!Number.isInteger(qty) || qty < 1 || qty > CONFIG.maxRentalQty) throw new Error(`Rent between 1 and ${CONFIG.maxRentalQty} of each item.`);
            const avail = this.available(item, date, start, end);
            if (qty > avail) throw new Error(`Only ${avail} × ${item.name} left for that time.`);
            lines.push({ itemId: item.id, name: item.name, qty, price: item.price, amount: round2(item.price * qty) });
        }
        return { lines, total: round2(sum(lines, l => l.amount)) };
    },

    /* ---------------- Stock management ---------------- */

    /** Create or update an item. A new item's opening stock is posted as a purchase. */
    saveItem(data, id, user) {
        if (id) {
            const item = Q.item(id);
            Object.assign(item, { name: data.name, sku: data.sku, unit: data.unit, price: data.price, reorderLevel: data.reorderLevel, sports: data.sports, active: data.active });
            AuditService.log('inventory.item_updated', `${item.sku} ${item.name}`, user.id);
            Store.save();
            return item;
        }
        const item = { id: Store.nextId('items'), sku: data.sku, name: data.name, category: data.category, unit: data.unit, qty: 0, unitCost: data.unitCost, price: data.price,
                       reorderLevel: data.reorderLevel, sports: data.sports, active: data.active, createdAt: nowIso() };
        Store.data.items.push(item);
        AuditService.log('inventory.item_created', `${item.sku} ${item.name}`, user.id);
        if (data.openingQty > 0) this.restock(item.id, data.openingQty, data.unitCost, data.paidFrom || '1000', user, 'Opening stock');
        Store.save();
        return item;
    },

    /** Buy stock: quantity up, weighted-average cost updated, purchase posted to accounting. */
    restock(itemId, qty, unitCost, paidFrom, user, note = '') {
        const item = Q.item(itemId);
        if (!item) throw new Error('Item not found.');
        if (!Number.isInteger(qty) || qty < 1 || qty > 10000) throw new Error('Quantity must be 1 to 10,000.');
        if (!(unitCost >= 0 && unitCost <= 1e6)) throw new Error('Enter a valid unit cost.');
        if (!PAID_FROM[paidFrom]) throw new Error('Choose where the money came from.');
        const ref = 'PO-' + randHex(6);
        item.unitCost = item.qty + qty > 0 ? round2((item.qty * item.unitCost + qty * unitCost) / (item.qty + qty)) : unitCost;
        item.qty += qty;
        this.move({ item, type: 'restock', qty, unitCost, ref, note, userId: user.id });
        AuditService.log('inventory.restocked', `${item.name} +${qty} @ ${money(unitCost)} (${ref})`, user.id);
        EventBus.emit('inventory.restocked', { item, qty, unitCost, paidFrom, ref, userId: user.id });
        Store.save();
        return item;
    },

    /** Physical count: set the real quantity; the difference is booked as shrinkage (or a gain). */
    adjust(itemId, countedQty, reason, user, note = '') {
        const item = Q.item(itemId);
        if (!item) throw new Error('Item not found.');
        if (!Number.isInteger(countedQty) || countedQty < 0 || countedQty > 100000) throw new Error('Enter the counted quantity (0 or more).');
        if (!ADJUST_REASONS.includes(reason)) throw new Error('Choose a reason.');
        const delta = countedQty - item.qty;
        if (delta === 0) throw new Error('The count matches the system. Nothing to adjust.');
        if (item.category === 'rental' && delta < 0) {
            const inUse = Math.max(...[0, ...Array.from({ length: 24 }, (_, h) => this.reserved(item.id, todayStr(), h, h + 1))]);
            if (countedQty < inUse) throw new Error(`${inUse} unit(s) are reserved today; the count can't go below that.`);
        }
        const before = item.qty, ref = 'ADJ-' + randHex(6);
        item.qty = countedQty;
        this.move({ item, type: 'adjustment', qty: delta, unitCost: item.unitCost, ref, note: `${reason}${note ? ': ' + note : ''}`, userId: user.id });
        AuditService.log('inventory.adjusted', `${item.name}: ${before} → ${countedQty} (${reason})`, user.id);
        EventBus.emit('inventory.adjusted', { item, delta, unitCost: item.unitCost, reason, ref, userId: user.id });
        this.checkLow(item, before);
        Store.save();
        return item;
    },

    /** Point-of-sale checkout. cart: [{itemId, qty}] → sale record. */
    sell(cart, method, user, customerName = '') {
        if (!PaymentGatewayMock.METHODS[method]) throw new Error('Choose a payment method.');
        const lines = [];
        for (const c of cart) {
            const item = Q.item(Number(c.itemId)), qty = Number(c.qty);
            if (!item || !item.active || item.category !== 'retail') throw new Error('An item in the cart is not for sale.');
            if (!Number.isInteger(qty) || qty < 1) throw new Error('Invalid quantity.');
            if (qty > item.qty) throw new Error(`Only ${item.qty} × ${item.name} in stock.`);
            lines.push({ item, qty });
        }
        if (!lines.length) throw new Error('The cart is empty.');
        const sale = { id: Store.nextId('sales'), code: 'POS-' + randHex(6), lines: [], total: 0, cost: 0, method, staffId: user.id, customerName: customerName.slice(0, 60), at: nowIso() };
        for (const { item, qty } of lines) {
            const before = item.qty;
            item.qty -= qty;
            sale.lines.push({ itemId: item.id, name: item.name, qty, price: item.price, cost: item.unitCost, amount: round2(item.price * qty) });
            this.move({ item, type: 'sale', qty: -qty, unitCost: item.unitCost, ref: sale.code, userId: user.id });
            this.checkLow(item, before);
        }
        sale.total = round2(sum(sale.lines, l => l.amount));
        sale.cost = round2(sum(sale.lines, l => l.cost * l.qty));
        Store.data.sales.push(sale);
        AuditService.log('pos.sale', `${sale.code} ${money(sale.total)} via ${PaymentGatewayMock.METHODS[method]}`, user.id);
        IntegrationLog.add('Inventory', `Stock reduced for ${sale.lines.length} item(s) in ${sale.code}`);
        EventBus.emit('sale.completed', { sale });
        Store.save();
        return sale;
    },
};
