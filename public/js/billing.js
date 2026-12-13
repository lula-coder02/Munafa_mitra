import { store, saveWorkspace } from './state.js';
import { renderAll } from './inventory.js';
import { handleScannedBarcode, showToast } from './scanner.js';

let cachedPdfFile = null;
let cachedPdfBillId = null;

export function playPaymentSuccessSound(amount) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1174.66].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.26);
    });
  } catch {}

  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(`Payment successful. Rupees ${amount} received.`);
      utter.lang = 'en-IN';
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    }
  } catch {}
}

export function toggleLoosePicker() {
  document.getElementById('loose-picker')?.classList.toggle('hidden');
  renderQuickItems();
}

export function handleScanKey(e) {
  if (e.key !== 'Enter') return;
  const input = document.getElementById('scan-input');
  const code = input.value.trim();
  if (!code) return;
  input.value = '';
  handleScannedBarcode(code);
  renderQuickItems();
}

export function addToCart(id) {
  const item = store.items.find(i => i.id === id);
  if (!item || item.stock <= 0) return showToast('Out of stock!');
  const existing = store.cart.find(c => c.id === id);
  if ((existing?.qty || 0) + 1 > item.stock) return showToast('Stock limit reached!');
  if (existing) existing.qty += 1;
  else store.cart.push({ id: item.id, name: item.name, cost: item.cost, price: item.price, qty: 1 });
  renderCart();
}

export async function editCartItem(id) {
  const line = store.cart.find(c => c.id === id);
  if (!line) return;

  const newPriceStr = prompt(`${line.name} ka naya Price (₹) enter karein:`, String(line.price));
  if (newPriceStr === null) return;
  const newPrice = Number(newPriceStr);
  if (!newPrice || newPrice <= 0) return showToast('Valid price enter karein.');

  const newQtyStr = prompt(`${line.name} ki Quantity:`, String(line.qty));
  if (newQtyStr === null) return;
  const newQty = Math.max(1, parseInt(newQtyStr, 10) || line.qty);

  line.price = newPrice;
  line.qty = newQty;

  const inv = store.items.find(i => i.id === id);
  if (inv) {
    inv.price = newPrice;
    await saveWorkspace();
  }

  renderAll();
  showToast(`Updated: ${line.name} — ₹${newPrice} × ${newQty}`);
}

export function removeFromCart(id) {
  store.cart = store.cart.filter(c => c.id !== id);
  renderCart();
}

export function openPaymentModal() {
  if (!store.cart.length) return showToast('Pehle koi item scan ya add karein.');
  const total = store.cart.reduce((s, c) => s + c.price * c.qty, 0);
  document.getElementById('pay-modal-total').textContent = `₹${total}`;
  resetPaymentSteps();
  document.getElementById('pay-modal').classList.add('open');
}

export function closePaymentModal() {
  document.getElementById('pay-modal')?.classList.remove('open');
}

export function resetPaymentSteps() {
  document.getElementById('pay-step-modes').classList.remove('hidden');
  document.getElementById('pay-step-upi').classList.add('hidden');
  document.getElementById('pay-step-udhaar').classList.add('hidden');
}

export function showUpiQr() {
  const total = store.cart.reduce((s, c) => s + c.price * c.qty, 0);
  const upiId = localStorage.getItem('mm_upi_id') || 'munafamitra@upi';
  const shopName = store.user?.shopName || 'Munafa Mitra';
  const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(shopName)}&am=${total}&cu=INR`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(upiUri)}`;

  const qrImg = document.getElementById('upi-qr-img');
  const qrLoader = document.getElementById('upi-qr-loader');

  if (qrImg.src === qrUrl && qrImg.complete && qrImg.naturalWidth > 0) {
    qrLoader?.classList.add('hidden');
    qrImg.classList.remove('hidden');
  } else {
    if (qrLoader) {
      qrLoader.textContent = 'QR ban raha hai...';
      qrLoader.classList.remove('hidden');
    }
    qrImg.classList.add('hidden');

    qrImg.onload = () => {
      qrLoader?.classList.add('hidden');
      qrImg.classList.remove('hidden');
    };

    qrImg.onerror = () => {
      if (qrLoader) {
        qrLoader.textContent = 'QR load nahi ho paya. Back karke dobara try karein.';
        qrLoader.classList.remove('hidden');
      }
      qrImg.classList.add('hidden');
    };

    qrImg.src = qrUrl;
  }

  document.getElementById('upi-id-label').textContent = `UPI ID: ${upiId} • Amount: ₹${total}`;
  document.getElementById('pay-step-modes').classList.add('hidden');
  document.getElementById('pay-step-upi').classList.remove('hidden');
}

