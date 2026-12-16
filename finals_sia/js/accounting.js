/* =====================================================================
   accounting.js: AccountingService (double-entry bookkeeping)
   ---------------------------------------------------------------------
   Every money event becomes a balanced journal entry (total debits =
   total credits). Other modules never write to the journal directly:
   they publish events (payment.paid, sale.completed, inventory.restocked…)
   and wiring.js routes them here.

   Reports built from the journal:
     General ledger  · Trial balance · Income statement · Balance sheet
   ===================================================================== */
'use strict';

/** Chart of accounts: code → [name, type]. Asset & expense accounts are debit-normal. */
const ACCOUNTS = {
    '1000': ['Cash on Hand', 'asset'],
    '1010': ['E-wallet / Card Clearing', 'asset'],
    '1200': ['Merchandise Inventory', 'asset'],
    '1500': ['Rental Equipment', 'asset'],
    '3000': ["Owner's Capital", 'equity'],
    '4000': ['Facility Revenue', 'revenue'],
    '4010': ['Equipment Rental Revenue', 'revenue'],
    '4020': ['Merchandise Sales', 'revenue'],
    '5000': ['Cost of Goods Sold', 'expense'],
    '5010': ['Inventory Shrinkage', 'expense'],
    '5100': ['Utilities Expense', 'expense'],
    '5110': ['Repairs & Maintenance', 'expense'],
    '5120': ['Salaries & Wages', 'expense'],
    '5130': ['Supplies Expense', 'expense'],
};
const EXPENSE_ACCOUNTS = ['5100', '5110', '5120', '5130'];
const PAID_FROM = { '1000': 'Cash on Hand', '1010': 'E-wallet / Card Clearing' };
const JOURNAL_SOURCES = {
    opening: 'Opening balance', payment: 'Booking payment', refund: 'Refund', sale: 'POS sale',
    restock: 'Stock purchase', adjustment: 'Stock adjustment', expense: 'Expense',
};

