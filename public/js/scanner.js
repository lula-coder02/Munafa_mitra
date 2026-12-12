import { store, saveWorkspace } from './state.js';
import { addToCart } from './billing.js';
import { renderAll } from './inventory.js';

let html5Qr = null;
let mediaStream = null;
let nativeLoopId = null;
let activeTrack = null;
let cooldownUntil = 0;
let candidateCode = '';
let candidateHits = 0;
let candidateTime = 0;
let modalPaused = false;
let torchOn = false;

export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.frequency.value = 1150;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {}
}

export async function syncToGlobalCatalog(barcode, name) {
  const cleanCode = String(barcode || '').trim();
  const cleanName = String(name || '').trim();
  if (!cleanCode || !cleanName) return;
  try {
    await fetch('/api/catalog/upsert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ barcode: cleanCode, name: cleanName })
    });
  } catch {}
}

async function lookupBarcodeOnline(code) {
  try {
    const localRes = await fetch(`/api/catalog/${encodeURIComponent(code)}`);
    if (localRes.ok) {
      const localData = await localRes.json();
      if (localData?.found && localData.name) return localData.name;
    }
  } catch {}

  try {
    if (/^(978|979)\d{10}$/.test(code)) {
      const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${code}`);
      const data = await res.json();
      const title = data?.items?.[0]?.volumeInfo?.title;
      if (title) return title;
    }

    const res = await fetch(`https://world.openfoodfacts.org/api/v0/product/${code}.json`);
    const data = await res.json();
    if (data?.status === 1 && data.product?.product_name) {
      return data.product.product_name;
    }
  } catch {}
  return '';
}

function onCameraDecode(rawCode) {
  const clean = String(rawCode || '').trim();
  const now = Date.now();
  if (!clean || modalPaused || now < cooldownUntil) return;

  // Stability check: same barcode 2 baar lagatar read ho tabhi accept karo
  if (clean === candidateCode && now - candidateTime < 1000) {
    candidateHits += 1;
  } else {
    candidateCode = clean;
    candidateHits = 1;
  }
  candidateTime = now;

  if (candidateHits < 2) return;

  candidateCode = '';
  candidateHits = 0;
  handleScannedBarcode(clean);
}

export async function handleScannedBarcode(code) {
  const clean = String(code || '').trim();
  const now = Date.now();
  if (!clean || modalPaused || now < cooldownUntil) return;

  cooldownUntil = now + 4000;
  playBeep();

  const found = store.items.find(i => i.barcode.toLowerCase() === clean.toLowerCase());
  if (found) {
    addToCart(found.id);
    showToast(`Added: ${found.name} (₹${found.price}) • Next scan in 4s`);
    return;
  }

  modalPaused = true;
  document.getElementById('qi-code').value = clean;
  document.getElementById('qi-name').value = '';
  document.getElementById('qi-price').value = '';
  document.getElementById('qi-stock').value = '10';
  document.getElementById('qi-status').textContent = 'Catalog mein product search ho raha hai...';
  document.getElementById('quick-item-modal').classList.add('open');

  const detectedName = await lookupBarcodeOnline(clean);
  if (detectedName) {
    document.getElementById('qi-name').value = detectedName;
    document.getElementById('qi-status').textContent = 'Catalog mein mil gaya! Bas Price daal kar Save karein.';
    document.getElementById('qi-price').focus();
  } else {
    document.getElementById('qi-status').textContent = 'Naya item hai — naam aur price daal kar save karein.';
    document.getElementById('qi-name').focus();
  }
}

export function closeQuickItemModal() {
  document.getElementById('quick-item-modal')?.classList.remove('open');
  modalPaused = false;
  cooldownUntil = Date.now() + 3000;
}

export async function saveQuickItem() {
  const barcode = document.getElementById('qi-code').value.trim();
  const name = document.getElementById('qi-name').value.trim();
  const price = Number(document.getElementById('qi-price').value);
  const stock = Number(document.getElementById('qi-stock').value) || 10;

  if (!name || price <= 0) return showToast('Valid naam aur price enter karein.');

  const newItem = {
    id: `itm-${Date.now()}`,
    name,
    barcode,
    cost: Math.round(price * 0.85),
    price,
    stock,
    sold: 0
  };

  store.items.push(newItem);
  await Promise.all([saveWorkspace(), syncToGlobalCatalog(barcode, name)]);
  addToCart(newItem.id);
  renderAll();
  closeQuickItemModal();
  showToast(`Saved & Added: ${name} (₹${price})`);
}

export async function toggleTorch() {
  try {
    torchOn = !torchOn;
    if (activeTrack) {
      await activeTrack.applyConstraints({ advanced: [{ torch: torchOn }] });
    } else if (html5Qr?.isScanning) {
      await html5Qr.applyVideoConstraints({ advanced: [{ torch: torchOn }] });
    } else {
      torchOn = false;
      return showToast('Camera chalu hone dein.');
    }
    const btn = document.getElementById('torch-btn');
    if (btn) btn.textContent = torchOn ? 'Flash ON' : 'Flash';
  } catch {
    torchOn = false;
    showToast('Is device par flash supported nahi hai.');
  }
}

export async function scanBarcodeFromPhoto(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;

  showToast('Photo se barcode read ho raha hai...');
  try {
    // 1. Native BarcodeDetector se photo scan (sabse accurate)
    if ('BarcodeDetector' in window) {
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']
      });
      const results = await detector.detect(bitmap);
      if (results?.[0]?.rawValue) {
        cooldownUntil = 0;
        await handleScannedBarcode(results[0].rawValue);
        return;
      }
    }

    // 2. Fallback: Html5Qrcode file scan
    if (typeof window.Html5Qrcode !== 'undefined') {
      await stopInlineScanner();
      const fileScanner = new window.Html5Qrcode('scanner-reader', { verbose: false });
      const decodedText = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      cooldownUntil = 0;
      await handleScannedBarcode(decodedText);
      startInlineScanner();
      return;
    }

    showToast('Photo mein barcode clear nahi mila — thoda paas se click karein.');
  } catch {
    showToast('Photo mein barcode clear nahi mila — thoda paas se click karein.');
    startInlineScanner();
  }
}

