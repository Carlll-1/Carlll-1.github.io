/* =====================================================================
   auth.js: Auth module (accounts, salted SHA-256 passwords, session)
   Passwords are never stored: only sha256(salt + ':' + password).
   ===================================================================== */
'use strict';

const Auth = {
    currentId() { return Number(Safe.get(CONFIG.sessionKey)) || null; },
    user() { const id = this.currentId(); return id && Store.data ? Q.user(id) : null; },
    async hash(salt, password) { return sha256(salt + ':' + password); },

    async login(email, password) {
        email = email.trim().toLowerCase();
        const u = Store.data.users.find(x => x.email === email && !x.noLogin);
        const hash = await this.hash(u ? u.salt : 'no-user', password);   // always hash: same timing either way
        if (!u || hash !== u.passwordHash) { AuditService.log('auth.login_failed', email, null); Store.save(); return null; }
        Safe.set(CONFIG.sessionKey, String(u.id));
        AuditService.log('auth.login', u.email, u.id); Store.save();
        return u;
    },

    logout() {
        const u = this.user();
        if (u) { AuditService.log('auth.logout', u.email, u.id); Store.save(); }
        Safe.remove(CONFIG.sessionKey);
    },

    async register({ name, email, phone, password }) {
        email = email.toLowerCase();
        if (Store.data.users.some(u => u.email === email)) throw new Error('An account with this email already exists.');
        const salt = randHex(16);
        const u = { id: Store.nextId('users'), name, email, phone, role: 'customer', salt, passwordHash: await this.hash(salt, password), createdAt: nowIso() };
        Store.data.users.push(u);
        Safe.set(CONFIG.sessionKey, String(u.id));
        AuditService.log('user.registered', email, u.id); Store.save();
        return u;
    },

    async changePassword(user, current, next) {
        if (await this.hash(user.salt, current) !== user.passwordHash) throw new Error('Your current password is incorrect.');
        user.salt = randHex(16);
        user.passwordHash = await this.hash(user.salt, next);
        AuditService.log('user.password_changed', user.email, user.id); Store.save();
    },
};