const AccountingService = {
    name: code => ACCOUNTS[code] ? ACCOUNTS[code][0] : code,
    type: code => ACCOUNTS[code] ? ACCOUNTS[code][1] : null,
    debitNormal: code => ['asset', 'expense'].includes(ACCOUNTS[code] && ACCOUNTS[code][1]),
    cashAccount: method => method === 'cash' ? '1000' : '1010',

    /* ---------------- Posting ---------------- */

    /** Post a balanced entry. lines: [{account, debit?, credit?}]. Throws if unbalanced. */
    post({ date = todayStr(), description, source, ref = '', lines, userId = null, at }) {
        lines = lines.map(l => ({ account: l.account, debit: round2(l.debit), credit: round2(l.credit) })).filter(l => l.debit || l.credit);
        if (!lines.length) throw new Error('Journal entry has no amounts.');
        if (lines.some(l => !ACCOUNTS[l.account] || l.debit < 0 || l.credit < 0)) throw new Error('Invalid account or negative amount.');
        const dr = round2(sum(lines, l => l.debit)), cr = round2(sum(lines, l => l.credit));
        if (Math.abs(dr - cr) > 0.005) throw new Error(`Entry not balanced: debits ${money(dr)} vs credits ${money(cr)}.`);
        const id = Store.nextId('journal');
        const entry = { id, no: 'JE-' + String(id).padStart(5, '0'), date, description, source, ref, lines, createdBy: userId, createdAt: at || nowIso(), exportedAt: null };
        Store.data.journal.push(entry);
        IntegrationLog.add('Accounting', `${entry.no}: ` + lines.map(l => l.debit ? `Dr ${this.name(l.account)} ${money(l.debit)}` : `Cr ${this.name(l.account)} ${money(l.credit)}`).join(' / '));
        return entry;
    },
    hasEntry(source, ref) { return Store.data.journal.some(e => e.source === source && e.ref === ref); },
    dateOf(at) { return toDateStr(at ? new Date(at) : new Date()); },

    /** Booking paid: Dr Cash/E-wallet; Cr Facility Revenue (+ Cr Equipment Rental Revenue). */
    postBookingPayment(p, b, at) {
        if (this.hasEntry('payment', p.ref)) return null;    // idempotent
        const rentals = round2(b.addonsAmount || 0), court = round2(p.amount - rentals);
        return this.post({ date: this.dateOf(at || p.paidAt), at, source: 'payment', ref: p.ref, description: `Booking ${b.code} paid via ${PaymentGatewayMock.METHODS[p.method]}`,
            lines: [{ account: this.cashAccount(p.method), debit: p.amount }, { account: '4000', credit: court }, { account: '4010', credit: rentals }] });
    },
    /** Booking refunded: the exact reverse of the payment entry. */
    reverseBookingPayment(p, b) {
        if (this.hasEntry('refund', p.ref)) return null;
        const rentals = round2(b.addonsAmount || 0), court = round2(p.amount - rentals);
        return this.post({ source: 'refund', ref: p.ref, description: `Refund for cancelled booking ${b.code}`,
            lines: [{ account: '4000', debit: court }, { account: '4010', debit: rentals }, { account: this.cashAccount(p.method), credit: p.amount }] });
    },
    /** POS sale: Dr Cash/E-wallet, Cr Merchandise Sales; and Dr COGS, Cr Inventory (at cost). */
    postSale(sale, at) {
        if (this.hasEntry('sale', sale.code)) return null;
        return this.post({ date: this.dateOf(at || sale.at), at, source: 'sale', ref: sale.code, userId: sale.staffId, description: `POS sale ${sale.code} (${sale.lines.length} item${sale.lines.length > 1 ? 's' : ''})`,
            lines: [{ account: this.cashAccount(sale.method), debit: sale.total }, { account: '4020', credit: sale.total }, { account: '5000', debit: sale.cost }, { account: '1200', credit: sale.cost }] });
    },
    /** Stock bought: Dr Merchandise Inventory or Rental Equipment, Cr the account it was paid from. */
    postRestock({ item, qty, unitCost, paidFrom, ref, userId, at }) {
        const amount = round2(qty * unitCost);
        if (!amount) return null;
        return this.post({ date: this.dateOf(at), at, source: 'restock', ref, userId, description: `Bought ${qty} × ${item.name} @ ${money(unitCost)}`,
            lines: [{ account: item.category === 'rental' ? '1500' : '1200', debit: amount }, { account: paidFrom, credit: amount }] });
    },
    /** Stock count difference: loss → Dr Shrinkage, Cr asset; gain → the reverse. */
    postAdjustment({ item, delta, unitCost, reason, ref, userId }) {
        const amount = round2(Math.abs(delta) * unitCost);
        if (!amount) return null;
        const asset = item.category === 'rental' ? '1500' : '1200';
        const lines = delta < 0 ? [{ account: '5010', debit: amount }, { account: asset, credit: amount }] : [{ account: asset, debit: amount }, { account: '5010', credit: amount }];
        return this.post({ source: 'adjustment', ref, userId, description: `${item.name}: ${delta > 0 ? '+' : ''}${delta} (${reason})`, lines });
    },
    /** Operating expense paid from cash or e-wallet. */
    postExpense({ account, amount, paidFrom, description, date, userId, at }) {
        if (!EXPENSE_ACCOUNTS.includes(account)) throw new Error('Choose an expense account.');
        if (!PAID_FROM[paidFrom]) throw new Error('Choose where the money came from.');
        return this.post({ date, at, source: 'expense', ref: 'EXP-' + randHex(6), userId, description, lines: [{ account, debit: amount }, { account: paidFrom, credit: amount }] });
    },

    /* ---------------- Reports ---------------- */

    entries(from, to) { return Store.data.journal.filter(e => (!from || e.date >= from) && (!to || e.date <= to)); },

    /** Totals per account for a period → { code: {debit, credit, balance} } (balance on the normal side). */
    balances(from, to) {
        const map = {};
        Object.keys(ACCOUNTS).forEach(c => { map[c] = { debit: 0, credit: 0, balance: 0 }; });
        for (const e of this.entries(from, to)) for (const l of e.lines) { map[l.account].debit += l.debit; map[l.account].credit += l.credit; }
        Object.entries(map).forEach(([c, v]) => { v.debit = round2(v.debit); v.credit = round2(v.credit); v.balance = round2(this.debitNormal(c) ? v.debit - v.credit : v.credit - v.debit); });
        return map;
    },

    /** Trial balance up to a date: each account's net balance in the debit or credit column. */
    trialBalance(asOf) {
        const b = this.balances(null, asOf);
        const rows = Object.keys(ACCOUNTS).filter(c => b[c].debit || b[c].credit).map(c => {
            const net = round2(b[c].debit - b[c].credit);
            return { code: c, name: this.name(c), type: this.type(c), debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
        });
        const debit = round2(sum(rows, r => r.debit)), credit = round2(sum(rows, r => r.credit));
        return { rows, debit, credit, balanced: Math.abs(debit - credit) < 0.005 };
    },

    /** Income statement for a period. */
    incomeStatement(from, to) {
        const b = this.balances(from, to);
        const pick = type => Object.keys(ACCOUNTS).filter(c => this.type(c) === type && b[c].balance).map(c => ({ code: c, name: this.name(c), amount: b[c].balance }));
        const revenue = pick('revenue'), expenses = pick('expense');
        const totalRevenue = round2(sum(revenue, r => r.amount)), totalExpenses = round2(sum(expenses, r => r.amount));
        const grossMerch = round2((b['4020'].balance) - (b['5000'].balance));
        return { from, to, revenue, expenses, totalRevenue, totalExpenses, net: round2(totalRevenue - totalExpenses), grossMerch };
    },

    /** Balance sheet as of a date. Current earnings = all revenue − all expenses so far. */
    balanceSheet(asOf) {
        const b = this.balances(null, asOf);
        const pick = type => Object.keys(ACCOUNTS).filter(c => this.type(c) === type && b[c].balance).map(c => ({ code: c, name: this.name(c), amount: b[c].balance }));
        const assets = pick('asset'), liabilities = pick('liability'), equity = pick('equity');
        const earnings = round2(sum(Object.keys(ACCOUNTS).filter(c => this.type(c) === 'revenue'), c => b[c].balance) - sum(Object.keys(ACCOUNTS).filter(c => this.type(c) === 'expense'), c => b[c].balance));
        const totalAssets = round2(sum(assets, r => r.amount));
        const totalLE = round2(sum(liabilities, r => r.amount) + sum(equity, r => r.amount) + earnings);
        return { asOf, assets, liabilities, equity, earnings, totalAssets, totalLE, balanced: Math.abs(totalAssets - totalLE) < 0.005 };
    },

    /** General ledger for one account: opening balance + each posting with a running balance. */
    ledger(code, from, to) {
        const sign = this.debitNormal(code) ? 1 : -1;
        const opening = from ? this.balances(null, addDays(from, -1))[code].balance : 0;
        let running = opening;
        const rows = [];
        const list = this.entries(from, to).slice().sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
        for (const e of list) for (const l of e.lines) {
            if (l.account !== code) continue;
            running = round2(running + sign * (l.debit - l.credit));
            rows.push({ entry: e, debit: l.debit, credit: l.credit, balance: running });
        }
        return { code, opening, closing: running, rows };
    },

    /* ---------------- Exports ---------------- */
    exportJournal(actor, from, to) {
        const stamp = nowIso();
        const rows = [['Entry No', 'Date', 'Source', 'Reference', 'Description', 'Account Code', 'Account', 'Debit', 'Credit']];
        for (const e of this.entries(from, to)) {
            for (const l of e.lines) rows.push([e.no, e.date, JOURNAL_SOURCES[e.source] || e.source, e.ref, e.description, l.account, this.name(l.account), l.debit.toFixed(2), l.credit.toFixed(2)]);
            if (!e.exportedAt) e.exportedAt = stamp;
        }
        downloadCSV(`journal-${from || 'start'}-to-${to || todayStr()}.csv`, rows);
        AuditService.log('accounting.exported', `Journal CSV, ${rows.length - 1} lines`, actor.id); Store.save();
    },
    exportTrialBalance(actor, asOf) {
        const tb = this.trialBalance(asOf);
        const rows = [['Code', 'Account', 'Type', 'Debit', 'Credit'], ...tb.rows.map(r => [r.code, r.name, r.type, r.debit.toFixed(2), r.credit.toFixed(2)]), ['', 'TOTAL', '', tb.debit.toFixed(2), tb.credit.toFixed(2)]];
        downloadCSV(`trial-balance-${asOf}.csv`, rows);
        AuditService.log('accounting.exported', `Trial balance as of ${asOf}`, actor.id); Store.save();
    },
    exportIncomeStatement(actor, from, to) {
        const s = this.incomeStatement(from, to);
        const rows = [['Section', 'Account', 'Amount'], ...s.revenue.map(r => ['Revenue', r.name, r.amount.toFixed(2)]), ['Revenue', 'Total revenue', s.totalRevenue.toFixed(2)],
            ...s.expenses.map(r => ['Expenses', r.name, r.amount.toFixed(2)]), ['Expenses', 'Total expenses', s.totalExpenses.toFixed(2)], ['', 'NET INCOME', s.net.toFixed(2)]];
        downloadCSV(`income-statement-${from}-to-${to}.csv`, rows);
        AuditService.log('accounting.exported', `Income statement ${from} to ${to}`, actor.id); Store.save();
    },
};

/** Save rows as a CSV download. Cells starting with = + - @ are prefixed so spreadsheets don't run them. */
function downloadCSV(filename, rows) {
    const cell = v => {
        let s = String(v ?? '');
        if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}
