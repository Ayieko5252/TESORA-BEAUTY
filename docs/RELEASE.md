# Releasing Tessora Beauty safely

A plain-English guide to "staging" (where you try changes) and "production"
(the real shop) for this app.

## What production is today

- **Host:** Netlify. The shop, the admin panel and the API all run there
  (`netlify.toml`, `netlify/functions/api.mjs`, `netlify/functions/pages.mjs`).
- **Address:** https://tessorabeauty.co.ke (the old `tessora-beauty.netlify.app`
  address redirects to it).
- **Data:** Netlify Blobs on the same site. Store `tessora-shop`, key `db`, holds the
  whole shop (products, orders, customers, settings). Store `tessora-media` holds
  product photos. There is no separate database server.
- **Deploys today:** by hand with `netlify deploy --prod` (see `NETLIFY-DEPLOY.md`).
- **Branch:** `main` is production.

## What staging will be

- A `develop` branch on GitHub, deployed by Netlify as a **branch deploy** at
  `https://develop--tessora-beauty.netlify.app` (Netlify names it
  `<branch>--<site name>`; check the exact name in Netlify).
- **Important:** today every deploy of this site, including branch deploys and
  deploy previews, reads and writes the *same* `tessora-shop` store as the live
  shop. Do **not** turn on branch deploys until the "separate staging data" change
  below is merged, or tests on staging will change real orders and stock.

## One-time setup (owner, in dashboards)

1. **GitHub:** create the `develop` branch from `main`
   (repo → branch list → New branch → name `develop`, source `main`).
   Dependabot opens its update PRs against `develop`, so it must exist.
2. **GitHub → Settings → Branches → Add rule** for `main`: require a pull request
   and require the `checks` status to pass. Optional: the same for `develop`.
3. **Netlify → Site configuration → Build & deploy → Continuous deployment:**
   link the GitHub repo if it is not linked yet. Production branch: `main`.
   Branch deploys: "Let me add individual branches" → `develop`.
   Check your plan's build credits first (deploys were once blocked by credits).
4. **Netlify → Site configuration → Environment variables:** for each variable,
   use "Different value for each deploy context":
   - `ADMIN_PASSWORD` — production: your real admin password (needed by the change
     in this branch, see below). Branch deploys: a different password.
   - `TOKEN_SECRET` — a long random value; a different one for branch deploys.
   - `MPESA_ENV` — branch deploys only: `sandbox`, plus sandbox
     `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`,
     `MPESA_PASSKEY` (environment values override the admin settings). Leave
     production as it is; it keeps using Admin → Settings → M-Pesa.
   - `SITE_URL` — `https://tessorabeauty.co.ke` for production, the staging
     address for branch deploys.
   - `EMAIL_API_KEY` — do not set it for branch deploys. (An empty value falls back
     to the key saved in the shop's settings, so staging only stops emailing real
     customers once its data is separate — see below.)
5. **Admin → Settings → M-Pesa (on the live shop):** type the callback URL
   `https://tessorabeauty.co.ke/api/mpesa/callback` explicitly. If it is blank, the
   first payment prompt saves whatever address it was sent from, and a staging
   payment could point real callbacks at staging.

## Before merging this branch (`claude/staging-and-safety`)

The shop no longer has a built-in admin password. Make sure **one** of these is true,
or admin sign-in will answer "Admin sign-in is not set up yet":
- you already changed the admin password in the panel (a saved hash keeps working), or
- `ADMIN_PASSWORD` is set in Netlify for production.

## Separate staging data (code change still to do)

Not done in this branch, because the code in this repo does not show how Netlify
passes the deploy context to this function. Check Netlify's Functions docs for
`context.deploy.context`, then change `api.mjs` and `pages.mjs` along these lines:

```js
// netlify/functions/api.mjs (and the same idea in pages.mjs)
export default async function handler(req, context) {
  const live = (context?.deploy?.context ?? 'production') === 'production';
  // pass `live` down, then:
  // getStore({ name: live ? 'tessora-shop' : 'tessora-shop-staging', consistency: 'strong' })
  // getStore(live ? 'tessora-media' : 'tessora-media-staging')
}
```
The sister project twins-locs-arena does this in `netlify/lib/store.mjs`.

## Everyday flow

1. Make a branch from `develop` (e.g. `feature/new-checkout`).
2. Open a pull request into `develop`. The `checks` workflow runs.
3. Merge; Netlify deploys `develop` to the staging address. Try it there:
   browse, add to cart, sandbox M-Pesa, admin sign-in.
4. When happy, open a pull request from `develop` into `main`. Back up first
   (next section), then merge. Netlify deploys production.
5. After the deploy, run `node scripts/audit-live.mjs` (read-only sweep of the live shop).

## Backups

- Before every release: `node scripts/backup.mjs` on your computer (needs the
  Netlify CLI login or `NETLIFY_AUTH_TOKEN`). Files go to `backups/`, never to Git.
- `node scripts/backup.mjs --list` shows saved backups; `--verify <file>` checks one.
- Admin → export backup downloads a copy without secrets.

## Rolling back

- **Code:** Netlify → Deploys → pick the last good deploy → "Publish deploy".
  Takes seconds, no Git needed. Then fix forward on `develop`.
- **Data:** `node scripts/backup.mjs --restore <file>` (it saves the current shop
  first and keeps your passwords and payment keys).
- **Locked out of admin:** `node scripts/reset-admin-password.mjs "new password"`.

## Optional `netlify.toml` addition (non-secret values only)

Add once staging data is separated; secrets stay in the dashboard:

```toml
[context.branch-deploy.environment]
  MPESA_ENV = "sandbox"

[context.deploy-preview.environment]
  MPESA_ENV = "sandbox"
```
