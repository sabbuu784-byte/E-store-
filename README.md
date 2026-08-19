# E‑Store — Setup Guide

## What's in this folder
- `index.html` — storefront (categories, search, product grid, AI-style recommendations, cart, checkout, login)
- `admin.html` — admin dashboard (analytics, add/edit/delete products, order status), gated behind login once Supabase is on
- `store-data.js` — the data + auth layer. Runs in **local mode** (browser `localStorage`) out of the box, and switches to **Supabase mode** automatically as soon as you fill in your credentials — no other file needs to change.

## 1. Run it right now (local mode, 2 minutes)
```bash
cd store
python3 -m http.server 8000
```
Open:
- Storefront: http://localhost:8000/index.html
- Admin: http://localhost:8000/admin.html

In local mode, data lives in your browser only. Good for demoing on one machine; not shared between real customers or devices.

## 2. Go live with real accounts + a shared database (Supabase)

**Why this combo:** email/password login, with guest checkout still allowed. Nobody should have to create an account just to buy something — but logged-in shoppers get order history, and the admin dashboard requires login.

### Step 1 — Create the project
Go to supabase.com → New project → copy your **Project URL** and **anon public key** from Settings → API.

### Step 2 — Create the tables
Paste this into Supabase's SQL Editor and run it once:

```sql
create table products (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text,
  price numeric(10,2) not null,
  compare_price numeric(10,2),
  sku text unique,
  stock integer not null default 0,
  image_url text,
  created_at timestamptz default now()
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  items jsonb not null,
  customer jsonb,
  total numeric(10,2) not null,
  status text not null default 'pending',
  created_at timestamptz default now()
);

alter table products enable row level security;
alter table orders enable row level security;

-- Catalog is public
create policy "products readable by everyone" on products for select using (true);
create policy "admins can manage products" on products for all using (true) with check (true);
-- ⚠️ demo-friendly: any logged-in user can add/edit/delete products.
-- Before going to production, replace this with a real admin-role check
-- (e.g. a `profiles` table with an `is_admin` flag, checked in the policy).

-- Anyone can place an order, including guests (user_id = null)
create policy "anyone can place an order" on orders for insert with check (true);
-- Admin dashboard needs to read every order; tighten this with a role check later
create policy "orders are readable" on orders for select using (true);
create policy "orders are updatable" on orders for update using (true);
```

### Step 3 — Enable email/password auth
In the Supabase dashboard: **Authentication → Providers → Email** → make sure it's enabled. Turn off "Confirm email" while testing if you want instant login after signup.

### Step 4 — Flip the switch
Open `store-data.js` and set:
```js
const SUPABASE_URL = 'https://xxxx.supabase.co';
const SUPABASE_ANON_KEY = 'eyJ...';
```
Reload the pages. That's it — `index.html` and `admin.html` didn't need to change; they only ever talk to `Store.*`, and `Store` now quietly does real network calls instead of `localStorage`.

### Step 5 — Try it
1. On the storefront, click **Log in → Sign up**, create an account.
2. Add items to cart, check out (works even logged out, as a guest).
3. Open `admin.html` — you'll be asked to log in (any account works in this demo setup); once in, you'll see the order and can update its status or manage products.

## 3. Deploy
Any static host works: Netlify/Vercel (drag-and-drop the `store` folder) or GitHub Pages. Supabase credentials in `store-data.js` are the public "anon" key — safe to ship in client code as long as your RLS policies are correct.

## 4. Before this is a real production store
- Replace the "any logged-in user is an admin" policy with a real role check.
- Add real payment processing (Stripe, Razorpay, etc.) — right now COD/Card/UPI is just a label stored on the order.
- Consider image uploads via Supabase Storage instead of pasting image URLs.

## 5. Admin role (do this once, after Step 2's tables exist)

Right now anyone who signs up can reach `admin.html`. To lock that down to specific accounts:

### Step A — add a `profiles` table with an admin flag
Run this in Supabase's SQL Editor:

```sql
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  is_admin boolean not null default false,
  created_at timestamptz default now()
);

alter table profiles enable row level security;
create policy "users can view own profile" on profiles for select using (auth.uid() = id);

-- Auto-create a profile row whenever someone signs up
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
```

### Step B — tighten products/orders policies to require admin
This replaces the "any logged-in user can manage products" policy from Step 2 with a real check:

```sql
create or replace function public.is_admin()
returns boolean as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$ language sql security definer stable;

drop policy if exists "admins can manage products" on products;
create policy "admins can insert products" on products for insert with check (public.is_admin());
create policy "admins can update products" on products for update using (public.is_admin());
create policy "admins can delete products" on products for delete using (public.is_admin());

drop policy if exists "orders are readable" on orders;
create policy "admins can read all orders" on orders for select using (public.is_admin() or auth.uid() = user_id);

drop policy if exists "orders are updatable" on orders;
create policy "admins can update orders" on orders for update using (public.is_admin());
```

### Step C — make yourself an admin
1. Sign up normally from the storefront's Log in → Sign up form with the email you want as admin.
2. In Supabase SQL Editor, run:
```sql
update profiles set is_admin = true where email = 'your-email@example.com';
```
3. Reload `admin.html` and log in — you're in. Any other account will see a clear "Not authorized" screen instead of the dashboard.

To promote someone else later, just run the same `update profiles set is_admin = true where email = '...'` with their email.
