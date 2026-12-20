/* =========================================================
   js/pos.js - وحدة الكاشير، الأوزان، باركود الميزان، وتعليق الفواتير
   ========================================================= */

window.POSModule = {
  cart: [],
  selectedCategory: 'all',
  activeModalProduct: null,
  weightMode: 'qty',

  init() {
    // البحث والتصنيف
    document.getElementById('posSearch').addEventListener('input', () => this.renderProducts());
    document.getElementById('posCatFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('.cat-chip');
      if (!btn) return;
      document.querySelectorAll('#posCatFilters .cat-chip').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      this.selectedCategory = btn.dataset.cat;
      this.renderProducts();
    });

    // باركود الميزان الإلكتروني (13 رقم يبدأ بـ 20 / 21 / 22)
    document.getElementById('posBarcode').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.handleScaleBarcode(e.target.value.trim());
        e.target.value = '';
      }
    });

    // حساب الخصم والباقي
    document.getElementById('cartDiscountPct').addEventListener('input', () => this.renderCartTotals());
    document.getElementById('cartPaidInput').addEventListener('input', () => this.renderCartTotals());

    // أزرار السلة
    document.getElementById('btnClearCart').addEventListener('click', () => {
      if (!this.cart.length) return;
      if (confirm('هل تريد تفريغ السلة الحالية؟')) {
        this.cart = [];
        document.getElementById('cartDiscountPct').value = 0;
        document.getElementById('cartPaidInput').value = '';
        this.renderCart();
      }
    });

    document.getElementById('btnCheckout').addEventListener('click', () => this.checkout());
    document.getElementById('btnHoldOrder').addEventListener('click', () => this.holdCurrentOrder());
    document.getElementById('btnViewHeldOrders').addEventListener('click', () => this.openHeldOrdersModal());

    // نافذة الوزن
    document.getElementById('wmQtyInput').addEventListener('input', () => this.updateWeightPreview());
    document.getElementById('wmMoneyInput').addEventListener('input', () => this.updateWeightPreview());
    document.getElementById('btnConfirmWeightAdd').addEventListener('click', () => this.confirmWeightAdd());
  },

  refresh() {
    const openShift = App.getOpenShift();
    document.getElementById('posShiftLockBanner').classList.toggle('hidden', !!openShift);
    document.getElementById('btnCheckout').disabled = !openShift;

    // تحديث حد الخصم المسموح للموظف الحالي
    const maxDisc = App.currentUser ? Number(App.currentUser.max_discount_pct || 0) : 0;
    const discInput = document.getElementById('cartDiscountPct');
    discInput.max = maxDisc;
    document.getElementById('maxDiscountHint').textContent = `حدك: ${maxDisc}%`;

    this.renderProducts();
    this.renderCart();
    this.updateHeldOrdersBadge();
  },

  renderProducts() {
    const q = (document.getElementById('posSearch').value || '').trim().toLowerCase();
    const products = DB.all('SELECT * FROM products WHERE active = 1 ORDER BY id ASC');
    const filtered = products.filter(p => {
      const matchCat = this.selectedCategory === 'all' || p.category === this.selectedCategory;
      const matchQ = !q || p.name.toLowerCase().includes(q) || String(p.code).includes(q);
      return matchCat && matchQ;
    });

    const grid = document.getElementById('posProductGrid');
    if (!filtered.length) {
      grid.innerHTML = '<div class="empty-state">لا توجد أصناف مطابقة</div>';
      return;
    }

    grid.innerHTML = filtered.map(p => `
      <div class="product-card" onclick="POSModule.openWeightModal(${p.id})">
        <span class="p-code">#${p.code}</span>
        <div class="p-emoji">${p.emoji || '🥬'}</div>
        <div class="p-name">${App.esc(p.name)}</div>
        <div class="p-price">${Number(p.sell_price).toFixed(2)} ج / ${App.esc(p.unit)}</div>
        <div class="p-stock">متاح: ${Number(p.stock).toFixed(2)} ${App.esc(p.unit)}</div>
      </div>
    `).join('');
  },

  // قراءة باركود الميزان (مثال: 20 1001 01500 9 => كود 1001 وزن 1.500 كيلو)
  handleScaleBarcode(code) {
    if (!code) return;
    if (/^(20|21|22)\d{11}$/.test(code)) {
      const prodCode = code.slice(2, 6);
      const grams = parseInt(code.slice(6, 11), 10);
      const qty = grams / 1000;
      const prod = DB.get('SELECT * FROM products WHERE code = ? AND active = 1', [prodCode]);
      if (!prod) {
        App.toast(`لم يتم العثور على صنف بكود الميزان ${prodCode}`, 'error');
        return;
      }
      this.addToCart(prod, qty);
      App.toast(`تمت قراءة الميزان: ${prod.name} (${qty.toFixed(3)} ${prod.unit})`, 'success');
      return;
    }
    // بحث بالكود العادي
    const prod = DB.get('SELECT * FROM products WHERE code = ? AND active = 1', [code]);
    if (prod) {
      this.openWeightModal(prod.id);
    } else {
      App.toast('باركود غير معروف', 'warn');
    }
  },

  // نافذة إدخال الوزن أو المبلغ
  openWeightModal(productId) {
    if (!App.getOpenShift()) {
      App.toast('يجب فتح اليومية أولاً قبل البيع', 'warn');
      return;
    }
    const prod = DB.get('SELECT * FROM products WHERE id = ?', [productId]);
    if (!prod) return;
    this.activeModalProduct = prod;
    document.getElementById('wmProductName').textContent = `${prod.emoji || ''} ${prod.name}`;
    document.getElementById('wmUnitPrice').textContent = Number(prod.sell_price).toFixed(2);
    document.getElementById('wmUnitName').textContent = prod.unit;
    document.getElementById('wmQtyInput').value = 1;
    document.getElementById('wmMoneyInput').value = '';
    this.setWeightMode('qty');
    document.getElementById('weightModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('wmQtyInput').select(), 50);
  },

  closeWeightModal() {
    document.getElementById('weightModal').classList.add('hidden');
    this.activeModalProduct = null;
  },

  setWeightMode(mode) {
    this.weightMode = mode;
    document.getElementById('wmTabQty').classList.toggle('active', mode === 'qty');
    document.getElementById('wmTabMoney').classList.toggle('active', mode === 'money');
    document.getElementById('wmQtySection').classList.toggle('hidden', mode !== 'qty');
    document.getElementById('wmMoneySection').classList.toggle('hidden', mode !== 'money');
    this.updateWeightPreview();
  },

  setQuickWeight(val) {
    document.getElementById('wmQtyInput').value = val;
    this.updateWeightPreview();
  },

  setQuickMoney(val) {
    document.getElementById('wmMoneyInput').value = val;
    this.updateWeightPreview();
  },

  updateWeightPreview() {
    if (!this.activeModalProduct) return;
    const price = Number(this.activeModalProduct.sell_price);
    let qty = 0, total = 0;
    if (this.weightMode === 'qty') {
      qty = Math.max(0, parseFloat(document.getElementById('wmQtyInput').value) || 0);
      total = qty * price;
    } else {
      total = Math.max(0, parseFloat(document.getElementById('wmMoneyInput').value) || 0);
      qty = price > 0 ? total / price : 0;
    }
    document.getElementById('wmPreviewQty').textContent = `${qty.toFixed(3)} ${this.activeModalProduct.unit}`;
    document.getElementById('wmPreviewTotal').textContent = `${total.toFixed(2)} ج`;
  },

  confirmWeightAdd() {
    if (!this.activeModalProduct) return;
    const price = Number(this.activeModalProduct.sell_price);
    let qty = 0;
    if (this.weightMode === 'qty') {
      qty = parseFloat(document.getElementById('wmQtyInput').value) || 0;
    } else {
      const money = parseFloat(document.getElementById('wmMoneyInput').value) || 0;
      qty = price > 0 ? money / price : 0;
    }
    if (qty <= 0) {
      App.toast('أدخل وزناً أو مبلغاً صحيحاً', 'error');
      return;
    }
    this.addToCart(this.activeModalProduct, Number(qty.toFixed(3)));
    this.closeWeightModal();
  },

  addToCart(prod, qty) {
    const existing = this.cart.find(i => i.product_id === prod.id);
    if (existing) {
      existing.qty = Number((existing.qty + qty).toFixed(3));
      existing.line_total = Number((existing.qty * existing.unit_price).toFixed(2));
    } else {
      this.cart.push({
        product_id: prod.id,
        product_name: prod.name,
        unit: prod.unit,
        qty: qty,
        unit_price: Number(prod.sell_price),
        unit_cost: Number(prod.cost_price),
        line_total: Number((qty * Number(prod.sell_price)).toFixed(2))
      });
    }
    this.renderCart();
  },

  removeCartItem(idx) {
    this.cart.splice(idx, 1);
    this.renderCart();
  },

  renderCart() {
    const list = document.getElementById('cartItemsList');
    if (!this.cart.length) {
      list.innerHTML = '<div class="empty-state">اضغط على أي صنف للإضافة للسلة</div>';
    } else {
      list.innerHTML = this.cart.map((item, idx) => `
        <div class="cart-row">
          <div class="cart-row-info">
            <b>${App.esc(item.product_name)}</b>
            <small>${item.qty.toFixed(3)} ${App.esc(item.unit)} × ${item.unit_price.toFixed(2)} ج</small>
          </div>
          <div class="cart-row-right">
            <span class="cart-row-total">${item.line_total.toFixed(2)} ج</span>
            <button class="btn btn-xs btn-danger-outline" onclick="POSModule.removeCartItem(${idx})">✕</button>
          </div>
        </div>
      `).join('');
    }
    this.renderCartTotals();
  },

  getCartSummary() {
    const subtotal = this.cart.reduce((s, i) => s + i.line_total, 0);
    let discPct = 0;
    if (App.hasPerm('pos_discount')) {
      const maxDisc = Number(App.currentUser.max_discount_pct || 0);
      discPct = Math.max(0, parseFloat(document.getElementById('cartDiscountPct').value) || 0);
      if (discPct > maxDisc) {
        discPct = maxDisc;
        document.getElementById('cartDiscountPct').value = maxDisc;
        App.toast(`الحد الأقصى للخصم المسموح لك هو ${maxDisc}%`, 'warn');
      }
    }
    const discountAmount = Number((subtotal * (discPct / 100)).toFixed(2));
    const total = Number(Math.max(0, subtotal - discountAmount).toFixed(2));
    return { subtotal: Number(subtotal.toFixed(2)), discPct, discountAmount, total };
  },

  renderCartTotals() {
    const { subtotal, discountAmount, total } = this.getCartSummary();
    document.getElementById('cartSubtotal').textContent = `${subtotal.toFixed(2)} ج`;
    const discRow = document.getElementById('cartDiscountDisplayRow');
    discRow.style.display = discountAmount > 0 ? 'flex' : 'none';
    document.getElementById('cartDiscountVal').textContent = `-${discountAmount.toFixed(2)} ج`;
    document.getElementById('cartGrandTotal').textContent = `${total.toFixed(2)} ج`;

    const paid = parseFloat(document.getElementById('cartPaidInput').value) || 0;
    const change = paid > 0 ? Math.max(0, paid - total) : 0;
    document.getElementById('cartChangeDisplay').textContent = `${change.toFixed(2)} ج`;
  },

  // =========================================================
  // خاصية تعليق الفاتورة (Hold Orders)
  // =========================================================
  async holdCurrentOrder() {
    if (!App.hasPerm('pos_hold')) {
      App.toast('ليس لديك صلاحية تعليق الفواتير', 'error');
      return;
    }
    if (!this.cart.length) {
      App.toast('السلة فارغة؛ لا يوجد ما يتم تعليقه', 'warn');
      return;
    }
    const defaultLabel = `عميل منتظر (${this.cart.length} أصناف)`;
    const label = prompt('أدخل اسماً أو علامة للفاتورة المعلقة (اختياري):', defaultLabel);
    if (label === null) return; // ألغى المستخدم

    const summary = this.getCartSummary();
    DB.run(
      `INSERT INTO held_orders (label, items_json, discount_pct, total_estimate, user_id, user_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [label.trim() || defaultLabel, JSON.stringify(this.cart), summary.discPct, summary.total, App.currentUser.id, App.currentUser.name, new Date().toISOString()]
    );
    const holdId = DB.lastInsertId();
    DB.logAudit('HOLD', 'ORDER_HOLD', `تم تعليق فاتورة #${holdId} (${label.trim() || defaultLabel}) بقيمة ${summary.total.toFixed(2)} ج`);
    await DB.persist();

    this.cart = [];
    document.getElementById('cartDiscountPct').value = 0;
    document.getElementById('cartPaidInput').value = '';
    this.renderCart();
    this.updateHeldOrdersBadge();
    App.toast(`تم تعليق الفاتورة بنجاح (#${holdId})`, 'success');
  },

  updateHeldOrdersBadge() {
    const row = DB.get('SELECT COUNT(*) AS cnt FROM held_orders');
    document.getElementById('heldOrdersCount').textContent = row ? row.cnt : 0;
  },

  openHeldOrdersModal() {
    if (!App.hasPerm('pos_hold')) {
      App.toast('ليس لديك صلاحية استعراض الفواتير المعلقة', 'error');
      return;
    }
    this.renderHeldOrdersList();
    document.getElementById('heldOrdersModal').classList.remove('hidden');
  },

  closeHeldOrdersModal() {
    document.getElementById('heldOrdersModal').classList.add('hidden');
  },

  renderHeldOrdersList() {
    const rows = DB.all('SELECT * FROM held_orders ORDER BY id DESC');
    const box = document.getElementById('heldOrdersList');
    if (!rows.length) {
      box.innerHTML = '<div class="empty-state">لا توجد فواتير معلقة حالياً</div>';
      return;
    }
    box.innerHTML = rows.map(h => {
      const items = JSON.parse(h.items_json || '[]');
      const preview = items.map(i => `${i.product_name} (${i.qty})`).join('، ');
      return `
        <div class="held-card">
          <div>
            <b>#${h.id} — ${App.esc(h.label)}</b>
            <div class="muted">${App.formatDateTime12(h.created_at)} | بواسطة: ${App.esc(h.user_name)}</div>
            <div style="font-size:12.5px; margin-top:4px;">${App.esc(preview)}</div>
            <div style="font-weight:800; color:var(--primary-dark); margin-top:4px;">الإجمالي التقديري: ${Number(h.total_estimate).toFixed(2)} ج</div>
          </div>
          <div class="inline-form">
            <button class="btn btn-sm btn-primary" onclick="POSModule.resumeHeldOrder(${h.id})">▶️ استرجاع للسلة</button>
            <button class="btn btn-sm btn-danger-outline" onclick="POSModule.deleteHeldOrder(${h.id})">حذف</button>
          </div>
        </div>
      `;
    }).join('');
  },

  async resumeHeldOrder(holdId) {
    const held = DB.get('SELECT * FROM held_orders WHERE id = ?', [holdId]);
    if (!held) return;
    if (this.cart.length) {
      if (!confirm('السلة الحالية بها أصناف! هل تريد استبدالها بالفاتورة المعلقة؟')) return;
    }
    this.cart = JSON.parse(held.items_json || '[]');
    document.getElementById('cartDiscountPct').value = held.discount_pct || 0;
    DB.run('DELETE FROM held_orders WHERE id = ?', [holdId]);
    DB.logAudit('HOLD', 'ORDER_RESUME', `تم استرجاع الفاتورة المعلقة #${holdId} (${held.label}) إلى السلة`);
    await DB.persist();

    this.closeHeldOrdersModal();
    this.renderCart();
    this.updateHeldOrdersBadge();
    App.toast(`تم استرجاع الفاتورة #${holdId} للسلة`, 'success');
  },

  async deleteHeldOrder(holdId) {
    const held = DB.get('SELECT * FROM held_orders WHERE id = ?', [holdId]);
    if (!held) return;
    if (!confirm(`حذف الفاتورة المعلقة #${holdId} (${held.label})؟`)) return;
    DB.run('DELETE FROM held_orders WHERE id = ?', [holdId]);
    DB.logAudit('HOLD', 'ORDER_HOLD_DELETE', `تم حذف فاتورة معلقة #${holdId} (${held.label}) بقيمة ${Number(held.total_estimate).toFixed(2)} ج`);
    await DB.persist();
    this.renderHeldOrdersList();
    this.updateHeldOrdersBadge();
    App.toast('تم حذف الفاتورة المعلقة', 'warn');
  },

  // =========================================================
  // إتمام البيع وطباعة الإيصال
  // =========================================================
  async checkout() {
    const openShift = App.getOpenShift();
    if (!openShift) {
      App.toast('اليومية مغلقة! افتح اليومية أولاً.', 'error');
      return;
    }
    if (!this.cart.length) {
      App.toast('السلة فارغة', 'warn');
      return;
    }

    const { subtotal, discPct, discountAmount, total } = this.getCartSummary();
    let paid = parseFloat(document.getElementById('cartPaidInput').value);
    if (isNaN(paid) || paid <= 0) paid = total;
    if (paid < total) {
      App.toast('المبلغ المدفوع أقل من الإجمالي المطلوب', 'error');
      return;
    }
    const change = Number((paid - total).toFixed(2));
    const now = new Date().toISOString();

    try {
      DB.run('BEGIN TRANSACTION');
      DB.run(
        `INSERT INTO sales (shift_id, created_at, user_id, user_name, subtotal, discount_pct, discount_amount, total, paid, change_amount)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [openShift.id, now, App.currentUser.id, App.currentUser.name, subtotal, discPct, discountAmount, total, paid, change]
      );
      const saleId = DB.lastInsertId();

      for (const item of this.cart) {
        DB.run(
          `INSERT INTO sale_items (sale_id, product_id, product_name, unit, qty, unit_price, unit_cost, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [saleId, item.product_id, item.product_name, item.unit, item.qty, item.unit_price, item.unit_cost, item.line_total]
        );
        DB.run('UPDATE products SET stock = stock - ? WHERE id = ?', [item.qty, item.product_id]);
      }

      const discNote = discountAmount > 0 ? ` (خصم ${discPct}% = ${discountAmount.toFixed(2)} ج)` : '';
      DB.logAudit('SALE', 'SALE_CREATE', `فاتورة بيع #${saleId} بقيمة ${total.toFixed(2)} ج${discNote}`);
      DB.run('COMMIT');
      await DB.persist();

      this.printSaleReceipt(saleId);
      this.cart = [];
      document.getElementById('cartDiscountPct').value = 0;
      document.getElementById('cartPaidInput').value = '';
      this.renderProducts();
      this.renderCart();
      App.toast(`تم حفظ الفاتورة #${saleId} بنجاح`, 'success');
    } catch (err) {
      DB.run('ROLLBACK');
      console.error(err);
      App.toast('حدث خطأ أثناء حفظ الفاتورة', 'error');
    }
  },

  printSaleReceipt(saleId) {
    const sale = DB.get('SELECT * FROM sales WHERE id = ?', [saleId]);
    if (!sale) return;
    const items = DB.all('SELECT * FROM sale_items WHERE sale_id = ?', [saleId]);
    const shopName = App.getShopName();

    document.getElementById('printReceiptArea').innerHTML = `
      <div class="rcpt-center">
        <h3 style="margin:0;">${App.esc(shopName)}</h3>
        <div>إيصال مبيعات #${sale.id}</div>
        <div>${App.formatDateTime12(sale.created_at)}</div>
        <div>الكاشير: ${App.esc(sale.user_name)}</div>
      </div>
      <div class="rcpt-line"></div>
      <table class="rcpt-table">
        <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
        <tbody>
          ${items.map(i => `
            <tr>
              <td>${App.esc(i.product_name)}</td>
              <td>${Number(i.qty).toFixed(3)}</td>
              <td>${Number(i.unit_price).toFixed(2)}</td>
              <td>${Number(i.line_total).toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="rcpt-line"></div>
      <div>المجموع الفرعي: <b>${Number(sale.subtotal).toFixed(2)} ج</b></div>
      ${sale.discount_amount > 0 ? `<div>الخصم (${sale.discount_pct}%): <b>-${Number(sale.discount_amount).toFixed(2)} ج</b></div>` : ''}
      <div style="font-size:14px;">الإجمالي: <b>${Number(sale.total).toFixed(2)} ج</b></div>
      <div>المدفوع: ${Number(sale.paid).toFixed(2)} ج | الباقي: ${Number(sale.change_amount).toFixed(2)} ج</div>
      <div class="rcpt-line"></div>
      <div class="rcpt-center">شكراً لتعاملكم معنا!</div>
    `;
    window.print();
  }
};
