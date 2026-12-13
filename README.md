# Inventory Tracker (web app)

A free inventory app for a small business with several locations. It runs in any browser, on a phone or a laptop.
Your team shares the same live data, and each person signs in with their own login.

**What it does:** dashboard (KPIs, monthly revenue and profit, top 10 products, category view, reorder list) ·
sales, purchases, transfers, adjustments and production entries · bill of materials · stock by location ·
history with filters · import items and opening stock from CSV · export to CSV.

**What it runs on (all free):**
- **GitHub Pages** hosts the app.
- **Supabase** stores the shared database and handles team logins.

If `config.js` is left empty, the app runs in **demo mode** with sample data that is saved only in your browser.

---

## Step 1 — Put the app on GitHub (about 5 minutes)

1. Sign in at [github.com](https://github.com). Click **+** (top right), then **New repository**.
   Name it `inventory-app`, choose **Public**, and click **Create repository**.
   *(GitHub Pages is free for public repos. The code is public, but your data is not: it lives in Supabase behind logins.)*
2. On the new repo page, click **uploading an existing file**. Drag in every file from this folder
   (`index.html`, `config.js`, `manifest.json`, `icon.svg`, `supabase-setup.sql`, `README.md`), then click **Commit changes**.
3. Go to **Settings → Pages**. Under *Branch*, choose **main** and **/ (root)**, then click **Save**.
4. Wait 1–2 minutes. Your app will be live at `https://YOUR-USERNAME.github.io/inventory-app/`
   in demo mode.

## Step 2 — Create the shared database (about 10 minutes)

1. Sign up at [supabase.com](https://supabase.com), then click **New project**. Choose any name, set a strong database password, and pick the **Mumbai** region.
2. When the project is ready, open **SQL Editor → New query**. Paste the whole of `supabase-setup.sql` and click **Run**.
   You should see "Success".
3. Turn off public sign-ups so that only people you add can log in:
   **Authentication → Sign In / Providers → Email**, turn off **Allow new users to sign up**, then save.
4. Add your team: go to **Authentication → Users → Add user → Create new user**.
   Enter each person's email and a password, and tick **Auto Confirm User**.
5. Copy your project's keys from **Project Settings → API** (or **Connect**). You need the
   **Project URL** and the **anon / publishable key**. Never use the `service_role` / secret key here.

## Step 3 — Connect the app to the database

1. In GitHub, open `config.js` and click the ✏️ pencil icon to edit it.
2. Paste the URL and key between the quotes, and change the business name:
   ```js
   SUPABASE_URL: "https://abcdxyz.supabase.co",
   SUPABASE_ANON_KEY: "eyJhbGciOi...",
   BUSINESS_NAME: "Vendiman Hyderabad",
   ```
3. Click **Commit changes**. After a minute, refresh the app. It will now show a sign-in screen.

## Step 4 — Start using it

1. **Setup:** add your locations (warehouse, stores, sites) and your vendors.
2. **Items:** add items one at a time, or go to **Setup → Import items from CSV** to bring in hundreds at once.
   Click **Download template** to get the right columns. If you add an `opening_qty` column, the import also loads your current stock.
3. **+ New Entry:** log sales, purchases, transfers, adjustments and production. Stock updates as soon as you save.

**Tip:** on a phone, open the app in Chrome and choose **⋮ → Add to Home screen**. It then opens like a normal app.

---

## Good to know
- **Security:** the anon key in `config.js` can't read or change anything without a login.
  Row-level security in `supabase-setup.sql` allows only signed-in team members.
  Every entry records the email of the person who made it.
- **Deleting:** an item that has transactions can't be deleted; mark it *inactive* instead.
  Deleting a production entry also puts back the materials it used.
- **Backup:** use **Setup → Backup** to download CSVs regularly.
- **Free-plan limits:** Supabase's free plan pauses a project after about a week with no activity.
  Daily use keeps it awake, and a paused project can be resumed from the dashboard.
- **Size:** the app loads all data into the browser. It stays fast up to roughly 50,000 transactions.
  Beyond that, the app should be updated to calculate stock inside the database.