export function showUdhaarStep() {
  document.getElementById('pay-step-modes').classList.add('hidden');
  document.getElementById('pay-step-udhaar').classList.remove('hidden');
  document.getElementById('pay-cust-name').focus();
}

function buildReceiptHtml(bill) {
  const shopName = store.user?.shopName || 'Munafa Mitra';
  const dateStr = new Date(bill.createdAt).toLocaleString('en-IN');
  const rows = (bill.items || []).map(i => `
    <div class="r-row">
      <span>${i.name} × ${i.qty}</span>
      <span>₹${i.price * i.qty}</span>
    </div>
  `).join('');

  return `
    <div class="r-head">
      <h3>${shopName}</h3>
      <div class="r-meta">${bill.id} • ${dateStr}</div>
      <div class="r-meta">Customer: ${bill.customerName} | Mode: ${bill.mode}</div>
    </div>
    <div class="r-divider"></div>
    <div class="r-items">${rows}</div>
    <div class="r-divider"></div>
    <div class="r-row r-total">
      <span>TOTAL</span>
      <span>₹${bill.total}</span>
    </div>
    <div class="r-foot">Thank you for shopping at ${shopName}!<br />Phir zaroor aayein.</div>
  `;
}

// Direct crisp receipt image on Canvas -> embedded inside PDF (never fails when modal is closed)
function buildReceiptPdfFileSync(bill) {
  if (!bill || !window.jspdf) return null;
  if (cachedPdfBillId === bill.id && cachedPdfFile) return cachedPdfFile;

  const shopName = store.user?.shopName || 'Munafa Mitra';
  const dateStr = new Date(bill.createdAt).toLocaleString('en-IN');
  const items = bill.items || [];

  const W = 640;
  const pad = 36;
  const lineH = 34;
  const H = 260 + items.length * lineH + 140;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Crisp white paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Subtle top border accent
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, W, 10);

  let y = 56;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 30px "Courier New", monospace';
  ctx.fillText(shopName.toUpperCase(), W / 2, y);

  y += 30;
  ctx.fillStyle = '#4b5563';
  ctx.font = '18px "Courier New", monospace';
  ctx.fillText(`${bill.id}  |  ${dateStr}`, W / 2, y);

  y += 26;
  ctx.fillText(`Customer: ${bill.customerName}  •  Mode: ${bill.mode}`, W / 2, y);

  // Dashed divider
  y += 26;
  ctx.strokeStyle = '#9ca3af';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(W - pad, y);
  ctx.stroke();

  // Column header
  y += 32;
  ctx.setLineDash([]);
  ctx.fillStyle = '#6b7280';
  ctx.font = 'bold 18px "Courier New", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('ITEM', pad, y);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', W - pad, y);

  // Item rows
  y += 28;
  ctx.fillStyle = '#111827';
  ctx.font = '20px "Courier New", monospace';
  items.forEach(item => {
    const label = `${item.name.slice(0, 26)} x${item.qty}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, pad, y);
    ctx.textAlign = 'right';
    ctx.fillText(`Rs.${item.price * item.qty}`, W - pad, y);
    y += lineH;
  });

  // Dashed divider
  y += 6;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(W - pad, y);
  ctx.stroke();

  // Total
  y += 40;
  ctx.setLineDash([]);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 28px "Courier New", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL', pad, y);
  ctx.textAlign = 'right';
  ctx.fillText(`Rs.${bill.total}`, W - pad, y);

  // Thank you footer
  y += 52;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#374151';
  ctx.font = 'bold 19px "Courier New", monospace';
  ctx.fillText(`Thank you for shopping at ${shopName}!`, W / 2, y);
  y += 26;
  ctx.font = '17px "Courier New", monospace';
  ctx.fillStyle = '#6b7280';
  ctx.fillText('Aapka din shubh ho, phir zaroor aayein.', W / 2, y);

  const imgData = canvas.toDataURL('image/png');
  const { jsPDF } = window.jspdf;
  const pdfW = 90;
  const pdfH = (H * pdfW) / W + 10;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [pdfW, pdfH] });
  doc.addImage(imgData, 'PNG', 4, 5, pdfW - 8, (H * (pdfW - 8)) / W);

  const blob = doc.output('blob');
  cachedPdfFile = new File([blob], `${bill.id}.pdf`, { type: 'application/pdf' });
  cachedPdfBillId = bill.id;
  return cachedPdfFile;
}

export function openReceiptModal(bill) {
  if (!bill) return;
  document.getElementById('receipt-print-area').innerHTML = buildReceiptHtml(bill);
  document.getElementById('receipt-modal').classList.add('open');
  // Pre-build PDF in the background so Share Sheet triggers instantly on tap
  setTimeout(() => buildReceiptPdfFileSync(bill), 200);
}

export function closeReceiptModal() {
  document.getElementById('receipt-modal')?.classList.remove('open');
}

export function printReceipt() {
  window.print();
}

export function downloadReceiptPdf() {
  const bill = store.lastBill;
  if (!bill) return showToast('Pehle koi bill banayein.');
  const pdfFile = buildReceiptPdfFileSync(bill);
  if (!pdfFile) return showToast('PDF library load ho rahi hai, 2 sec mein try karein.');

  const url = URL.createObjectURL(pdfFile);
  const a = document.createElement('a');
  a.href = url;
  a.download = pdfFile.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Saved: ${pdfFile.name}`);
}

