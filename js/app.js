/* =========================================================
   js/app.js - تهيئة التطبيق، الدخول، الصلاحيات، والساعة (12 ساعة)
   ========================================================= */

window.App = {
  currentUser: null,
  activeTab: 'pos',

  async boot() {
    try {
      await DB.init();
      POSModule.init();
      ReturnsModule.init();
      AdminModule.init();
      this.bindCoreEvents();
      this.startClock();
      this.populateLoginUsers();

      document.getElementById('bootOverlay').classList.add('hidden');
      document.getElementById('loginScreen').classList.remove('hidden');
    } catch (err) {
      console.error(err);
      document.getElementById('bootStatus').textContent = 'فشل تحميل محرك SQLite. تأكد من الاتصال بالإنترنت لتحميل مكتبة sql.js.';
    }
  },

  bindCoreEvents() {
    document.getElementById('btnLoginSubmit').addEventListener('click', () => this.attemptLogin());
    document.getElementById('loginPinInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.attemptLogin();
    });
    document.getElementById('btnLogout').addEventListener('click', () => this.logout());

    document.getElementById('mainNav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-btn');
      if (!btn) return;
      this.switchTab(btn.dataset.tab);
    });
  },

  populateLoginUsers() {
    const users = DB.all('SELECT id, name, role, active FROM users ORDER BY id ASC');
    const roleLabels = { admin: 'مدير', supervisor: 'مشرف', accountant: 'محاسب', cashier: 'كاشير' };
    document.getElementById('loginUserSelect').innerHTML = users.map(u =>
      `<option value="${u.id}">${this.esc(u.name)} (${roleLabels[u.role] || u.role})${u.active ? '' : ' - موقوف'}</option>`
    ).join('');
    document.getElementById('loginShopName').textContent = this.getShopName();
    document.getElementById('headerShopName').textContent = this.getShopName();
  },

  async attemptLogin() {
    const uid = parseInt(document.getElementById('loginUserSelect').value, 10);
    const pin = document.getElementById('loginPinInput').value.trim();
    const errEl = document.getElementById('loginError');
    const u = DB.get('SELECT * FROM users WHERE id = ?', [uid]);

    if (!u || !u.active || u.pin !== pin) {
      errEl.classList.remove('hidden');
      if (u) {
        DB.logAudit('LOGIN', 'LOGIN_FAILED', `محاولة دخول فاشلة للحساب (${u.name})`, '', '', u);
        await DB.persist();
      }
      return;
    }

    errEl.classList.add('hidden');
    this.currentUser = {
      ...u,
      perms: JSON.parse(u.permissions_json || '[]')
    };
    DB.logAudit('LOGIN', 'LOGIN_SUCCESS', `تسجيل دخول ناجح للموظف (${u.name})`);
    await DB.persist();

    document.getElementById('loginPinInput').value = '';
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    document.getElementById('currentUserBadge').textContent = `👤 ${u.name}`;

    this.applyPermissionsToUI();
    this.openFirstAllowedTab();
    this.refreshAll();
  },

  reloadCurrentUser() {
    if (!this.currentUser) return;
    let u = DB.get('SELECT * FROM users WHERE id = ?', [this.currentUser.id]);
    if (!u) {
      u = DB.get('SELECT * FROM users WHERE name = ?', [this.currentUser.name]);
    }
    if (u && u.active) {
      this.currentUser = { ...u, perms: JSON.parse(u.permissions_json || '[]') };
      document.getElementById('currentUserBadge').textContent = `👤 ${u.name}`;
    }
  },

  async logout() {
    if (this.currentUser) {
      DB.logAudit('LOGIN', 'LOGOUT', `تسجيل خروج الموظف (${this.currentUser.name})`);
      await DB.persist();
    }
    this.currentUser = null;
    document.getElementById('appShell').classList.add('hidden');
    this.populateLoginUsers();
    document.getElementById('loginScreen').classList.remove('hidden');
  },

  hasPerm(permKey) {
    if (!this.currentUser) return false;
    return this.currentUser.perms.includes(permKey);
  },

  applyPermissionsToUI() {
    document.querySelectorAll('.perm-el').forEach(el => {
      const req = el.dataset.perm;
      el.classList.toggle('hidden', !this.hasPerm(req));
    });
    this.applyCostVisibility();
  },

  applyCostVisibility() {
    const canSeeCost = this.hasPerm('view_costs');
    document.querySelectorAll('.cost-col').forEach(el => {
      el.style.display = canSeeCost ? '' : 'none';
    });
  },

  openFirstAllowedTab() {
    const firstBtn = document.querySelector('#mainNav .nav-btn:not(.hidden)');
    if (firstBtn) this.switchTab(firstBtn.dataset.tab);
  },

  switchTab(tabName) {
    const navBtn = document.querySelector(`#mainNav .nav-btn[data-tab="${tabName}"]`);
    if (navBtn && navBtn.classList.contains('hidden')) {
      this.toast('ليس لديك صلاحية فتح هذا القسم', 'error');
      return;
    }
    this.activeTab = tabName;
    document.querySelectorAll('#mainNav .nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tabName}`));
    this.refreshActiveTab();
  },

  refreshAll() {
    const openShift = this.getOpenShift();
    const pill = document.getElementById('shiftStatusPill');
    if (openShift) {
      pill.textContent = `اليومية #${openShift.id} مفتوحة`;
      pill.className = 'pill pill-success';
    } else {
      pill.textContent = 'اليومية مغلقة';
      pill.className = 'pill pill-danger';
    }
    AdminModule.populateProductSelects();
    this.refreshActiveTab();
    POSModule.updateHeldOrdersBadge();
  },

  refreshActiveTab() {
    if (this.activeTab === 'pos') POSModule.refresh();
    if (this.activeTab === 'returns') ReturnsModule.refresh();
    if (this.activeTab === 'shift') AdminModule.renderShiftTab();
    if (this.activeTab === 'prices') AdminModule.renderPrices();
    if (this.activeTab === 'purchases') AdminModule.renderPurchases();
    if (this.activeTab === 'waste') AdminModule.renderWaste();
    if (this.activeTab === 'reports') AdminModule.renderReports();
    if (this.activeTab === 'audit') AdminModule.renderAuditLog();
    if (this.activeTab === 'users') AdminModule.renderUsersTab();
  },

  getOpenShift() {
    return DB.get("SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1");
  },

  getShopName() {
    const r = DB.get("SELECT value FROM settings WHERE key = 'shop_name'");
    return r ? r.value : 'خيرات السوق للخضار والفاكهة';
  },

  // تنسيق التاريخ والوقت بنظام 12 ساعة (ص / م)
  formatDateTime12(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (isNaN(d)) return isoStr;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    let hours = d.getHours();
    const mins = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'م' : 'ص';
    hours = hours % 12 || 12;
    return `${yyyy}/${mm}/${dd} - ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
  },

  startClock() {
    const tick = () => {
      const now = new Date();
      let h = now.getHours();
      const m = String(now.getMinutes()).padStart(2, '0');
      const s = String(now.getSeconds()).padStart(2, '0');
      const ampm = h >= 12 ? 'م' : 'ص';
      h = h % 12 || 12;
      const el = document.getElementById('liveClock');
      if (el) el.textContent = `🕒 ${String(h).padStart(2, '0')}:${m}:${s} ${ampm}`;
    };
    tick();
    setInterval(tick, 1000);
  },

  esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  },

  toast(msg, type = 'info') {
    const box = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }
};

window.addEventListener('DOMContentLoaded', () => App.boot());