async function startNativeScanner(container) {
  const detector = new window.BarcodeDetector({
    formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']
  });

  mediaStream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      focusMode: { ideal: 'continuous' }
    },
    audio: false
  });

  activeTrack = mediaStream.getVideoTracks()[0];

  // Slight zoom (1.6x - 2x) helps phone camera read small 1D packet barcodes sharply
  try {
    const caps = activeTrack.getCapabilities?.();
    if (caps?.zoom) {
      const targetZoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min, 1.8));
      await activeTrack.applyConstraints({ advanced: [{ zoom: targetZoom }] });
    }
  } catch {}

  container.innerHTML = `
    <div style="position:relative; width:100%; height:100%; overflow:hidden; border-radius:14px; background:#000;">
      <video id="native-scan-video" autoplay playsinline muted style="width:100%; height:100%; object-fit:cover;"></video>
      <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; pointer-events:none;">
        <div style="width:82%; height:44%; border:2px solid #f59e0b; border-radius:12px; box-shadow:0 0 0 9999px rgba(0,0,0,0.38);"></div>
      </div>
    </div>
  `;

  const video = document.getElementById('native-scan-video');
  video.srcObject = mediaStream;
  await video.play();

  const scanFrame = async () => {
    if (!mediaStream) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA && !modalPaused && Date.now() >= cooldownUntil) {
      try {
        const codes = await detector.detect(video);
        if (codes?.length && codes[0].rawValue) {
          onCameraDecode(codes[0].rawValue);
        }
      } catch {}
    }
    nativeLoopId = setTimeout(scanFrame, 140);
  };

  scanFrame();
}

export async function startInlineScanner() {
  const container = document.getElementById('scanner-reader');
  if (!container || mediaStream || html5Qr?.isScanning) return;

  // 1. Try Native BarcodeDetector (Android Chrome / Edge — best for 1D barcodes)
  if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
    try {
      await startNativeScanner(container);
      return;
    } catch (err) {
      console.warn('Native scanner fallback:', err);
      await stopInlineScanner();
    }
  }

  // 2. Fallback: Html5Qrcode (full-frame scan without tiny box restriction)
  if (typeof window.Html5Qrcode === 'undefined') {
    showToast('Scanner load ho raha hai, 2 sec mein try karein.');
    return;
  }

  try {
    const F = window.Html5QrcodeSupportedFormats;
    const formatsToSupport = F
      ? [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.QR_CODE]
      : undefined;

    html5Qr = new window.Html5Qrcode('scanner-reader', {
      formatsToSupport,
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false
    });

    await html5Qr.start(
      { facingMode: 'environment' },
      { fps: 10 },
      decodedText => onCameraDecode(decodedText)
    );
  } catch (err) {
    console.warn('Camera start failed:', err);
    showToast('Camera allow karein ya "Photo" / "+ Loose" use karein.');
  }
}

export async function stopInlineScanner() {
  torchOn = false;
  if (nativeLoopId) {
    clearTimeout(nativeLoopId);
    nativeLoopId = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
    mediaStream = null;
    activeTrack = null;
  }
  if (html5Qr) {
    try {
      if (html5Qr.isScanning) await html5Qr.stop();
      html5Qr.clear();
    } catch {}
    html5Qr = null;
  }
}
