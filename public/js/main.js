import { initConfig, setAuthMode, openAuthModal, closeAuthModal, loginUser, logoutUser, togglePinVisibility } from './auth.js';
import { addToCart, editCartItem, removeFromCart, openPaymentModal, closePaymentModal, resetPaymentSteps, showUpiQr, showUdhaarStep, completePayment, openReceiptModal, closeReceiptModal, printReceipt, downloadReceiptPdf, openWhatsAppModal, closeWhatsAppModal, confirmSendWhatsApp, renderQuickItems, handleScanKey, toggleLoosePicker } from './billing.js';
import { switchTab, addInventoryItem, deleteInventoryItem, markPaid, saveProfileUpi, clearWorkspaceData } from './inventory.js';
import { closeQuickItemModal, saveQuickItem, toggleTorch, scanBarcodeFromPhoto } from './scanner.js';

async function loadPartial(slotId, path) {
  const res = await fetch(path);
  document.getElementById(slotId).innerHTML = await res.text();
}

async function boot() {
  await Promise.all([
    loadPartial('slot-icons', '/partials/icons.html'),
    loadPartial('slot-navbar', '/partials/navbar.html'),
    loadPartial('slot-landing', '/partials/landing.html'),
    loadPartial('slot-workspace', '/partials/workspace.html'),
    loadPartial('slot-modals', '/partials/modals.html')
  ]);

  Object.assign(window, {
    setAuthMode, openAuthModal, closeAuthModal, loginUser, logoutUser, togglePinVisibility,
    addToCart, editCartItem, removeFromCart, openPaymentModal, closePaymentModal, resetPaymentSteps, showUpiQr, showUdhaarStep, completePayment,
    openReceiptModal, closeReceiptModal, printReceipt, downloadReceiptPdf,
    openWhatsAppModal, closeWhatsAppModal, confirmSendWhatsApp, renderQuickItems, handleScanKey, toggleLoosePicker,
    switchTab, addInventoryItem, deleteInventoryItem, markPaid, saveProfileUpi, clearWorkspaceData,
    closeQuickItemModal, saveQuickItem, toggleTorch, scanBarcodeFromPhoto
  });

  initConfig();
}

boot();
