/* =========================================================
   js/db.js - محرك SQLite 3 + الربط التلقائي بمسار ثابت (Server / Local Handle / IndexedDB)
   ========================================================= */

window.DB_CONFIG = {
  phpEndpoint: 'api_db.php',
  pythonEndpoint: '/api/db',
  autoDetectServer: true
};

window.PERMISSIONS_LIST = [
  { key: 'pos_sell',         label: '🛒 البيع على شاشة الكاشير' },
  { key: 'pos_discount',     label: '🏷️ عمل خصم على الفواتير' },
  { key: 'pos_hold',         label: '⏸ تعليق واسترجاع الفواتير' },
  { key: 'pos_return',       label: '↩️ تسجيل مرتجعات المبيعات' },
  { key: 'shift_manage',     label: '💵 فتح وقفل اليومية والمصاريف' },
  { key: 'prices_edit',      label: '✏️ تعديل الأسعار اليومية والأصناف' },
  { key: 'purchases_manage', label: '🚚 تسجيل المشتريات والتوريد' },
  { key: 'waste_manage',     label: '🗑️ تسجيل الهالك والفرز' },
  { key: 'view_costs',       label: '👁️ رؤية أسعار التكلفة والأرباح' },
  { key: 'reports_view',     label: '📊 عرض التقارير المالية' },
  { key: 'audit_view',       label: '🛡️ الاطلاع على سجل الرقابة' },
  { key: 'users_manage',     label: '👥 إدارة الموظفين والصلاحيات' },
  { key: 'db_manage',        label: '🗄️ إدارة SQLite ومستكشف SQL' }
];

window.ROLE_PRESETS = {
  admin: {
    max_discount_pct: 100,
    perms: ['pos_sell','pos_discount','pos_hold','pos_return','shift_manage','prices_edit','purchases_manage','waste_manage','view_costs','reports_view','audit_view','users_manage','db_manage']
  },
  supervisor: {
    max_discount_pct: 15,
    perms: ['pos_sell','pos_discount','pos_hold','pos_return','shift_manage','prices_edit','purchases_manage','waste_manage']
  },
  accountant: {
    max_discount_pct: 0,
    perms: ['purchases_manage','waste_manage','view_costs','reports_view','audit_view']
  },
  cashier: {
    max_discount_pct: 5,
    perms: ['pos_sell','pos_discount','pos_hold','shift_manage']
  }
};

