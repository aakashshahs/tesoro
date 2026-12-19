# Tesoro – family expense & investment tracker (v1)

One web app. It works in any browser on a laptop or desktop, and installs on Android like a normal app (no Play Store needed).
Your data sits in your own free Supabase database. Each person's private expenses are protected by rules enforced on the database server.

## What's in v1
- Sign-in for you and your wife. One person creates the household, the other joins with an invite code.
- Add, edit and delete expenses. Each one has a category, a payment mode (Cash, Credit card, Debit card, GPay, Other UPI, Net banking, Auto-debit, EMI), an account, notes, and **Only me / Shared**.
- Your wife can edit shared expenses. Only the person who added an expense can delete it, or switch it between private and shared.
- **CSV / Excel statement import** for any bank or card. Columns are matched automatically, and you can fix the matching once per account. Duplicates are skipped, so re-uploading a statement is safe.
- Auto-categorisation using built-in Indian merchant keywords plus rules it learns when you fix a category.
- Dashboards: monthly total, change vs last month, projected month-end total, category doughnut, payment-mode split, day-by-day, a 6-month trend, top merchants, recurring payments and subscriptions, and budget alerts.
- Investments: stocks, mutual funds, FD, PPF, EPF, NPS, Sukanya Samriddhi, gold, real estate and other. Each investment has a family member and a platform. Both of you can see all investments.
- Export to CSV. Works offline once loaded (the app screens only; your data needs internet).

**Coming next:** PDF and password-protected PDF statements; Zerodha / HDFC Sec / ICICI Direct / Religare holdings import; mutual fund CAS; EPF passbook; Account Aggregator (direct bank fetch).

## Try it first (demo mode)
With `js/config.js` left empty, the app runs in **demo mode**: sample data, stored only in that browser.
Under **More → Demo tools** you can switch between "Me" and "Wife" to check what's private and what's shared.

## Go live – about 15 minutes, all free

### 1. Supabase (database + login)
1. Go to supabase.com and create a project. Pick the region closest to you.
2. Open **SQL Editor → New query**, paste the whole of `schema.sql`, and click **Run**.
   - If you already ran the *first* schema.sql I sent on 28 Nov, run `migration_v1_1.sql` instead.
3. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key.
4. Paste them into `js/config.js`:
   ```js
   export const CONFIG = {
     SUPABASE_URL: 'https://xxxx.supabase.co',
     SUPABASE_ANON_KEY: 'eyJ...',
   };
   ```
   The anon key is designed to be public. The privacy rules in the database are what protect your data.

### 2. GitHub Pages (free hosting)
1. On github.com, create a **new repository** (e.g. `tesoro`).
2. Click **Add file → Upload files**, drag in everything inside this folder (keep the `js`, `css`, `vendor` and `icons` folders), then click **Commit**.
3. Go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, select **main** and **/ (root)**, then click **Save**.
4. After a minute your app is live at `https://<your-username>.github.io/tesoro/`.
5. Back in Supabase, open **Authentication → URL Configuration** and set **Site URL** to that address. This makes the "confirm your email" link open your app.

> Note: on a free GitHub account the repository must be public for Pages to work. Only the app code is public, never your data.

### 3. Phones
- **Android:** open the link in Chrome, tap ⋮, then **Add to Home screen / Install app**.
- **Laptop:** just use the link. In Chrome or Edge you can also click the install icon in the address bar.
- **You:** tap **Create account**, confirm your email, sign in, then **Create household**.
- **Your wife:** creates her own account, then taps **Join household** and enters the invite code from **More**.

### 4. Updating later
Upload the changed files to the same GitHub repo. Phones pick up the new version the next time the app opens.

## Files
| Path | What it is |
|---|---|
| `schema.sql` | Database tables, privacy rules, default categories |
| `migration_v1_1.sql` | Upgrade for anyone who ran the 28 Nov schema |
| `js/config.js` | Your Supabase URL + key |
| `js/app.js` | Screens, dashboards, forms |
| `js/import.js` | Statement reader and column matching |
| `js/categorize.js` | Categories, keyword rules, payment-mode detection |
| `js/backend.js` | Supabase connection + demo mode |
| `vendor/` | Supabase client, Chart.js, SheetJS (bundled, so there's no CDN dependency) |