export async function completePayment(mode) {
  if (!store.cart.length) return;
  const customerName = mode === 'UDHAAR'
    ? (document.getElementById('pay-cust-name').value.trim() || 'Udhaar Customer')
    : 'Walk-in Customer';

  let total = 0, profit = 0;
  store.cart.forEach(line => {
    total += line.price * line.qty;
    profit += (line.price - line.cost) * line.qty;
    const inv = store.items.find(i => i.id === line.id);
    if (inv) {
      inv.stock = Math.max(0, inv.stock - line.qty);
      inv.sold = (inv.sold || 0) + line.qty;
    }
  });

  const bill = {
    id: `BILL-${Date.now().toString().slice(-5)}`,
    createdAt: new Date().toISOString(),
    customerName,
    mode,
    status: mode === 'UDHAAR' ? 'PENDING' : 'PAID',
    total,
    profit: mode === 'UDHAAR' ? 0 : profit,
    items: structuredClone(store.cart)
  };

  store.bills.unshift(bill);
  store.lastBill = bill;
  cachedPdfFile = null;
  cachedPdfBillId = null;
  store.cart = [];
  document.getElementById('pay-cust-name').value = '';
  closePaymentModal();

  renderAll();

  if (mode === 'UPI' || mode === 'CASH') {
    playPaymentSuccessSound(total);
    showToast(`Payment Successful! ₹${total} (${mode})`);
  } else {
    showToast(`Added to Udhaar Khata: ₹${total}`);
  }

  openReceiptModal(bill);

  // Background sync — never blocks the receipt modal or the success voice
  saveWorkspace().catch(() => showToast('Sync delayed — will retry on next save.'));
}

function getReceiptText() {
  const shopName = store.user?.shopName || 'Munafa Mitra';
  const target = store.lastBill || {
    id: 'DRAFT',
    total: store.cart.reduce((s, c) => s + c.price * c.qty, 0)
  };
  return `Thank you for shopping at *${shopName}*! 🙏\nAapka bill (${target.id} — ₹${target.total}) niche diya gaya hai.\nAapka din shubh ho, phir zaroor aayein!`;
}