window.DB = {
  SQL: null,
  db: null,
  fileHandle: null,
  savedHandlePending: null,
  manualImportedFileName: null,
  serverEndpoint: null,
  serverFixedPath: '',
  storageMode: 'indexeddb', // 'server' | 'file_handle' | 'indexeddb'

  // التحقق الإجباري: هل تم اختيار وربط ملف قاعدة البيانات؟
  isShiftDbReady() {
    if (this.storageMode === 'server') return true;
    if (this.fileHandle) return true;
    // للمتصفحات التي لا تدعم الربط الحي بالملفات (مثل الموبايل أو Firefox)
    if (!window.showOpenFilePicker && this.manualImportedFileName) return true;
    return false;
  },

  getLinkedFileLabel() {
    if (this.storageMode === 'server') return this.serverFixedPath || 'data/fruit_veg_store.db';
    if (this.fileHandle) return this.fileHandle.name;
    if (this.manualImportedFileName) return `${this.manualImportedFileName} (محمّل للجلسة)`;
    return '';
  },
  IDB_NAME: 'FruitVegSQLiteModularDB',
  IDB_STORE: 'sqlite_files',

  getApiHeaders() {
    const key = localStorage.getItem('pos_api_secret_key') || '';
    return key ? { 'X-POS-Key': key } : {};
  },

  async init() {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
    this.SQL = await initSqlJs({
      locateFile: (file) => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${file}`
    });

    // 1. الاكتشاف التلقائي لخادم المسار الثابت (PHP أو Python)
    const serverReady = await this.detectFixedPathServer();
    if (serverReady) {
      const serverBytes = await this.fetchFromServer();
      if (serverBytes && serverBytes.byteLength >= 100) {
        this.db = new this.SQL.Database(new Uint8Array(serverBytes));
        this.ensureSchema();
        await this.saveToIndexedDB(this.db.export());
        this.updateDbStatusUI();
        return;
      }
      const cached = await this.loadFromIndexedDB();
      if (cached) {
        this.db = new this.SQL.Database(new Uint8Array(cached));
        this.ensureSchema();
      } else {
        this.db = new this.SQL.Database();
        this.ensureSchema();
        this.seedDefaults();
      }
      await this.persist();
      this.updateDbStatusUI();
      return;
    }

    // 2. فحص وجود مرجع ملف محلي محفوظ مسبقاً (FileSystemFileHandle)
    const rememberedHandle = await this.loadHandleFromIndexedDB();
    if (rememberedHandle) {
      try {
        const perm = await rememberedHandle.queryPermission({ mode: 'readwrite' });
        if (perm === 'granted') {
          const file = await rememberedHandle.getFile();
          const buf = await file.arrayBuffer();
          if (buf.byteLength >= 100) {
            this.db = new this.SQL.Database(new Uint8Array(buf));
            this.ensureSchema();
            this.fileHandle = rememberedHandle;
            this.storageMode = 'file_handle';
            await this.saveToIndexedDB(this.db.export());
            this.updateDbStatusUI();
            return;
          }
        } else {
          this.savedHandlePending = rememberedHandle;
        }
      } catch (e) {
        console.warn('تعذر فحص مرجع الملف المحفوظ:', e);
      }
    }

    // 3. التحميل من IndexedDB
    const savedBytes = await this.loadFromIndexedDB();
    if (savedBytes) {
      this.db = new this.SQL.Database(new Uint8Array(savedBytes));
      this.ensureSchema();
    } else {
      this.db = new this.SQL.Database();
      this.ensureSchema();
      this.seedDefaults();
      await this.persist();
    }
    this.updateDbStatusUI();
  },

  async detectFixedPathServer() {
    if (!DB_CONFIG.autoDetectServer) return false;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return false;

    const candidates = [DB_CONFIG.pythonEndpoint, DB_CONFIG.phpEndpoint];
    for (const ep of candidates) {
      try {
        const res = await fetch(`${ep}?action=ping`, { headers: this.getApiHeaders(), cache: 'no-store' });
        if (res.status === 401) {
          const entered = prompt('خادم قاعدة البيانات محمي بمفتاح أمان (API_SECRET_KEY). أدخل المفتاح:');
          if (entered) {
            localStorage.setItem('pos_api_secret_key', entered.trim());
            const retry = await fetch(`${ep}?action=ping`, { headers: this.getApiHeaders(), cache: 'no-store' });
            if (retry.ok) {
              const info = await retry.json();
              if (info && info.ok) {
                this.serverEndpoint = ep;
                this.serverFixedPath = info.path || 'data/fruit_veg_store.db';
                this.storageMode = 'server';
                return true;
              }
            }
          }
          continue;
        }
        if (!res.ok) continue;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) continue;
        const info = await res.json();
        if (info && info.ok) {
          this.serverEndpoint = ep;
          this.serverFixedPath = info.path || 'data/fruit_veg_store.db';
          this.storageMode = 'server';
          return true;
        }
      } catch (e) {}
    }
    return false;
  },

  async fetchFromServer() {
    if (!this.serverEndpoint) return null;
    try {
      const res = await fetch(`${this.serverEndpoint}?action=load`, {
        headers: this.getApiHeaders(),
        cache: 'no-store'
      });
      if (res.status === 204 || !res.ok) return null;
      return await res.arrayBuffer();
    } catch (e) {
      console.warn('فشل تحميل SQLite من المسار الثابت:', e);
      return null;
    }
  },

  async pushToServer(uint8Array) {
    if (!this.serverEndpoint) return false;
    try {
      const res = await fetch(`${this.serverEndpoint}?action=save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...this.getApiHeaders()
        },
        body: uint8Array
      });
      if (!res.ok) return false;
      const json = await res.json();
      return !!(json && json.ok);
    } catch (e) {
      console.warn('تعذر الاتصال بخادم المسار الثابت:', e);
      return false;
    }
  },

  async reconnectRememberedFile() {
    if (!this.savedHandlePending) return false;
    try {
      const perm = await this.savedHandlePending.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        App.toast('لم يتم منح إذن الكتابة للملف الثابت', 'warn');
        return false;
      }
      const file = await this.savedHandlePending.getFile();
      const buf = await file.arrayBuffer();
      if (buf.byteLength >= 100) {
        this.db = new this.SQL.Database(new Uint8Array(buf));
        this.ensureSchema();
        await this.saveToIndexedDB(this.db.export());
      } else {
        const writable = await this.savedHandlePending.createWritable();
        await writable.write(this.db.export());
        await writable.close();
      }
      this.fileHandle = this.savedHandlePending;
      this.savedHandlePending = null;
      this.storageMode = 'file_handle';
      this.updateDbStatusUI();
      if (window.App) {
        App.toast(`تم تفعيل الربط التلقائي بملف ${this.fileHandle.name}`, 'success');
        if (App.currentUser) {
          App.reloadCurrentUser();
          App.applyPermissionsToUI();
          App.refreshAll();
        } else {
          App.populateLoginUsers();
        }
      }
      return true;
    } catch (e) {
      App.toast('تعذر إعادة الربط بالملف المحفوظ؛ يمكنك اختياره مجدداً من نافذة SQLite', 'error');
      return false;
    }
  },

  async forgetRememberedFile() {
    this.fileHandle = null;
    this.savedHandlePending = null;
    this.manualImportedFileName = null;
    if (this.storageMode === 'file_handle') this.storageMode = 'indexeddb';
    await this.deleteHandleFromIndexedDB();
    this.updateDbStatusUI();
    if (window.App) {
      App.toast('تم إلغاء حفظ مسار الملف المحلي', 'info');
      if (App.currentUser) App.refreshAll();
    }
  },

  ensureSchema() {
    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.run(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        pin TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'cashier',
        active INTEGER NOT NULL DEFAULT 1,
        permissions_json TEXT NOT NULL,
        max_discount_pct REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'كيلو',
        emoji TEXT DEFAULT '🥬',
        cost_price REAL NOT NULL DEFAULT 0,
        sell_price REAL NOT NULL DEFAULT 0,
        stock REAL NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        opened_at TEXT NOT NULL,
        closed_at TEXT,
        opened_by TEXT NOT NULL,
        closed_by TEXT,
        opening_cash REAL NOT NULL DEFAULT 0,
        expected_cash REAL DEFAULT 0,
        actual_cash REAL DEFAULT 0,
        variance REAL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'open'
      );

      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        user_id INTEGER,
        user_name TEXT NOT NULL,
        subtotal REAL NOT NULL,
        discount_pct REAL NOT NULL DEFAULT 0,
        discount_amount REAL NOT NULL DEFAULT 0,
        total REAL NOT NULL,
        paid REAL NOT NULL,
        change_amount REAL NOT NULL DEFAULT 0,
        FOREIGN KEY (shift_id) REFERENCES shifts(id)
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        unit TEXT NOT NULL,
        qty REAL NOT NULL,
        unit_price REAL NOT NULL,
        unit_cost REAL NOT NULL,
        line_total REAL NOT NULL,
        FOREIGN KEY (sale_id) REFERENCES sales(id)
      );

      CREATE TABLE IF NOT EXISTS held_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        items_json TEXT NOT NULL,
        discount_pct REAL NOT NULL DEFAULT 0,
        total_estimate REAL NOT NULL DEFAULT 0,
        user_id INTEGER,
        user_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS returns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id INTEGER NOT NULL,
        shift_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        user_id INTEGER,
        user_name TEXT NOT NULL,
        total_refund REAL NOT NULL,
        reason TEXT NOT NULL,
        notes TEXT,
        FOREIGN KEY (sale_id) REFERENCES sales(id),
        FOREIGN KEY (shift_id) REFERENCES shifts(id)
      );

      CREATE TABLE IF NOT EXISTS return_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        return_id INTEGER NOT NULL,
        sale_item_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        qty REAL NOT NULL,
        unit_price REAL NOT NULL,
        unit_cost REAL NOT NULL,
        refund_amount REAL NOT NULL,
        action_type TEXT NOT NULL DEFAULT 'restock',
        FOREIGN KEY (return_id) REFERENCES returns(id)
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        supplier TEXT NOT NULL,
        gross_qty REAL NOT NULL,
        tare_qty REAL NOT NULL DEFAULT 0,
        net_qty REAL NOT NULL,
        crates INTEGER NOT NULL DEFAULT 0,
        unit_cost REAL NOT NULL,
        transport_cost REAL NOT NULL DEFAULT 0,
        effective_unit_cost REAL NOT NULL,
        total_cost REAL NOT NULL,
        pay_type TEXT NOT NULL DEFAULT 'كاش',
        user_name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS waste (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        qty REAL NOT NULL,
        unit_cost REAL NOT NULL,
        total_loss REAL NOT NULL,
        waste_type TEXT NOT NULL,
        reason TEXT,
        user_name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        amount REAL NOT NULL,
        user_name TEXT NOT NULL,
        FOREIGN KEY (shift_id) REFERENCES shifts(id)
      );

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        user_id INTEGER,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        action_category TEXT NOT NULL,
        action_type TEXT NOT NULL,
        details TEXT NOT NULL,
        old_value TEXT DEFAULT '',
        new_value TEXT DEFAULT ''
      );
    `);
  },

  seedDefaults() {
    const now = new Date().toISOString();
    this.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('shop_name', 'خيرات السوق للخضار والفاكهة')");

    const defaultUsers = [
      ['المدير العام', '1234', 'admin', 1, JSON.stringify(ROLE_PRESETS.admin.perms), 100],
      ['مشرف الوردية', '2222', 'supervisor', 1, JSON.stringify(ROLE_PRESETS.supervisor.perms), 15],
      ['كاشير 1', '0000', 'cashier', 1, JSON.stringify(ROLE_PRESETS.cashier.perms), 5]
    ];
    for (const u of defaultUsers) {
      this.run(
        `INSERT INTO users (name, pin, role, active, permissions_json, max_discount_pct, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [...u, now]
      );
    }

    const items = [
      ['1001', 'طماطم بلدي', 'خضار', 'كيلو', '🍅', 10, 15, 65],
      ['1002', 'بطاطس تحمير', 'خضار', 'كيلو', '🥔', 14, 20, 80],
      ['1003', 'خيار صوبة', 'خضار', 'كيلو', '🥒', 15, 22, 40],
      ['1004', 'بصل أحمر', 'خضار', 'كيلو', '🧅', 12, 18, 55],
      ['1005', 'فلفل رومي', 'خضار', 'كيلو', '🫑', 16, 24, 25],
      ['1006', 'كوسة', 'خضار', 'كيلو', '🥒', 15, 22, 30],
      ['1007', 'باذنجان عروس', 'خضار', 'كيلو', '🍆', 10, 16, 30],
      ['1008', 'جزر بلدي', 'خضار', 'كيلو', '🥕', 12, 18, 35],
      ['1009', 'ليمون بلدي', 'خضار', 'كيلو', '🍋', 28, 40, 20],
      ['2001', 'موز بلدي', 'فاكهة', 'كيلو', '🍌', 20, 28, 45],
      ['2002', 'تفاح أحمر', 'فاكهة', 'كيلو', '🍎', 50, 65, 30],
      ['2003', 'برتقال بصرة', 'فاكهة', 'كيلو', '🍊', 12, 18, 60],
      ['2004', 'فراولة', 'فاكهة', 'كيلو', '🍓', 25, 35, 25],
      ['2005', 'جوافة بناتي', 'فاكهة', 'كيلو', '🍐', 18, 26, 30],
      ['3001', 'جرجير بلدي', 'ورقيات', 'رابطة', '🌿', 2, 4, 50],
      ['3002', 'خضرة محشي', 'ورقيات', 'رابطة', '🥬', 2, 4, 60]
    ];
    for (const p of items) {
      this.run(
        `INSERT OR IGNORE INTO products (code, name, category, unit, emoji, cost_price, sell_price, stock, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        p
      );
    }
  },

  run(sql, params = []) {
    this.db.run(sql, params);
  },

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  },

  get(sql, params = []) {
    const rows = this.all(sql, params);
    return rows.length ? rows[0] : null;
  },

  lastInsertId() {
    const row = this.get('SELECT last_insert_rowid() AS id');
    return row ? row.id : 0;
  },

  logAudit(actionCategory, actionType, details, oldVal = '', newVal = '', explicitUser = null) {
    const u = explicitUser || (window.App ? App.currentUser : null) || { id: null, name: 'النظام', role: 'system' };
    this.run(
      `INSERT INTO audit_log (created_at, user_id, user_name, user_role, action_category, action_type, details, old_value, new_value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [new Date().toISOString(), u.id || null, u.name || 'غير معروف', u.role || '-', actionCategory, actionType, details, String(oldVal ?? ''), String(newVal ?? '')]
    );
  },

  async persist() {
    const data = this.db.export();
    await this.saveToIndexedDB(data);

    if (this.storageMode === 'server' && this.serverEndpoint) {
      const ok = await this.pushToServer(data);
      if (!ok && window.App) {
        App.toast('تعذر المزامنة مع السيرفر الآن؛ تم الحفظ بأمان في المتصفح مؤقتاً', 'warn');
      }
    } else if (this.fileHandle) {
      try {
        const writable = await this.fileHandle.createWritable();
        await writable.write(data);
        await writable.close();
      } catch (err) {
        console.warn('تعذر الكتابة للملف المربوط:', err);
        this.savedHandlePending = this.fileHandle;
        this.fileHandle = null;
        this.storageMode = 'indexeddb';
        if (window.App) App.toast('تم حفظ البيانات في المتصفح؛ اضغط زر إعادة تفعيل الربط للملف الثابت', 'warn');
      }
    }
    this.updateDbStatusUI();
  },

  updateDbStatusUI() {
    const pill = document.getElementById('dbStatusPill');
    const loginBanner = document.getElementById('loginReconnectBox');
    const topBanner = document.getElementById('autoReconnectBar');
    const modalInfo = document.getElementById('dbFixedPathSummary');

    if (pill) {
      if (this.storageMode === 'server') {
        pill.textContent = `🔒 SQLite ثابت تلقائي: ${this.serverFixedPath}`;
        pill.className = 'pill pill-success';
      } else if (this.fileHandle) {
        pill.textContent = `💾 SQLite ثابت محلي: ${this.fileHandle.name}`;
        pill.className = 'pill pill-success';
      } else if (this.savedHandlePending) {
        pill.textContent = `⏳ بانتظار تأكيد الربط: ${this.savedHandlePending.name}`;
        pill.className = 'pill pill-warning';
      } else {
        pill.textContent = 'SQLite: متصفح (IndexedDB)';
        pill.className = 'pill pill-info';
      }
    }

    const showPending = !!this.savedHandlePending && this.storageMode !== 'server';
    if (loginBanner) {
      loginBanner.classList.toggle('hidden', !showPending);
      const nameEl = document.getElementById('loginPendingFileName');
      if (nameEl && this.savedHandlePending) nameEl.textContent = this.savedHandlePending.name;
    }
    if (topBanner) {
      topBanner.classList.toggle('hidden', !showPending);
      const nameEl = document.getElementById('topPendingFileName');
      if (nameEl && this.savedHandlePending) nameEl.textContent = this.savedHandlePending.name;
    }

    if (modalInfo) {
      if (this.storageMode === 'server') {
        modalInfo.innerHTML = `<b>الوضع الحالي:</b> ربط تلقائي كامل بمسار ثابت عبر الخادم (<code>${this.serverEndpoint}</code>)<br><b>المسار الثابت:</b> <code dir="ltr">${this.serverFixedPath}</code>`;
      } else if (this.fileHandle) {
        modalInfo.innerHTML = `<b>الوضع الحالي:</b> ربط محلي حي ومحفوظ في ذاكرة المتصفح<br><b>الملف المربوط:</b> <code>${this.fileHandle.name}</code>`;
      } else if (this.savedHandlePending) {
        modalInfo.innerHTML = `<b>الوضع الحالي:</b> تم تذكّر مسار الملف <code>${this.savedHandlePending.name}</code> — اضغط زر تفعيل الربط بالأعلى.`;
      } else {
        modalInfo.innerHTML = `<b>الوضع الحالي:</b> حفظ تلقائي داخل المتصفح (IndexedDB). للربط بمسار ثابت تلقائي دائماً شغّل <code>start_pos.bat</code> أو ارفع الملفات على استضافة PHP، أو اربط ملف <code>.db</code> مرة واحدة وسيتم تذكّر مساره.`;
      }
    }
  },

  openIDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.IDB_NAME, 2);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(this.IDB_STORE)) {
          idb.createObjectStore(this.IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  async saveToIndexedDB(uint8Array) {
    const idb = await this.openIDB();
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(this.IDB_STORE, 'readwrite');
      tx.objectStore(this.IDB_STORE).put(uint8Array, 'main_db');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async loadFromIndexedDB() {
    const idb = await this.openIDB();
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(this.IDB_STORE, 'readonly');
      const req = tx.objectStore(this.IDB_STORE).get('main_db');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },

  async saveHandleToIndexedDB(handle) {
    try {
      const idb = await this.openIDB();
      return new Promise((resolve, reject) => {
        const tx = idb.transaction(this.IDB_STORE, 'readwrite');
        tx.objectStore(this.IDB_STORE).put(handle, 'fixed_file_handle');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) { console.warn('لم يتمكن المتصفح من حفظ مرجع الملف:', e); }
  },

  async loadHandleFromIndexedDB() {
    try {
      const idb = await this.openIDB();
      return new Promise((resolve) => {
        const tx = idb.transaction(this.IDB_STORE, 'readonly');
        const req = tx.objectStore(this.IDB_STORE).get('fixed_file_handle');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (e) { return null; }
  },

  async deleteHandleFromIndexedDB() {
    try {
      const idb = await this.openIDB();
      return new Promise((resolve) => {
        const tx = idb.transaction(this.IDB_STORE, 'readwrite');
        tx.objectStore(this.IDB_STORE).delete('fixed_file_handle');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (e) {}
  },

  async linkNewFile() {
    if (!window.showSaveFilePicker) {
      App.toast('المتصفح لا يدعم الربط المباشر للملفات؛ شغّل start_pos.bat أو استخدم استضافة PHP', 'warn');
      return;
    }
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: 'fruit_veg_store.db',
        types: [{ description: 'SQLite Database', accept: { 'application/octet-stream': ['.db'] } }]
      });
      this.fileHandle = handle;
      this.savedHandlePending = null;
      if (this.storageMode !== 'server') this.storageMode = 'file_handle';
      await this.saveHandleToIndexedDB(handle);
      this.logAudit('DB', 'DB_LINK_NEW', `تم ربط وحفظ مسار ملف SQLite ثابت: ${handle.name}`);
      await this.persist();
      App.toast(`تم ربط وحفظ مسار الملف ${handle.name} تلقائياً!`, 'success');
      if (window.App && App.currentUser) App.refreshAll();
      return true;
    } catch (e) {
      return false;
    }
  },

  async openExistingFile() {
    if (!window.showOpenFilePicker) {
      App.toast('المتصفح لا يدعم فتح الملف الحي؛ استخدم زر استيراد .db', 'warn');
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: 'SQLite Database', accept: { 'application/octet-stream': ['.db', '.sqlite', '.sqlite3'] } }]
      });
      const file = await handle.getFile();
      const buf = await file.arrayBuffer();
      this.db = new this.SQL.Database(new Uint8Array(buf));
      this.ensureSchema();
      this.fileHandle = handle;
      this.savedHandlePending = null;
      if (this.storageMode !== 'server') this.storageMode = 'file_handle';
      await this.saveHandleToIndexedDB(handle);
      this.logAudit('DB', 'DB_OPEN_FILE', `تم فتح وحفظ مسار ملف SQLite ثابت: ${file.name}`);
      await this.persist();
      App.toast(`تم ربط وتحميل قاعدة البيانات (${file.name}) بنجاح`, 'success');
      if (window.App) {
        if (App.currentUser) {
          App.reloadCurrentUser();
          App.applyPermissionsToUI();
          App.refreshAll();
        } else {
          App.populateLoginUsers();
        }
      }
      return true;
    } catch (e) {
      if (e.name !== 'AbortError') App.toast('فشل فتح الملف: تأكد أنه ملف SQLite سليم', 'error');
      return false;
    }
  },

  downloadDbFile(prefix = 'fruit_veg_backup') {
    const data = this.db.export();
    const blob = new Blob([data], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    a.href = URL.createObjectURL(blob);
    a.download = `${prefix}_${stamp}.db`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.logAudit('DB', 'DB_EXPORT', `تم تنزيل نسخة احتياطية SQLite (${a.download})`);
    this.persist();
  },

  async importDbFromInput(file) {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      this.db = new this.SQL.Database(new Uint8Array(buf));
      this.ensureSchema();
      this.manualImportedFileName = file.name;
      this.logAudit('DB', 'DB_IMPORT', `تم اختيار واستيراد قاعدة بيانات من الملف: ${file.name}`);
      await this.persist();
      App.toast(`تم تحميل قاعدة البيانات (${file.name}) بنجاح`, 'success');
      if (window.App) {
        if (App.currentUser) {
          App.reloadCurrentUser();
          App.applyPermissionsToUI();
          App.refreshAll();
        } else {
          App.populateLoginUsers();
        }
      }
    } catch (err) {
      App.toast('ملف SQLite غير صالح', 'error');
    }
  },

  exportToExcel() {
    if (typeof XLSX === 'undefined') {
      App.toast('مكتبة الإكسيل غير محملة (تأكد من الاتصال بالإنترنت)', 'error');
      return;
    }
    const wb = XLSX.utils.book_new();
    const sheets = [
      { name: 'الأصناف_والأسعار', sql: 'SELECT code AS الكود, name AS الصنف, category AS القسم, unit AS الوحدة, cost_price AS سعر_الشراء, sell_price AS سعر_البيع, stock AS المخزون FROM products' },
      { name: 'المبيعات', sql: 'SELECT id AS رقم_الفاتورة, created_at AS التوقيت, user_name AS الكاشير, subtotal AS الفرعي, discount_amount AS الخصم, total AS الإجمالي FROM sales ORDER BY id DESC' },
      { name: 'المرتجعات', sql: 'SELECT id AS رقم_المرتجع, sale_id AS رقم_الفاتورة, created_at AS التوقيت, user_name AS الموظف, total_refund AS المسترد, reason AS السبب FROM returns ORDER BY id DESC' },
      { name: 'المشتريات', sql: 'SELECT id, created_at AS التوقيت, product_name AS الصنف, supplier AS المورد, net_qty AS الصافي, effective_unit_cost AS تكلفة_الكيلو, total_cost AS الإجمالي, pay_type AS الدفع FROM purchases ORDER BY id DESC' },
      { name: 'الهالك', sql: 'SELECT id, created_at AS التوقيت, product_name AS الصنف, qty AS الكمية, total_loss AS الخسارة, waste_type AS النوع, reason AS السبب FROM waste ORDER BY id DESC' },
      { name: 'المصاريف', sql: 'SELECT id, created_at AS التوقيت, title AS البند, category AS التصنيف, amount AS المبلغ, user_name AS الموظف FROM expenses ORDER BY id DESC' },
      { name: 'اليوميات', sql: 'SELECT id, opened_at AS الفتح, closed_at AS الإغلاق, opening_cash AS بداية_الدرج, expected_cash AS المتوقع, actual_cash AS الفعلي, variance AS الفرق, status AS الحالة FROM shifts ORDER BY id DESC' },
      { name: 'سجل_الرقابة', sql: 'SELECT id, created_at AS التوقيت, user_name AS الموظف, action_type AS الحدث, details AS التفاصيل, old_value AS قبل, new_value AS بعد FROM audit_log ORDER BY id DESC' }
    ];
    for (const s of sheets) {
      const rows = this.all(s.sql);
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ ملاحظة: 'لا توجد بيانات' }]);
      XLSX.utils.book_append_sheet(wb, ws, s.name);
    }
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `تقارير_محل_الخضار_${stamp}.xlsx`);
    this.logAudit('DB', 'EXCEL_EXPORT', 'تم تصدير التقارير المحاسبية إلى ملف Excel');
    this.persist();
  }
};
