export const store = {
  user: null,
  authMode: 'signin',
  items: [],
  bills: [],
  cart: [],
  lastBill: null
};

export async function saveWorkspace() {
  if (!store.user) return;
  const res = await fetch('/api/workspace/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: store.user.email,
      shopName: store.user.shopName,
      items: store.items,
      bills: store.bills
    })
  });
  // The save endpoint is bound to the signed session cookie.
  if (!res.ok) console.warn('Workspace save failed:', res.status);
}
