/* =========================================================
   js/admin.js - الإدارة، اليومية، التقارير، سجل الرقابة، وتخصيص الصلاحيات
   ========================================================= */

window.AdminModule = {
  init() {
    // المصاريف
    document.getElementById('expenseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.addExpense();
    });

    // الأسعار والأصناف
    document.getElementById('pricesSearchInput').addEventListener('input', () => this.renderPrices());
    document.getElementById('btnSaveAllPrices').addEventListener('click', () => this.saveAllPrices());
    document.getElementById('btnOpenAddProduct').addEventListener('click', () => {
      document.getElementById('addProductModal').classList.remove('hidden');
    });
    document.getElementById('addProductForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.addNewProduct();
    });

    // المشتريات
    ['purGrossQty', 'purTareQty', 'purUnitCost', 'purTransport'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => this.updatePurchasePreview());
    });
    document.getElementById('purchaseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.addPurchase();
    });

    // الهالك
    document.getElementById('wasteForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.addWaste();
    });

    // التقارير
    document.getElementById('reportPeriodSelect').addEventListener('change', () => this.renderReports());
    document.getElementById('btnExportExcel').addEventListener('click', () => DB.exportToExcel());

    // سجل الرقابة
    ['auditFilterUser', 'auditFilterAction', 'auditSearchInput'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => this.renderAuditLog());
    });
    document.getElementById('btnExportAuditCsv').addEventListener('click', () => this.exportAuditCsv());

    // الموظفين والصلاحيات
    this.buildPermsCheckboxes();
    document.getElementById('btnNewUser').addEventListener('click', () => this.resetUserForm());
    document.getElementById('btnResetUserForm').addEventListener('click', () => this.resetUserForm());
    document.getElementById('userPermForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saveUserAndPerms();
    });

    // إدارة SQLite ومستكشف SQL
    document.getElementById('btnOpenDbModal').addEventListener('click', () => this.openDbModal());
    document.getElementById('btnLinkNewDbFile').addEventListener('click', () => DB.linkNewFile());
    document.getElementById('btnOpenExistingDbFile').addEventListener('click', () => DB.openExistingFile());
    document.getElementById('btnDownloadDbFile').addEventListener('click', () => DB.downloadDbFile());
    document.getElementById('inputImportDbFile').addEventListener('change', (e) => {
      DB.importDbFromInput(e.target.files[0]);
      e.target.value = '';
    });
    document.getElementById('btnRunSqlQuery').addEventListener('click', () => this.runSqlExplorer());
  },

  // =========================================================
  // 1. اليومية وعهدة الدرج والمصاريف
  // =========================================================
  renderShiftTab() {
    const openShift = App.getOpenShift();
    const card = document.getElementById('shiftControlCard');

    const dbReady = DB.isShiftDbReady();
    const linkedLabel = DB.getLinkedFileLabel();
    const supportsLivePicker = !!window.showOpenFilePicker;

    if (!openShift) {
      let step1Html = '';
      if (dbReady) {
        step1Html = `
          <div class="shift-step-box ready">
            <div class="shift-step-title">✅ الخطوة 1 (مكتملة): تم ربط ملف قاعدة البيانات</div>
            <div class="shift-step-meta">الملف النشط: <code dir="ltr">${App.esc(linkedLabel)}</code></div>
            ${DB.storageMode !== 'server' && supportsLivePicker ? `
              <div class="shift-db-actions mt-8">
                <button type="button" class="btn btn-xs btn-outline" onclick="DB.openExistingFile()">📂 تغيير ملف قاعدة البيانات (.db)</button>
              </div>
            ` : ''}
          </div>
        `;
      } else {
        step1Html = `
          <div class="shift-step-box locked">
            <div class="shift-step-title">🔒 الخطوة 1 (إجباري): اختر ملف قاعدة البيانات (.db) قبل فتح اليومية</div>
            <p class="muted">لا يمكن فتح اليومية إلا بعد اختيار وربط ملف قاعدة بيانات SQLite لضمان حفظ جميع الفواتير والحسابات عليه مباشرة.</p>
            <div class="shift-db-actions mt-8">
              ${DB.savedHandlePending ? `
                <button type="button" class="btn btn-warning btn-block" onclick="DB.reconnectRememberedFile()">
                  🔗 تأكيد وربط الملف المحفوظ (${App.esc(DB.savedHandlePending.name)})
                </button>
              ` : ''}
              ${supportsLivePicker ? `
                <button type="button" class="btn btn-primary" onclick="DB.openExistingFile()">📂 اختيار ملف قاعدة بيانات موجود (.db)</button>
                <button type="button" class="btn btn-outline" onclick="DB.linkNewFile()">💾 إنشاء ملف قاعدة بيانات جديد (.db)</button>
              ` : `
                <label class="btn btn-primary file-btn-label">
                  📂 اختيار ملف قاعدة البيانات (.db)
                  <input type="file" accept=".db,.sqlite,.sqlite3" hidden onchange="AdminModule.handleShiftManualDbFile(this)" />
                </label>
                <small class="muted">ملاحظة: للربط التلقائي الحي والكتابة المباشرة على الهارد يُنصح بمتصفح Chrome أو Edge على الكمبيوتر.</small>
              `}
            </div>
          </div>
        `;
      }

      card.innerHTML = `
        <h3>🔓 فتح يومية / وردية جديدة</h3>
        <p class="muted mb-12">لا يمكن تنفيذ مبيعات أو مرتجعات قبل ربط ملف قاعدة البيانات وفتح اليومية برصيد بداية الدرج.</p>
        ${step1Html}
        <div class="stack-form mt-12 ${dbReady ? '' : 'step-disabled'}">
          <div class="form-group">
            <label>الخطوة 2: رصيد بداية الدرج (الفكة / العهدة الافتتاحية بالجنيه)</label>
            <input type="number" id="openShiftCashInput" class="input-lg" value="500" min="0" step="10" ${dbReady ? '' : 'disabled'} />
          </div>
          <button class="btn ${dbReady ? 'btn-primary' : 'btn-outline'} btn-lg" onclick="AdminModule.openShift()" ${dbReady ? '' : 'disabled'}>
            ${dbReady ? '✅ فتح اليومية الآن' : '🔒 اختر ملف قاعدة البيانات أولاً لفتح اليومية'}
          </button>
        </div>
      `;
    } else {
      const salesSum = DB.get('SELECT COALESCE(SUM(total), 0) AS s, COUNT(*) AS c FROM sales WHERE shift_id = ?', [openShift.id]);
      const returnsSum = DB.get('SELECT COALESCE(SUM(total_refund), 0) AS r FROM returns WHERE shift_id = ?', [openShift.id]);
      const expSum = DB.get('SELECT COALESCE(SUM(amount), 0) AS e FROM expenses WHERE shift_id = ?', [openShift.id]);
      const expected = Number((Number(openShift.opening_cash) + Number(salesSum.s) - Number(returnsSum.r) - Number(expSum.e)).toFixed(2));
      const openDbWarn = !dbReady ? `
        <div class="shift-step-box locked mb-12">
          <div class="shift-step-title">⚠️ تنبيه: ملف قاعدة البيانات غير مربوط حالياً للكتابة المباشرة</div>
          <div class="shift-db-actions mt-8">
            ${DB.savedHandlePending ? `<button type="button" class="btn btn-sm btn-warning" onclick="DB.reconnectRememberedFile()">🔗 إعادة ربط (${App.esc(DB.savedHandlePending.name)})</button>` : ''}
            ${supportsLivePicker ? `<button type="button" class="btn btn-sm btn-primary" onclick="DB.openExistingFile()">📂 اختيار ملف (.db)</button>` : ''}
          </div>
        </div>
      ` : `<div class="muted mb-12">🗄️ قاعدة البيانات المربوطة: <b dir="ltr">${App.esc(linkedLabel)}</b></div>`;

      card.innerHTML = `
        <h3>🟢 الوردية الحالية مفتوحة (#${openShift.id})</h3>
        <p class="muted mb-12">فُتحت في: ${App.formatDateTime12(openShift.opened_at)} بواسطة ${App.esc(openShift.opened_by)}</p>
        ${openDbWarn}
        <div class="kpi-grid" style="grid-template-columns:1fr 1fr;">
          <div class="kpi-card info"><div class="kpi-label">بداية الدرج</div><div class="kpi-value">${Number(openShift.opening_cash).toFixed(2)} ج</div></div>
          <div class="kpi-card"><div class="kpi-label">المبيعات (${salesSum.c} فاتورة)</div><div class="kpi-value">${Number(salesSum.s).toFixed(2)} ج</div></div>
          <div class="kpi-card danger"><div class="kpi-label">المرتجعات</div><div class="kpi-value">-${Number(returnsSum.r).toFixed(2)} ج</div></div>
          <div class="kpi-card warn"><div class="kpi-label">المصاريف</div><div class="kpi-value">-${Number(expSum.e).toFixed(2)} ج</div></div>
        </div>
        <div class="calc-preview mt-12">المتوقع وجوده في الدرج حالياً: <b>${expected.toFixed(2)} ج</b></div>

        <div class="stack-form mt-12">
          <div class="form-group">
            <label>الكاش الفعلي المعدود في الدرج عند الإغلاق</label>
            <input type="number" id="closeShiftActualCash" class="input-lg" value="${expected}" min="0" step="0.5" />
          </div>
          <button class="btn btn-danger btn-lg" onclick="AdminModule.closeShift(${openShift.id}, ${expected})">🔒 قفل اليومية وتنزيل نسخة احتياطية</button>
        </div>
      `;
    }

    // مصاريف الوردية الحالية
    const expTbody = document.getElementById('currentShiftExpensesTbody');
    const expRows = openShift ? DB.all('SELECT * FROM expenses WHERE shift_id = ? ORDER BY id DESC', [openShift.id]) : [];
    expTbody.innerHTML = expRows.length
      ? expRows.map(e => `<tr><td>${App.formatDateTime12(e.created_at)}</td><td>${App.esc(e.title)}</td><td>${App.esc(e.category)}</td><td class="text-danger"><b>${Number(e.amount).toFixed(2)} ج</b></td><td>${App.esc(e.user_name)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="text-center muted">لا توجد مصاريف في الوردية الحالية</td></tr>';

    // أرشيف اليوميات
    const history = DB.all(`
      SELECT sh.*,
        COALESCE((SELECT SUM(total) FROM sales WHERE shift_id = sh.id), 0) AS s_total,
        COALESCE((SELECT SUM(total_refund) FROM returns WHERE shift_id = sh.id), 0) AS r_total,
        COALESCE((SELECT SUM(amount) FROM expenses WHERE shift_id = sh.id), 0) AS e_total
      FROM shifts sh WHERE sh.status = 'closed' ORDER BY sh.id DESC LIMIT 30
    `);
    document.getElementById('shiftsHistoryTbody').innerHTML = history.length
      ? history.map(sh => {
          const v = Number(sh.variance);
          const vClass = v < 0 ? 'badge-red' : (v > 0 ? 'badge-blue' : 'badge-green');
          return `<tr>
            <td>#${sh.id}</td>
            <td>${App.formatDateTime12(sh.opened_at)}</td>
            <td>${App.formatDateTime12(sh.closed_at)}</td>
            <td>${Number(sh.opening_cash).toFixed(2)}</td>
            <td>${Number(sh.s_total).toFixed(2)}</td>
            <td class="text-danger">${Number(sh.r_total).toFixed(2)}</td>
            <td>${Number(sh.e_total).toFixed(2)}</td>
            <td><b>${Number(sh.expected_cash).toFixed(2)}</b></td>
            <td><b>${Number(sh.actual_cash).toFixed(2)}</b></td>
            <td><span class="badge ${vClass}">${v >= 0 ? '+' : ''}${v.toFixed(2)} ج</span></td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="10" class="text-center muted">لا توجد يوميات مغلقة بعد</td></tr>';
  },

  async handleShiftManualDbFile(inputEl) {
    const file = inputEl.files && inputEl.files[0];
    inputEl.value = '';
    if (!file) return;
    await DB.importDbFromInput(file);
  },

  async openShift() {
    if (!App.hasPerm('shift_manage')) return App.toast('لا تملك صلاحية فتح اليومية', 'error');
    if (!DB.isShiftDbReady()) {
      App.toast('❌ إجباري: يجب اختيار وربط ملف قاعدة البيانات (.db) أولاً قبل فتح اليومية!', 'error');
      this.renderShiftTab();
      return;
    }
    const openingCash = parseFloat(document.getElementById('openShiftCashInput').value) || 0;
    DB.run(
      `INSERT INTO shifts (opened_at, opened_by, opening_cash, status) VALUES (?, ?, ?, 'open')`,
      [new Date().toISOString(), App.currentUser.name, openingCash]
    );
    const id = DB.lastInsertId();
    DB.logAudit('SHIFT', 'SHIFT_OPEN', `فتح اليومية #${id} برصيد بداية درج ${openingCash.toFixed(2)} ج`);
    await DB.persist();
    App.toast(`تم فتح اليومية #${id} بنجاح`, 'success');
    App.refreshAll();
  },

  async closeShift(shiftId, expectedCash) {
    if (!App.hasPerm('shift_manage')) return App.toast('لا تملك صلاحية قفل اليومية', 'error');
    const actualCash = parseFloat(document.getElementById('closeShiftActualCash').value);
    if (isNaN(actualCash) || actualCash < 0) return App.toast('أدخل الكاش الفعلي بشكل صحيح', 'error');
    if (!confirm('تأكيد قفل اليومية وتنزيل نسخة احتياطية SQLite؟')) return;

    const variance = Number((actualCash - expectedCash).toFixed(2));
    DB.run(
      `UPDATE shifts SET closed_at = ?, closed_by = ?, expected_cash = ?, actual_cash = ?, variance = ?, status = 'closed' WHERE id = ?`,
      [new Date().toISOString(), App.currentUser.name, expectedCash, actualCash, variance, shiftId]
    );
    DB.logAudit('SHIFT', 'SHIFT_CLOSE', `إغلاق اليومية #${shiftId} | المتوقع: ${expectedCash.toFixed(2)} ج | الفعلي: ${actualCash.toFixed(2)} ج | الفرق: ${variance.toFixed(2)} ج`);
    await DB.persist();
    DB.downloadDbFile(`shift_${shiftId}_backup`);
    App.toast('تم قفل اليومية وتنزيل النسخة الاحتياطية بنجاح', 'success');
    App.refreshAll();
  },

  async addExpense() {
    if (!App.hasPerm('shift_manage')) return App.toast('لا تملك صلاحية تسجيل المصاريف', 'error');
    const openShift = App.getOpenShift();
    if (!openShift) return App.toast('افتح اليومية أولاً لتسجيل مصروف', 'warn');

    const title = document.getElementById('expTitle').value.trim();
    const amount = parseFloat(document.getElementById('expAmount').value) || 0;
    const category = document.getElementById('expCategory').value;
    if (!title || amount <= 0) return;

    DB.run(
      `INSERT INTO expenses (shift_id, created_at, title, category, amount, user_name) VALUES (?, ?, ?, ?, ?, ?)`,
      [openShift.id, new Date().toISOString(), title, category, amount, App.currentUser.name]
    );
    DB.logAudit('SHIFT', 'EXPENSE_ADD', `تسجيل مصروف (${title} - ${category}) بمبلغ ${amount.toFixed(2)} ج`);
    await DB.persist();
    document.getElementById('expenseForm').reset();
    this.renderShiftTab();
    App.toast('تم تسجيل المصروف وخصمه من الدرج', 'success');
  },

  // =========================================================
  // 2. الأسعار اليومية والأصناف
  // =========================================================
  renderPrices() {
    const q = (document.getElementById('pricesSearchInput').value || '').trim().toLowerCase();
    const canSeeCost = App.hasPerm('view_costs');
    const products = DB.all('SELECT * FROM products ORDER BY id ASC').filter(p =>
      !q || p.name.toLowerCase().includes(q) || String(p.code).includes(q)
    );

    const tbody = document.getElementById('pricesTableTbody');
    tbody.innerHTML = products.map(p => `
      <tr data-pid="${p.id}">
        <td><b>${App.esc(p.code)}</b></td>
        <td>${p.emoji || ''} ${App.esc(p.name)}</td>
        <td>${App.esc(p.category)}</td>
        <td>${App.esc(p.unit)}</td>
        <td class="cost-col" style="${canSeeCost ? '' : 'display:none'}">
          <input type="number" class="tbl-input inp-cost" step="0.25" value="${p.cost_price}" />
        </td>
        <td><input type="number" class="tbl-input inp-sell" step="0.25" value="${p.sell_price}" /></td>
        <td><input type="number" class="tbl-input inp-stock" step="0.5" value="${Number(p.stock).toFixed(2)}" /></td>
        <td>
          <select class="inp-active" style="width:76px; padding:4px;">
            <option value="1" ${p.active ? 'selected' : ''}>مفعل</option>
            <option value="0" ${!p.active ? 'selected' : ''}>مخفي</option>
          </select>
        </td>
      </tr>
    `).join('');
    App.applyCostVisibility();
  },

  async saveAllPrices() {
    if (!App.hasPerm('prices_edit')) return App.toast('لا تملك صلاحية تعديل الأسعار', 'error');
    const canSeeCost = App.hasPerm('view_costs');
    let changesCount = 0;

    DB.run('BEGIN TRANSACTION');
    try {
      document.querySelectorAll('#pricesTableTbody tr').forEach(tr => {
        const pid = parseInt(tr.dataset.pid, 10);
        const oldP = DB.get('SELECT * FROM products WHERE id = ?', [pid]);
        const newCost = canSeeCost ? parseFloat(tr.querySelector('.inp-cost').value) : oldP.cost_price;
        const newSell = parseFloat(tr.querySelector('.inp-sell').value);
        const newStock = parseFloat(tr.querySelector('.inp-stock').value);
        const newActive = parseInt(tr.querySelector('.inp-active').value, 10);

        if (oldP.cost_price !== newCost || oldP.sell_price !== newSell || Number(oldP.stock.toFixed(2)) !== Number(newStock.toFixed(2)) || oldP.active !== newActive) {
          DB.run('UPDATE products SET cost_price=?, sell_price=?, stock=?, active=? WHERE id=?', [newCost, newSell, newStock, newActive, pid]);
          DB.logAudit(
            'PRICE',
            'PRICE_UPDATE',
            `تعديل الصنف (${oldP.name})`,
            `بيع:${oldP.sell_price} | شراء:${oldP.cost_price} | مخزون:${Number(oldP.stock).toFixed(2)}`,
            `بيع:${newSell} | شراء:${newCost} | مخزون:${newStock.toFixed(2)}`
          );
          changesCount++;
        }
      });
      DB.run('COMMIT');
      await DB.persist();
      App.toast(changesCount ? `تم حفظ ${changesCount} تعديلات وتسجيلها في سجل الرقابة` : 'لا توجد تعديلات جديدة', 'success');
      POSModule.renderProducts();
    } catch (err) {
      DB.run('ROLLBACK');
      App.toast('فشل حفظ التعديلات', 'error');
    }
  },

  closeAddProductModal() {
    document.getElementById('addProductModal').classList.add('hidden');
  },

  async addNewProduct() {
    if (!App.hasPerm('prices_edit')) return App.toast('لا تملك صلاحية إضافة أصناف', 'error');
    const name = document.getElementById('newProdName').value.trim();
    const code = document.getElementById('newProdCode').value.trim();
    const cat = document.getElementById('newProdCat').value;
    const unit = document.getElementById('newProdUnit').value;
    const cost = parseFloat(document.getElementById('newProdCost').value) || 0;
    const sell = parseFloat(document.getElementById('newProdPrice').value) || 0;
    const stock = parseFloat(document.getElementById('newProdStock').value) || 0;
    const emoji = cat === 'فاكهة' ? '🍎' : (cat === 'ورقيات' ? '🌿' : '🥬');

    try {
      DB.run(
        `INSERT INTO products (code, name, category, unit, emoji, cost_price, sell_price, stock, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [code, name, cat, unit, emoji, cost, sell, stock]
      );
      DB.logAudit('PRICE', 'PRODUCT_ADD', `إضافة صنف جديد: ${name} (كود ${code}) بسعر بيع ${sell} ج`);
      await DB.persist();
      document.getElementById('addProductForm').reset();
      this.closeAddProductModal();
      App.refreshAll();
      App.toast('تمت إضافة الصنف بنجاح', 'success');
    } catch (e) {
      App.toast('الكود مستخدم لصنف آخر بالفعل', 'error');
    }
  },

  // =========================================================
  // 3. المشتريات والهالك
  // =========================================================
  populateProductSelects() {
    const products = DB.all('SELECT id, name, unit, cost_price FROM products WHERE active = 1 ORDER BY name ASC');
    const html = products.map(p => `<option value="${p.id}" data-cost="${p.cost_price}">${App.esc(p.name)} (${App.esc(p.unit)})</option>`).join('');
    document.getElementById('purProductId').innerHTML = html;
    document.getElementById('wasteProductId').innerHTML = html;
  },

  updatePurchasePreview() {
    const gross = parseFloat(document.getElementById('purGrossQty').value) || 0;
    const tare = parseFloat(document.getElementById('purTareQty').value) || 0;
    const unitCost = parseFloat(document.getElementById('purUnitCost').value) || 0;
    const transport = parseFloat(document.getElementById('purTransport').value) || 0;
    const net = Math.max(0, gross - tare);
    const total = net * unitCost + transport;
    const eff = net > 0 ? total / net : 0;
    document.getElementById('purCalcPreview').textContent =
      `الوزن الصافي: ${net.toFixed(2)} | الإجمالي: ${total.toFixed(2)} ج | تكلفة الكيلو الصافية: ${eff.toFixed(2)} ج`;
  },

  async addPurchase() {
    if (!App.hasPerm('purchases_manage')) return App.toast('لا تملك صلاحية تسجيل المشتريات', 'error');
    const pid = parseInt(document.getElementById('purProductId').value, 10);
    const prod = DB.get('SELECT * FROM products WHERE id = ?', [pid]);
    if (!prod) return;

    const supplier = document.getElementById('purSupplier').value.trim();
    const gross = parseFloat(document.getElementById('purGrossQty').value) || 0;
    const tare = parseFloat(document.getElementById('purTareQty').value) || 0;
    const crates = parseInt(document.getElementById('purCrates').value, 10) || 0;
    const unitCost = parseFloat(document.getElementById('purUnitCost').value) || 0;
    const transport = parseFloat(document.getElementById('purTransport').value) || 0;
    const payType = document.getElementById('purPayType').value;

    const net = Number(Math.max(0, gross - tare).toFixed(3));
    if (net <= 0) return App.toast('الوزن الصافي يجب أن يكون أكبر من صفر', 'error');
    const total = Number((net * unitCost + transport).toFixed(2));
    const effCost = Number((total / net).toFixed(2));

    DB.run('BEGIN TRANSACTION');
    try {
      DB.run(
        `INSERT INTO purchases (created_at, product_id, product_name, supplier, gross_qty, tare_qty, net_qty, crates, unit_cost, transport_cost, effective_unit_cost, total_cost, pay_type, user_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [new Date().toISOString(), pid, prod.name, supplier, gross, tare, net, crates, unitCost, transport, effCost, total, payType, App.currentUser.name]
      );
      DB.run('UPDATE products SET stock = stock + ?, cost_price = ? WHERE id = ?', [net, effCost, pid]);
      DB.logAudit('STOCK', 'PURCHASE_ADD', `توريد ${net} ${prod.unit} من (${prod.name}) من المورد ${supplier} بقيمة ${total.toFixed(2)} ج (${payType})`);
      DB.run('COMMIT');
      await DB.persist();
      document.getElementById('purchaseForm').reset();
      this.updatePurchasePreview();
      this.renderPurchases();
      App.toast('تم تسجيل التوريد وتحديث المخزون والتكلفة', 'success');
    } catch (e) {
      DB.run('ROLLBACK');
      App.toast('فشل تسجيل التوريد', 'error');
    }
  },

  renderPurchases() {
    const rows = DB.all('SELECT * FROM purchases ORDER BY id DESC LIMIT 40');
    document.getElementById('purchasesHistoryTbody').innerHTML = rows.length
      ? rows.map(r => `<tr>
          <td>${App.formatDateTime12(r.created_at)}</td>
          <td><b>${App.esc(r.product_name)}</b></td>
          <td>${App.esc(r.supplier)}</td>
          <td>${Number(r.net_qty).toFixed(2)}</td>
          <td>${Number(r.effective_unit_cost).toFixed(2)} ج</td>
          <td><b>${Number(r.total_cost).toFixed(2)} ج</b></td>
          <td><span class="badge ${r.pay_type === 'آجل' ? 'badge-amber' : 'badge-green'}">${App.esc(r.pay_type)}</span></td>
        </tr>`).join('')
      : '<tr><td colspan="7" class="text-center muted">لا توجد توريدات مسجلة</td></tr>';
  },

  async addWaste() {
    if (!App.hasPerm('waste_manage')) return App.toast('لا تملك صلاحية تسجيل الهالك', 'error');
    const pid = parseInt(document.getElementById('wasteProductId').value, 10);
    const prod = DB.get('SELECT * FROM products WHERE id = ?', [pid]);
    if (!prod) return;

    const qty = parseFloat(document.getElementById('wasteQty').value) || 0;
    const type = document.getElementById('wasteType').value;
    const reason = document.getElementById('wasteReason').value.trim();
    if (qty <= 0) return;

    const loss = Number((qty * Number(prod.cost_price)).toFixed(2));
    DB.run('BEGIN TRANSACTION');
    try {
      DB.run(
        `INSERT INTO waste (created_at, product_id, product_name, qty, unit_cost, total_loss, waste_type, reason, user_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [new Date().toISOString(), pid, prod.name, qty, prod.cost_price, loss, type, reason, App.currentUser.name]
      );
      DB.run('UPDATE products SET stock = stock - ? WHERE id = ?', [qty, pid]);
      DB.logAudit('STOCK', 'WASTE_ADD', `تسجيل ${type}: ${qty} ${prod.unit} من (${prod.name}) - خسارة تكلفة ${loss.toFixed(2)} ج`);
      DB.run('COMMIT');
      await DB.persist();
      document.getElementById('wasteForm').reset();
      this.renderWaste();
      App.toast('تم خصم الهالك من المخزون', 'warn');
    } catch (e) {
      DB.run('ROLLBACK');
      App.toast('فشل تسجيل الهالك', 'error');
    }
  },

  renderWaste() {
    const canSeeCost = App.hasPerm('view_costs');
    const rows = DB.all('SELECT * FROM waste ORDER BY id DESC LIMIT 40');
    document.getElementById('wasteHistoryTbody').innerHTML = rows.length
      ? rows.map(w => `<tr>
          <td>${App.formatDateTime12(w.created_at)}</td>
          <td><b>${App.esc(w.product_name)}</b></td>
          <td>${Number(w.qty).toFixed(2)}</td>
          <td><span class="badge badge-red">${App.esc(w.waste_type)}</span></td>
          <td class="cost-col text-danger" style="${canSeeCost ? '' : 'display:none'}"><b>${Number(w.total_loss).toFixed(2)} ج</b></td>
          <td>${App.esc(w.user_name)}</td>
        </tr>`).join('')
      : '<tr><td colspan="6" class="text-center muted">لا يوجد هالك مسجل</td></tr>';
  },

  // =========================================================
  // 4. التقارير المالية (اليومي + الأسبوعي الأحد-السبت)
  // =========================================================
  getDateRangeStart(period) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    if (period === 'today') return start.toISOString();
    if (period === 'week') {
      // بداية الأسبوع من يوم الأحد (getDay() === 0)
      const dayOfWeek = start.getDay();
      start.setDate(start.getDate() - dayOfWeek);
      return start.toISOString();
    }
    if (period === 'month') {
      start.setDate(1);
      return start.toISOString();
    }
    return '1970-01-01T00:00:00.000Z';
  },

  renderReports() {
    const period = document.getElementById('reportPeriodSelect').value;
    const fromIso = this.getDateRangeStart(period);
    const canSeeCost = App.hasPerm('view_costs');

    const salesStats = DB.get('SELECT COALESCE(SUM(total),0) AS rev, COALESCE(SUM(discount_amount),0) AS disc, COUNT(*) AS cnt FROM sales WHERE created_at >= ?', [fromIso]);
    const returnsStats = DB.get('SELECT COALESCE(SUM(total_refund),0) AS ref, COUNT(*) AS cnt FROM returns WHERE created_at >= ?', [fromIso]);
    const cogsRow = DB.get(`
      SELECT COALESCE(SUM(si.qty * si.unit_cost), 0) AS sold_cost
      FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.created_at >= ?
    `, [fromIso]);
    const retCostRow = DB.get(`
      SELECT COALESCE(SUM(ri.qty * ri.unit_cost), 0) AS ret_cost
      FROM return_items ri JOIN returns r ON r.id = ri.return_id WHERE r.created_at >= ? AND ri.action_type = 'restock'
    `, [fromIso]);
    const wasteStats = DB.get('SELECT COALESCE(SUM(total_loss),0) AS loss FROM waste WHERE created_at >= ?', [fromIso]);
    const expStats = DB.get('SELECT COALESCE(SUM(amount),0) AS exp FROM expenses WHERE created_at >= ?', [fromIso]);

    const netSales = Number(salesStats.rev) - Number(returnsStats.ref);
    const netCogs = Number(cogsRow.sold_cost) - Number(retCostRow.ret_cost);
    const grossProfit = netSales - netCogs;
    const netProfit = grossProfit - Number(wasteStats.loss) - Number(expStats.exp);

    document.getElementById('reportKpis').innerHTML = `
      <div class="kpi-card"><div class="kpi-label">صافي المبيعات (${salesStats.cnt} فاتورة)</div><div class="kpi-value">${netSales.toFixed(2)} ج</div></div>
      <div class="kpi-card danger"><div class="kpi-label">المرتجعات (${returnsStats.cnt})</div><div class="kpi-value">-${Number(returnsStats.ref).toFixed(2)} ج</div></div>
      <div class="kpi-card warn"><div class="kpi-label">المصاريف</div><div class="kpi-value">-${Number(expStats.exp).toFixed(2)} ج</div></div>
      ${canSeeCost ? `
        <div class="kpi-card danger"><div class="kpi-label">خسارة الهالك</div><div class="kpi-value">-${Number(wasteStats.loss).toFixed(2)} ج</div></div>
        <div class="kpi-card info"><div class="kpi-label">صافي الربح الحقيقي</div><div class="kpi-value" style="color:${netProfit >= 0 ? 'var(--primary)' : 'var(--danger)'}">${netProfit.toFixed(2)} ج</div></div>
      ` : ''}
    `;

    // أحدث الفواتير
    const sales = DB.all('SELECT * FROM sales WHERE created_at >= ? ORDER BY id DESC LIMIT 30', [fromIso]);
    document.getElementById('reportSalesTbody').innerHTML = sales.length
      ? sales.map(s => `<tr>
          <td><b>#${s.id}</b></td>
          <td>${App.formatDateTime12(s.created_at)}</td>
          <td>${App.esc(s.user_name)}</td>
          <td>${s.discount_amount > 0 ? `${Number(s.discount_amount).toFixed(2)} ج` : '-'}</td>
          <td><b>${Number(s.total).toFixed(2)} ج</b></td>
          <td><button class="btn btn-xs btn-outline" onclick="POSModule.printSaleReceipt(${s.id})">🖨️</button></td>
        </tr>`).join('')
      : '<tr><td colspan="6" class="text-center muted">لا توجد فواتير في هذه الفترة</td></tr>';

    // الأصناف الأكثر مبيعاً
    const top = DB.all(`
      SELECT si.product_name, SUM(si.qty) AS qty_sum, SUM(si.line_total) AS rev_sum,
             SUM(si.line_total - (si.qty * si.unit_cost)) AS prof_sum
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
      WHERE s.created_at >= ?
      GROUP BY si.product_name ORDER BY rev_sum DESC LIMIT 15
    `, [fromIso]);
    document.getElementById('reportTopProductsTbody').innerHTML = top.length
      ? top.map(t => `<tr>
          <td><b>${App.esc(t.product_name)}</b></td>
          <td>${Number(t.qty_sum).toFixed(2)}</td>
          <td>${Number(t.rev_sum).toFixed(2)} ج</td>
          <td class="cost-col text-success" style="${canSeeCost ? '' : 'display:none'}"><b>${Number(t.prof_sum).toFixed(2)} ج</b></td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="text-center muted">لا توجد بيانات</td></tr>';
  },

  // =========================================================
  // 5. سجل الرقابة (Audit Log)
  // =========================================================
  renderAuditLog() {
    if (!App.hasPerm('audit_view')) return;
    const userFilterEl = document.getElementById('auditFilterUser');
    const prevSelected = userFilterEl.value;
    const distinctUsers = DB.all('SELECT DISTINCT user_name FROM audit_log ORDER BY user_name ASC');
    userFilterEl.innerHTML = '<option value="all">كل الموظفين</option>' +
      distinctUsers.map(u => `<option value="${App.esc(u.user_name)}">${App.esc(u.user_name)}</option>`).join('');
    if ([...userFilterEl.options].some(o => o.value === prevSelected)) userFilterEl.value = prevSelected;

    const uVal = userFilterEl.value;
    const aVal = document.getElementById('auditFilterAction').value;
    const q = (document.getElementById('auditSearchInput').value || '').trim().toLowerCase();

    const logs = DB.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').filter(l => {
      if (uVal !== 'all' && l.user_name !== uVal) return false;
      if (aVal !== 'all' && l.action_category !== aVal) return false;
      if (q && !(l.details + ' ' + l.action_type + ' ' + l.old_value + ' ' + l.new_value).toLowerCase().includes(q)) return false;
      return true;
    });

    const badgeMap = {
      LOGIN: 'badge-blue', SALE: 'badge-green', HOLD: 'badge-amber',
      RETURN: 'badge-red', PRICE: 'badge-amber', SHIFT: 'badge-blue',
      STOCK: 'badge-gray', USER: 'badge-red', DB: 'badge-gray'
    };

    document.getElementById('auditLogTbody').innerHTML = logs.length
      ? logs.map(l => `<tr>
          <td>#${l.id}</td>
          <td style="white-space:nowrap;">${App.formatDateTime12(l.created_at)}</td>
          <td><b>${App.esc(l.user_name)}</b></td>
          <td><span class="badge ${badgeMap[l.action_category] || 'badge-gray'}">${App.esc(l.action_type)}</span></td>
          <td>${App.esc(l.details)}</td>
          <td style="font-size:12px;">${(l.old_value || l.new_value) ? `${App.esc(l.old_value)} ⬅️ <b>${App.esc(l.new_value)}</b>` : '-'}</td>
        </tr>`).join('')
      : '<tr><td colspan="6" class="text-center muted">لا توجد سجلات مطابقة</td></tr>';
  },

  exportAuditCsv() {
    const logs = DB.all('SELECT id, created_at, user_name, action_type, details, old_value, new_value FROM audit_log ORDER BY id DESC');
    const header = ['ID', 'التوقيت', 'الموظف', 'الحدث', 'التفاصيل', 'قبل', 'بعد'];
    const lines = [header.join(',')].concat(logs.map(l =>
      [l.id, App.formatDateTime12(l.created_at), l.user_name, l.action_type, l.details, l.old_value, l.new_value]
        .map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')
    ));
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `audit_log_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  },

  // =========================================================
  // 6. إدارة الموظفين وتخصيص الصلاحيات
  // =========================================================
  buildPermsCheckboxes() {
    const wrap = document.getElementById('userPermsCheckboxes');
    wrap.innerHTML = PERMISSIONS_LIST.map(p => `
      <label class="perm-check-item">
        <input type="checkbox" class="usr-perm-cb" value="${p.key}" />
        <span>${p.label}</span>
      </label>
    `).join('');
  },

  applyRolePreset(roleKey) {
    const preset = ROLE_PRESETS[roleKey];
    if (!preset) return;
    document.getElementById('usrRole').value = roleKey;
    document.getElementById('usrMaxDiscount').value = preset.max_discount_pct;
    document.querySelectorAll('.usr-perm-cb').forEach(cb => {
      cb.checked = preset.perms.includes(cb.value);
    });
  },

  renderUsersTab() {
    if (!App.hasPerm('users_manage')) return;
    const users = DB.all('SELECT * FROM users ORDER BY id ASC');
    const roleLabels = { admin: 'مدير عام', supervisor: 'مشرف', accountant: 'محاسب', cashier: 'كاشير' };

    document.getElementById('usersTableTbody').innerHTML = users.map(u => {
      const perms = JSON.parse(u.permissions_json || '[]');
      return `<tr>
        <td><b>${App.esc(u.name)}</b><br><small class="muted">${perms.length} صلاحية</small></td>
        <td><span class="badge badge-blue">${roleLabels[u.role] || u.role}</span></td>
        <td>${u.max_discount_pct}%</td>
        <td><span class="badge ${u.active ? 'badge-green' : 'badge-red'}">${u.active ? 'نشط' : 'موقوف'}</span></td>
        <td><button class="btn btn-xs btn-primary" onclick="AdminModule.editUser(${u.id})">⚙️ تعديل</button></td>
      </tr>`;
    }).join('');
  },

  editUser(userId) {
    const u = DB.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (!u) return;
    document.getElementById('userFormTitle').textContent = `⚙️ تعديل صلاحيات: ${u.name}`;
    document.getElementById('editUserId').value = u.id;
    document.getElementById('usrName').value = u.name;
    document.getElementById('usrPin').value = u.pin;
    document.getElementById('usrRole').value = u.role;
    document.getElementById('usrMaxDiscount').value = u.max_discount_pct;
    document.getElementById('usrActive').value = String(u.active);

    const perms = JSON.parse(u.permissions_json || '[]');
    document.querySelectorAll('.usr-perm-cb').forEach(cb => {
      cb.checked = perms.includes(cb.value);
    });
  },

  resetUserForm() {
    document.getElementById('userFormTitle').textContent = '➕ إضافة موظف جديد وتخصيص صلاحياته';
    document.getElementById('editUserId').value = '';
    document.getElementById('usrName').value = '';
    document.getElementById('usrPin').value = '';
    document.getElementById('usrActive').value = '1';
    this.applyRolePreset('cashier');
  },

  async saveUserAndPerms() {
    if (!App.hasPerm('users_manage')) return App.toast('لا تملك صلاحية إدارة الموظفين', 'error');

    const editId = document.getElementById('editUserId').value;
    const name = document.getElementById('usrName').value.trim();
    const pin = document.getElementById('usrPin').value.trim();
    const role = document.getElementById('usrRole').value;
    const maxDisc = Math.min(100, Math.max(0, parseFloat(document.getElementById('usrMaxDiscount').value) || 0));
    const active = parseInt(document.getElementById('usrActive').value, 10);
    const selectedPerms = [...document.querySelectorAll('.usr-perm-cb:checked')].map(cb => cb.value);

    if (!name || !pin) return App.toast('أدخل الاسم والرمز السري', 'error');

    // منع تعطيل أو سحب صلاحية إدارة المستخدمين من آخر مدير نشط
    if (editId) {
      const otherAdmins = DB.all('SELECT * FROM users WHERE id != ? AND active = 1', [editId])
        .filter(u => JSON.parse(u.permissions_json || '[]').includes('users_manage'));
      if (!otherAdmins.length && (!active || !selectedPerms.includes('users_manage'))) {
        App.toast('لا يمكن إيقاف آخر مدير يملك صلاحية إدارة الموظفين!', 'error');
        return;
      }

      const oldU = DB.get('SELECT * FROM users WHERE id = ?', [editId]);
      DB.run(
        `UPDATE users SET name=?, pin=?, role=?, active=?, permissions_json=?, max_discount_pct=? WHERE id=?`,
        [name, pin, role, active, JSON.stringify(selectedPerms), maxDisc, editId]
      );
      DB.logAudit(
        'USER',
        'PERMISSIONS_UPDATE',
        `تحديث بيانات وصلاحيات الموظف (${name})`,
        `صلاحيات:${JSON.parse(oldU.permissions_json).length} | خصم:${oldU.max_discount_pct}%`,
        `صلاحيات:${selectedPerms.length} | خصم:${maxDisc}% | حالة:${active ? 'نشط' : 'موقوف'}`
      );
      // تحديث جلسة المستخدم الحالي لو عدّل نفسه
      if (Number(editId) === App.currentUser.id) {
        App.reloadCurrentUser();
      }
      App.toast(`تم تحديث صلاحيات ${name}`, 'success');
    } else {
      DB.run(
        `INSERT INTO users (name, pin, role, active, permissions_json, max_discount_pct, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [name, pin, role, active, JSON.stringify(selectedPerms), maxDisc, new Date().toISOString()]
      );
      DB.logAudit('USER', 'USER_ADD', `إضافة موظف جديد: ${name} (${role}) بعدد ${selectedPerms.length} صلاحية وحد خصم ${maxDisc}%`);
      App.toast(`تمت إضافة الموظف ${name} بنجاح`, 'success');
    }

    await DB.persist();
    this.renderUsersTab();
    this.resetUserForm();
    App.applyPermissionsToUI();
  },

  // =========================================================
  // 7. نافذة إدارة SQLite ومستكشف SQL
  // =========================================================
  openDbModal() {
    if (!App.hasPerm('db_manage')) return App.toast('هذه الشاشة للمدير فقط', 'error');
    const tables = DB.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    document.getElementById('sqlTablesSummary').innerHTML = tables.map(t => {
      const cnt = DB.get(`SELECT COUNT(*) AS c FROM "${t.name}"`).c;
      return `<button type="button" class="sql-chip" onclick="AdminModule.quickSelectTable('${t.name}')">${t.name} (${cnt})</button>`;
    }).join('');
    DB.updateDbStatusUI();
    document.getElementById('dbModal').classList.remove('hidden');
  },

  closeDbModal() {
    document.getElementById('dbModal').classList.add('hidden');
  },

  quickSelectTable(tbl) {
    document.getElementById('sqlQueryInput').value = `SELECT * FROM ${tbl} ORDER BY id DESC LIMIT 20;`;
    this.runSqlExplorer();
  },

  runSqlExplorer() {
    const sql = document.getElementById('sqlQueryInput').value.trim();
    const statusEl = document.getElementById('sqlQueryStatus');
    const wrap = document.getElementById('sqlResultWrap');
    if (!/^select\b/i.test(sql)) {
      statusEl.textContent = 'مسموح فقط باستعلامات القراءة SELECT حفاظاً على سلامة البيانات.';
      return;
    }
    try {
      const res = DB.db.exec(sql);
      if (!res.length) {
        statusEl.textContent = 'لا توجد صفوف مطابقة.';
        wrap.innerHTML = '';
        return;
      }
      const { columns, values } = res[0];
      statusEl.textContent = `تم جلب ${values.length} صف.`;
      wrap.innerHTML = `
        <table class="data-table">
          <thead><tr>${columns.map(c => `<th>${App.esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${values.map(row => `<tr>${row.map(v => `<td>${App.esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      `;
    } catch (err) {
      statusEl.textContent = `خطأ SQL: ${err.message}`;
    }
  }
};
