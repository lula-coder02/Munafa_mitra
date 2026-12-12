import { store, saveWorkspace } from './state.js';
import { renderQuickItems, renderCart } from './billing.js';
import { startInlineScanner, stopInlineScanner, showToast, syncToGlobalCatalog } from './scanner.js';

export function switchTab(tab) {
  document.querySelectorAll('.bnav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  ['home', 'growth', 'scan', 'history', 'profile'].forEach(t => {
    document.getElementById(`tab-${t}`)?.classList.toggle('hidden', t !== tab);
  });

  if (tab === 'scan') startInlineScanner();
  else stopInlineScanner();

  renderAll();
}

export function saveProfileUpi() {
  const upi = document.getElementById('prof-upi').value.trim();
  if (!upi || !upi.includes('@')) return showToast('Valid UPI ID enter karein (e.g. name@okaxis)');
  localStorage.setItem('mm_upi_id', upi);
  showToast('Shop UPI ID saved!');
}

export async function clearWorkspaceData() {
  if (!confirm('Saare purane demo items aur bills delete karke fresh start karna hai?')) return;
  store.items = [];
  store.bills = [];
  store.cart = [];
  store.lastBill = null;
  await saveWorkspace();
  renderAll();
  showToast('Shop data reset! Ab sab kuch fresh hai.');
}

export async function deleteInventoryItem(id) {
  store.items = store.items.filter(i => i.id !== id);
  await saveWorkspace();
  renderAll();
  showToast('Item deleted.');
}

export async function addInventoryItem() {
  const name = document.getElementById('it-name').value.trim();
  const barcode = document.getElementById('it-code').value.trim() || `SKU-${Date.now().toString().slice(-4)}`;
  const cost = Number(document.getElementById('it-cost').value) || 0;
  const price = Number(document.getElementById('it-price').value);
  const stock = Number(document.getElementById('it-stock').value);
  if (!name || price <= 0 || stock < 0) return showToast('Item name, valid price aur stock enter karein.');

  const existing = store.items.find(i => i.barcode === barcode);
  if (existing) {
    existing.name = name;
    existing.cost = cost;
    existing.price = price;
    existing.stock += stock;
    showToast(`Updated stock: ${name}`);
  } else {
    store.items.push({ id: `itm-${Date.now()}`, name, barcode, cost, price, stock, sold: 0 });
    showToast(`Item added: ${name}`);
  }

  ['it-name', 'it-code', 'it-cost', 'it-price', 'it-stock'].forEach(id => (document.getElementById(id).value = ''));
  await Promise.all([saveWorkspace(), syncToGlobalCatalog(barcode, name)]);
  renderAll();
}

export async function markPaid(billId) {
  const bill = store.bills.find(b => b.id === billId);
  if (!bill) return;
  bill.status = 'PAID';
  bill.profit = bill.items.reduce((s, l) => s + (l.price - l.cost) * l.qty, 0);
  await saveWorkspace();
  renderAll();
  showToast('Udhaar marked as Paid!');
}

export function renderAll() {
  const today = new Date().toISOString().slice(0, 10);
  const todayBills = store.bills.filter(b => b.createdAt.startsWith(today));
  const todaySales = todayBills.reduce((s, b) => s + b.total, 0);
  const todayProfit = todayBills.reduce((s, b) => s + b.profit, 0);
  const margin = todaySales > 0 ? Math.round((todayProfit / todaySales) * 100) : 0;
  const pendingUdhaar = store.bills.filter(b => b.mode === 'UDHAAR' && b.status === 'PENDING');
  const lowStockCount = store.items.filter(i => i.stock <= 5).length;

  document.getElementById('stat-sales').textContent = `₹${todaySales}`;
  document.getElementById('stat-bills').textContent = `${todayBills.length} bills today`;
  document.getElementById('stat-profit').textContent = `₹${todayProfit}`;
  document.getElementById('stat-margin').textContent = `${margin}% margin`;
  document.getElementById('stat-udhaar').textContent = `₹${pendingUdhaar.reduce((s, b) => s + b.total, 0)}`;
  document.getElementById('stat-udhaar-count').textContent = `${pendingUdhaar.length} pending`;
  document.getElementById('stat-low-stock').textContent = `${lowStockCount}`;

  if (store.user) {
    document.getElementById('prof-shop').value = store.user.shopName;
    document.getElementById('prof-email').value = store.user.email;
    document.getElementById('prof-upi').value = localStorage.getItem('mm_upi_id') || '';
  }

  renderQuickItems();
  renderCart();

  document.getElementById('inventory-list').innerHTML = store.items.map(i => `
    <div class="list-row">
      <div><strong>${i.name}</strong><div class="muted">${i.barcode} | Sell ₹${i.price} | Stock ${i.stock}</div></div>
      <div style="display:flex; gap:8px; align-items:center;">
        <span class="pill" style="${i.stock <= 5 ? 'border-color:#fb7185;color:#fda4af;' : ''}">${i.stock <= 5 ? 'Low' : 'In Stock'}</span>
        <button class="btn btn-sm btn-ghost" onclick="deleteInventoryItem('${i.id}')" aria-label="Delete">
          <svg class="icon" style="color:#fda4af;"><use href="#ic-trash" /></svg>
        </button>
      </div>
    </div>
  `).join('') || '<p class="muted">Abhi koi stock nahi hai. Upar se item add karein ya Scan karein.</p>';

  document.getElementById('udhaar-list').innerHTML = store.bills.filter(b => b.mode === 'UDHAAR').map(b => `
    <div class="list-row">
      <div><strong>${b.customerName}</strong><div class="muted">${b.id} | ₹${b.total}</div></div>
      ${b.status === 'PENDING' ? `<button class="btn btn-sm btn-primary" onclick="markPaid('${b.id}')">Mark Paid</button>` : '<span class="pill">Paid</span>'}
    </div>
  `).join('') || '<p class="muted">Abhi koi udhaar bill nahi hai.</p>';

  document.getElementById('history-list').innerHTML = store.bills.map(b => `
    <div class="list-row">
      <div>
        <strong>${b.id} — ${b.customerName}</strong>
        <div class="muted">${new Date(b.createdAt).toLocaleString('en-IN')} • ${b.mode}</div>
      </div>
      <div style="display:flex; gap:8px; align-items:center;">
        <strong>₹${b.total}</strong>
        <span class="pill">${b.status}</span>
      </div>
    </div>
  `).join('') || '<p class="muted">Abhi koi bill nahi bana hai.</p>';

  const salesMap = new Map();
  store.bills.forEach(bill => {
    (bill.items || []).forEach(line => {
      const key = line.name;
      const cur = salesMap.get(key) || { name: line.name, qty: 0, revenue: 0 };
      cur.qty += line.qty;
      cur.revenue += line.price * line.qty;
      salesMap.set(key, cur);
    });
  });

  const soldItems = [...salesMap.values()].sort((a, b) => b.qty - a.qty);
  const maxSold = Math.max(1, soldItems[0]?.qty || 1);
  document.getElementById('top-items-list').innerHTML = soldItems.map((i, idx) => {
    const pct = Math.round((i.qty / maxSold) * 100);
    return `
      <div class="top-item-card">
        <div class="top-item-head">
          <span><strong>#${idx + 1} ${i.name}</strong> <span class="muted">(${i.qty} sold)</span></span>
          <span class="pill">₹${i.revenue}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('') || '<p class="muted">Abhi koi sale nahi hui hai. Bill banate hi asli top selling items yahan dikhenge.</p>';
}