export function openWhatsAppModal() {
  if (!store.lastBill && !store.cart.length) return showToast('Pehle koi bill banayein.');
  if (store.lastBill) buildReceiptPdfFileSync(store.lastBill);
  closeReceiptModal();
  document.getElementById('wa-phone').value = '';
  document.getElementById('wa-preview').value = getReceiptText();
  document.getElementById('wa-modal').classList.add('open');
  document.getElementById('wa-phone').focus();
}

export function closeWhatsAppModal() {
  document.getElementById('wa-modal').classList.remove('open');
}

export async function confirmSendWhatsApp() {
  const digits = document.getElementById('wa-phone').value.replace(/\D/g, '');
  if (digits.length < 10) return showToast('Valid 10-digit mobile number enter karein.');
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const msg = getReceiptText();

  const pdfFile = store.lastBill ? buildReceiptPdfFileSync(store.lastBill) : null;
  closeWhatsAppModal();

  // Phone native Share Sheet: attaches PDF (with bill image) + Thank You message directly to WhatsApp
  if (pdfFile && navigator.share && (!navigator.canShare || navigator.canShare({ files: [pdfFile] }))) {
    try {
      await navigator.share({
        files: [pdfFile],
        title: `Bill from ${store.user?.shopName || 'Munafa Mitra'}`,
        text: msg
      });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  // Fallback (Desktop / browsers blocking file share): download PDF + open WhatsApp chat
  if (pdfFile) {
    const url = URL.createObjectURL(pdfFile);
    const a = document.createElement('a');
    a.href = url;
    a.download = pdfFile.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('PDF download ho gayi — WhatsApp mein attach karke bhej dein.');
  }
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
}

export function renderQuickItems() {
  const q = (document.getElementById('scan-input')?.value || '').toLowerCase();
  const list = store.items.filter(i => i.name.toLowerCase().includes(q) || i.barcode.toLowerCase().includes(q));
  const el = document.getElementById('quick-items-list');
  if (!el) return;
  el.innerHTML = list.map(i => `
    <div class="list-row">
      <div><strong>${i.name}</strong><div class="muted">${i.barcode} | Stock: ${i.stock}</div></div>
      <div style="display:flex; gap:8px; align-items:center;"><strong>₹${i.price}</strong><button class="btn btn-sm btn-primary" onclick="addToCart('${i.id}')">Add</button></div>
    </div>
  `).join('') || '<p class="muted">Inventory mein koi item nahi hai.</p>';
}

export function renderCart() {
  const total = store.cart.reduce((s, c) => s + c.price * c.qty, 0);
  const count = store.cart.reduce((s, c) => s + c.qty, 0);
  document.getElementById('cart-total').textContent = `₹${total}`;
  const countEl = document.getElementById('cart-count');
  if (countEl) countEl.textContent = `${count} items`;

  document.getElementById('cart-list').innerHTML = store.cart.map(c => `
    <div class="list-row">
      <div><strong>${c.name}</strong><div class="muted">${c.qty} pc × ₹${c.price}</div></div>
      <div style="display:flex; gap:6px; align-items:center;">
        <strong>₹${c.price * c.qty}</strong>
        <button class="btn btn-sm btn-ghost" onclick="editCartItem('${c.id}')" aria-label="Edit Price/Qty" style="padding:4px 8px;"><svg class="icon"><use href="#ic-edit" /></svg></button>
        <button class="btn btn-sm btn-ghost" onclick="removeFromCart('${c.id}')" aria-label="Remove" style="padding:4px 8px;">
          <svg class="icon" style="color:#fda4af;"><use href="#ic-trash" /></svg>
        </button>
      </div>
    </div>
  `).join('') || '<p class="muted" style="text-align:center; padding:18px 0;">Barcode scan karein ya "+ Loose" se add karein.</p>';
}