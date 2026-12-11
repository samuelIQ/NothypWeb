# nothyp: going live

## 1. Create the database (Cloudflare D1)
Dashboard > D1 SQL database > Create Database, name it `nothyp-db`.
Open its Console, paste all of `schema.sql` and run it once.

## 2. Connect it
Copy the Database ID and paste it into `wrangler.jsonc` in place of `PASTE_YOUR_DATABASE_ID`.

## 3. GitHub
Upload the contents of this folder (not the folder itself) to a new repository.

## 4. Cloudflare
Workers & Pages > Create > Import a repository > choose the repo.

- Worker name: `nothyp` (must match `wrangler.jsonc`)
- Build command: leave empty
- Deploy command: `npx wrangler deploy`

Every push to the main branch then redeploys. Add your domain under the Worker's Settings > Domains & Routes.

## 5. Before inviting people
- Add a rate limiting rule for `/api/login` and `/api/signup` (Security settings of your domain).
- Password hashing can exceed the Workers Free CPU limit. If signup fails with a CPU error, use Workers Paid.
- Not included yet: delete/report posts, moderation, password reset.
