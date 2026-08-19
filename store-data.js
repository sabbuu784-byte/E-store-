/* =========================================================
   store-data.js  (ES module)

   Two modes, same API:
   - LOCAL MODE (default): everything lives in localStorage.
     Works instantly, no setup, good for demoing on one machine.
   - SUPABASE MODE: as soon as you fill in SUPABASE_URL and
     SUPABASE_ANON_KEY below, every function below transparently
     switches to real network calls — real accounts, shared
     inventory, persistent orders across devices.

   Nothing in index.html / admin.html needs to change when you
   switch modes — they only ever call the Store.* functions.
   ========================================================= */

// ---- 1. Fill these in to go live with Supabase ----------
const SUPABASE_URL = 'YOUR_SUPABASE_URL';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

const isConfigured = SUPABASE_URL && SUPABASE_URL !== 'YOUR_SUPABASE_URL' &&
                      SUPABASE_ANON_KEY && SUPABASE_ANON_KEY !== 'YOUR_SUPABASE_ANON_KEY';

let supabase = null;
if (isConfigured) {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

const STORAGE_KEYS = {
  products: 'estore_products',
  cart: 'estore_cart',
  orders: 'estore_orders',
  theme: 'theme'
};

const DEFAULT_PRODUCTS = [
  { id: '1', title: 'Striped Shirt', description: 'Classic fit cotton shirt with stripes.', category: 'clothing', price: 120, comparePrice: 150, sku: 'SH-001', stock: 24, image: 'https://images.unsplash.com/photo-1521572163474-6864f1cfd7ab?w=400&q=80', badge: 'New' },
  { id: '2', title: 'Wireless Headphones', description: 'Active noise cancelling, 30hr playtime.', category: 'electronics', price: 250, comparePrice: 300, sku: 'EL-002', stock: 12, image: 'https://images.unsplash.com/photo-1551028719-00dcc994b437?w=400&q=80', badge: 'Sale' },
  { id: '3', title: 'Leather Sneakers', description: 'Premium leather, comfortable sole.', category: 'clothing', price: 180, comparePrice: 220, sku: 'SH-003', stock: 3, image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&q=80', badge: 'New' },
  { id: '4', title: 'Minimal Watch', description: 'Sleek analog watch with leather strap.', category: 'beauty', price: 95, comparePrice: 120, sku: 'AC-004', stock: 18, image: 'https://images.unsplash.com/photo-1524805444758-089113d48a6d?w=400&q=80', badge: 'Sale' }
];

// ---- Local-mode helpers ----------------------------------
function localGetProducts() {
  const raw = localStorage.getItem(STORAGE_KEYS.products);
  if (!raw) { localStorage.setItem(STORAGE_KEYS.products, JSON.stringify(DEFAULT_PRODUCTS)); return [...DEFAULT_PRODUCTS]; }
  try { return JSON.parse(raw); } catch { return [...DEFAULT_PRODUCTS]; }
}
function localSaveProducts(products) { localStorage.setItem(STORAGE_KEYS.products, JSON.stringify(products)); }
function localGetOrders() {
  const raw = localStorage.getItem(STORAGE_KEYS.orders);
  try { return raw ? JSON.parse(raw) : []; } catch { return []; }
}
function localSaveOrders(orders) { localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(orders)); }

export const Store = {
  isConfigured,

  // ---------- Auth ----------
  async getCurrentUser() {
    if (!supabase) return null;
    const { data } = await supabase.auth.getUser();
    return data?.user || null;
  },
  onAuthChange(callback) {
    if (!supabase) return;
    supabase.auth.onAuthStateChange((_event, session) => callback(session?.user || null));
  },
  async signUp(email, password) {
    if (!supabase) throw new Error('Accounts need Supabase configured — see README.md.');
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
  },
  async signIn(email, password) {
    if (!supabase) throw new Error('Accounts need Supabase configured — see README.md.');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  },
  async signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
  },
  async isAdmin() {
    // Local mode has no real auth system — treat the demo as admin-accessible.
    if (!supabase) return true;
    const user = await this.getCurrentUser();
    if (!user) return false;
    const { data, error } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single();
    if (error) { console.error(error); return false; }
    return !!data?.is_admin;
  },

  // ---------- Products ----------
  async getProducts() {
    if (supabase) {
      const { data, error } = await supabase.from('products').select('*').order('created_at', { ascending: false });
      if (error) { console.error(error); return []; }
      return data.map(p => ({ ...p, comparePrice: p.compare_price, image: p.image_url }));
    }
    return localGetProducts();
  },
  async addProduct(product) {
    if (supabase) {
      const { error } = await supabase.from('products').insert([{
        title: product.title, description: product.description, category: product.category,
        price: product.price, compare_price: product.comparePrice, sku: product.sku,
        stock: product.stock, image_url: product.image
      }]);
      if (error) throw error;
      return;
    }
    const products = localGetProducts();
    product.id = String(Date.now());
    products.unshift(product);
    localSaveProducts(products);
  },
  async updateProduct(id, updates) {
    if (supabase) {
      const { error } = await supabase.from('products').update({
        title: updates.title, description: updates.description, category: updates.category,
        price: updates.price, compare_price: updates.comparePrice, sku: updates.sku,
        stock: updates.stock, image_url: updates.image
      }).eq('id', id);
      if (error) throw error;
      return;
    }
    const products = localGetProducts().map(p => p.id === id ? { ...p, ...updates } : p);
    localSaveProducts(products);
  },
  async deleteProduct(id) {
    if (supabase) {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) throw error;
      return;
    }
    localSaveProducts(localGetProducts().filter(p => p.id !== id));
  },

  // ---------- Cart (always local — it's per-visitor, not shared data) ----------
  getCart() {
    const raw = localStorage.getItem(STORAGE_KEYS.cart);
    try { return raw ? JSON.parse(raw) : []; } catch { return []; }
  },
  saveCart(cart) { localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart)); },
  addToCart(id, title, price) {
    const cart = this.getCart();
    const existing = cart.find(i => i.id === id);
    if (existing) existing.qty += 1;
    else cart.push({ id, title, price: Number(price), qty: 1 });
    this.saveCart(cart);
    return cart;
  },
  updateQty(id, delta) {
    const cart = this.getCart().map(i => i.id === id ? { ...i, qty: Math.max(1, i.qty + delta) } : i);
    this.saveCart(cart);
    return cart;
  },
  removeFromCart(id) {
    const cart = this.getCart().filter(i => i.id !== id);
    this.saveCart(cart);
    return cart;
  },
  clearCart() { this.saveCart([]); },
  cartCount() { return this.getCart().reduce((sum, i) => sum + i.qty, 0); },
  cartSubtotal() { return this.getCart().reduce((sum, i) => sum + i.qty * i.price, 0); },

  // ---------- Orders ----------
  async getOrders() {
    if (supabase) {
      const { data, error } = await supabase.from('orders').select('*').order('created_at', { ascending: false });
      if (error) { console.error(error); return []; }
      return data.map(o => ({ id: o.id, items: o.items, total: Number(o.total), status: o.status, customer: o.customer, createdAt: o.created_at }));
    }
    return localGetOrders();
  },
  async saveOrder(order) {
    if (supabase) {
      const user = await this.getCurrentUser();
      const { error } = await supabase.from('orders').insert([{
        items: order.items, total: order.total, status: 'pending',
        customer: order.customer, user_id: user ? user.id : null
      }]);
      if (error) throw error;
      for (const line of order.items) {
        const { data: p } = await supabase.from('products').select('stock').eq('id', line.id).single();
        if (p) await supabase.from('products').update({ stock: Math.max(0, p.stock - line.qty) }).eq('id', line.id);
      }
      return;
    }
    order.id = '#' + Math.floor(100000 + Math.random() * 899999);
    order.createdAt = new Date().toISOString();
    order.status = 'pending';
    const orders = localGetOrders();
    orders.unshift(order);
    localSaveOrders(orders);
    const products = localGetProducts();
    order.items.forEach(line => {
      const p = products.find(pr => pr.id === line.id);
      if (p) p.stock = Math.max(0, p.stock - line.qty);
    });
    localSaveProducts(products);
  },
  async updateOrderStatus(id, status) {
    if (supabase) {
      const { error } = await supabase.from('orders').update({ status }).eq('id', id);
      if (error) throw error;
      return;
    }
    const orders = localGetOrders().map(o => o.id === id ? { ...o, status } : o);
    localSaveOrders(orders);
  },

  // ---------- Theme (always local) ----------
  applyStoredTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved ? saved === 'dark' : prefersDark;
    document.documentElement.classList.toggle('dark', isDark);
    return isDark;
  },
  toggleTheme() {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
    return isDark;
  }
};
