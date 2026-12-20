/* =========================================================
   js/returns.js - وحدة مرتجعات المبيعات المرتبطة بالفواتير والدرج
   ========================================================= */

window.ReturnsModule = {
  loadedSale: null,
  loadedItems: [],

  init() {
    document.getElementById('btnSearchInvoiceForReturn').addEventListener('click', () => {
      const id = parseInt(document.getElementById('returnSearchInvId').value, 10);
      if (!id) { App.toast('أدخل رقم فاتورة صحيح', 'warn'); return; }
      this.loadInvoice(id);
    });
    document.getElementById('btnConfirmReturn').addEventListener('click', () => this.submitReturn());
  },

  refresh() {
    this.renderRecentInvoices();
    this.renderReturnsHistory();
  },

  renderRecentInvoices() {
    const sales = DB.all('SELECT id, created_at, total, user_name FROM sales ORDER BY id DESC LIMIT 8');
    const wrap = document.getElementById('recentInvoicesForReturn');
    if (!sales.length) {
      wrap.innerHTML = '<span class="muted">لا توجد فواتير مبيعات بعد</span>';
      return;
    }
    wrap.innerHTML = sales.map(s => `
      <button type="button" class="recent-inv-chip" onclick="ReturnsModule.loadInvoice(${s.id})">
        فاتورة #${s.id} (${Number(s.total).toFixed(2)} ج)
      </button>
    `).join('');
  },

  loadInvoice(saleId) {
    if (!App.hasPerm('pos_return')) {
      App.toast('ليس لديك صلاحية عمل مرتجعات', 'error');
      return;
    }
    const sale = DB.get('SELECT * FROM sales WHERE id = ?', [saleId]);
    if (!sale) {
      App.toast(`لم يتم العثور على فاتورة رقم #${saleId}`, 'error');
      document.getElementById('returnInvoiceBox').classList.add('hidden');
      return;
    }

    const items = DB.all(`
      SELECT si.*,
        COALESCE((SELECT SUM(ri.qty) FROM return_items ri WHERE ri.sale_item_id = si.id), 0) AS prev_returned
      FROM sale_items si
      WHERE si.sale_id = ?
    `, [saleId]);

    this.loadedSale = sale;
    this.loadedItems = items;
    document.getElementById('returnSearchInvId').value = saleId;

    document.getElementById('returnInvMeta').innerHTML = `
      <div><b>فاتورة #${sale.id}</b> — الكاشير: ${App.esc(sale.user_name)}</div>
      <div>التوقيت: ${App.formatDateTime12(sale.created_at)}</div>
      <div>إجمالي الفاتورة: <b>${Number(sale.total).toFixed(2)} ج</b> ${sale.discount_pct > 0 ? `(بخصم ${sale.discount_pct}%)` : ''}</div>
    `;

    const tbody = document.getElementById('returnItemsTbody');
    tbody.innerHTML = items.map((it, idx) => {
      const remaining = Math.max(0, Number((it.qty - it.prev_returned).toFixed(3)));
      return `
        <tr>
          <td><b>${App.esc(it.product_name)}</b><br><small class="muted">${Number(it.unit_price).toFixed(2)} ج/${App.esc(it.unit)}</small></td>
          <td>${Number(it.qty).toFixed(3)}</td>
          <td>${Number(it.prev_returned).toFixed(3)}</td>
          <td><b>${remaining.toFixed(3)}</b></td>
          <td>
            <input type="number" class="tbl-input ret-qty-input" data-idx="${idx}"
              min="0" max="${remaining}" step="0.05" value="0" ${remaining <= 0 ? 'disabled' : ''}
              oninput="ReturnsModule.recalcRefund()" />
          </td>
          <td>
            <select class="ret-action-select" data-idx="${idx}" ${remaining <= 0 ? 'disabled' : ''}>
              <option value="restock">إرجاع للمخزون (سليم)</option>
              <option value="waste">تحويل للهالك (تالف)</option>
            </select>
          </td>
        </tr>
      `;
    }).join('');

    document.getElementById('returnInvoiceBox').classList.remove('hidden');
    this.recalcRefund();
  },

  recalcRefund() {
    if (!this.loadedSale) return;
    const discFactor = 1 - (Number(this.loadedSale.discount_pct || 0) / 100);
    let totalRefund = 0;

    document.querySelectorAll('.ret-qty-input').forEach(inp => {
      const idx = parseInt(inp.dataset.idx, 10);
      const item = this.loadedItems[idx];
      const remaining = Math.max(0, Number((item.qty - item.prev_returned).toFixed(3)));
      let q = parseFloat(inp.value) || 0;
      if (q > remaining) { q = remaining; inp.value = remaining; }
      if (q < 0) { q = 0; inp.value = 0; }
      totalRefund += q * Number(item.unit_price) * discFactor;
    });

    document.getElementById('returnTotalRefund').textContent = `${totalRefund.toFixed(2)} ج`;
    return Number(totalRefund.toFixed(2));
  },

  async submitReturn() {
    if (!App.hasPerm('pos_return')) {
      App.toast('ليس لديك صلاحية تنفيذ المرتجعات', 'error');
      return;
    }
    const openShift = App.getOpenShift();
    if (!openShift) {
      App.toast('يجب فتح اليومية أولاً لخصم قيمة المرتجع من عهدة الدرج', 'error');
      return;
    }
    if (!this.loadedSale) return;

    const discFactor = 1 - (Number(this.loadedSale.discount_pct || 0) / 100);
    const chosen = [];
    document.querySelectorAll('.ret-qty-input').forEach(inp => {
      const idx = parseInt(inp.dataset.idx, 10);
      const qty = parseFloat(inp.value) || 0;
      if (qty > 0) {
        const item = this.loadedItems[idx];
        const actionType = document.querySelector(`.ret-action-select[data-idx="${idx}"]`).value;
        const refundAmount = Number((qty * Number(item.unit_price) * discFactor).toFixed(2));
        chosen.push({ item, qty, actionType, refundAmount });
      }
    });

    if (!chosen.length) {
      App.toast('حدد كمية واحدة على الأقل للإرجاع', 'warn');
      return;
    }

    const totalRefund = Number(chosen.reduce((s, c) => s + c.refundAmount, 0).toFixed(2));
    const reason = document.getElementById('returnReasonSelect').value;
    const notes = document.getElementById('returnNoteInput').value.trim();
    const now = new Date().toISOString();

    try {
      DB.run('BEGIN TRANSACTION');
      DB.run(
        `INSERT INTO returns (sale_id, shift_id, created_at, user_id, user_name, total_refund, reason, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [this.loadedSale.id, openShift.id, now, App.currentUser.id, App.currentUser.name, totalRefund, reason, notes]
      );
      const returnId = DB.lastInsertId();

      for (const c of chosen) {
        DB.run(
          `INSERT INTO return_items (return_id, sale_item_id, product_id, product_name, qty, unit_price, unit_cost, refund_amount, action_type)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [returnId, c.item.id, c.item.product_id, c.item.product_name, c.qty, c.item.unit_price, c.item.unit_cost, c.refundAmount, c.actionType]
        );

        if (c.actionType === 'restock') {
          DB.run('UPDATE products SET stock = stock + ? WHERE id = ?', [c.qty, c.item.product_id]);
        } else {
          // تحويل مباشر لسجل الهالك بدون إعادته للمخزون القابل للبيع
          const loss = Number((c.qty * Number(c.item.unit_cost)).toFixed(2));
          DB.run(
            `INSERT INTO waste (created_at, product_id, product_name, qty, unit_cost, total_loss, waste_type, reason, user_name)
             VALUES (?, ?, ?, ?, ?, ?, 'مرتجع تالف', ?, ?)`,
            [now, c.item.product_id, c.item.product_name, c.qty, c.item.unit_cost, loss, `مرتجع فاتورة #${this.loadedSale.id}: ${reason}`, App.currentUser.name]
          );
        }
      }

      const itemsDesc = chosen.map(c => `${c.item.product_name} (${c.qty} - ${c.actionType === 'restock' ? 'للمخزون' : 'للهالك'})`).join('، ');
      DB.logAudit(
        'RETURN',
        'RETURN_CREATE',
        `مرتجع #${returnId} على فاتورة #${this.loadedSale.id} بقيمة ${totalRefund.toFixed(2)} ج | ${itemsDesc} | السبب: ${reason}`,
        `فاتورة #${this.loadedSale.id}`,
        `استرداد ${totalRefund.toFixed(2)} ج`
      );

      DB.run('COMMIT');
      await DB.persist();

      this.printReturnReceipt(returnId);
      this.loadInvoice(this.loadedSale.id);
      this.renderReturnsHistory();
      document.getElementById('returnNoteInput').value = '';
      App.toast(`تم تسجيل المرتجع #${returnId} وخصم ${totalRefund.toFixed(2)} ج من الدرج`, 'success');
    } catch (err) {
      DB.run('ROLLBACK');
      console.error(err);
      App.toast('فشل تسجيل المرتجع', 'error');
    }
  },

  renderReturnsHistory() {
    const rows = DB.all('SELECT * FROM returns ORDER BY id DESC LIMIT 40');
    const tbody = document.getElementById('returnsHistoryTbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center muted">لا توجد مرتجعات مسجلة</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(r => `
      <tr>
        <td><b>#${r.id}</b></td>
        <td>فاتورة #${r.sale_id}</td>
        <td>${App.formatDateTime12(r.created_at)}</td>
        <td>${App.esc(r.user_name)}</td>
        <td class="text-danger"><b>-${Number(r.total_refund).toFixed(2)} ج</b></td>
        <td>${App.esc(r.reason)}</td>
        <td><button class="btn btn-xs btn-outline" onclick="ReturnsModule.printReturnReceipt(${r.id})">🖨️</button></td>
      </tr>
    `).join('');
  },

  printReturnReceipt(returnId) {
    const ret = DB.get('SELECT * FROM returns WHERE id = ?', [returnId]);
    if (!ret) return;
    const items = DB.all('SELECT * FROM return_items WHERE return_id = ?', [returnId]);
    const shopName = App.getShopName();

    document.getElementById('printReceiptArea').innerHTML = `
      <div class="rcpt-center">
        <h3 style="margin:0;">${App.esc(shopName)}</h3>
        <div><b>إيصال مرتجع مبيعات #${ret.id}</b></div>
        <div>مرجع الفاتورة الأصلية: #${ret.sale_id}</div>
        <div>${App.formatDateTime12(ret.created_at)}</div>
        <div>الموظف: ${App.esc(ret.user_name)}</div>
      </div>
      <div class="rcpt-line"></div>
      <table class="rcpt-table">
        <thead><tr><th>الصنف</th><th>الكمية</th><th>المسترد</th></tr></thead>
        <tbody>
          ${items.map(i => `
            <tr>
              <td>${App.esc(i.product_name)}</td>
              <td>${Number(i.qty).toFixed(3)}</td>
              <td>${Number(i.refund_amount).toFixed(2)} ج</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div class="rcpt-line"></div>
      <div style="font-size:14px;">إجمالي المبلغ المسترد: <b>${Number(ret.total_refund).toFixed(2)} ج</b></div>
      <div>السبب: ${App.esc(ret.reason)}</div>
      <div class="rcpt-line"></div>
      <div class="rcpt-center">تمت المعالجة المحاسبية بنجاح</div>
    `;
    window.print();
  }
};
