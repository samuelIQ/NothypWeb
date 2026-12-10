# nothyp: going live

## 1. Database
Create a **MySQL 8** database that is reachable over the internet with TLS (a managed MySQL host).
`localhost`-only databases will not work. Run `schema.sql` on it once.

## 2. Hyperdrive (connects the Worker to MySQL)
On a computer with Node.js:

    npx wrangler login
    npx wrangler hyperdrive create nothyp-db --connection-string="mysql://USER:PASSWORD@HOST:3306/DBNAME" --caching-disabled true

Keep caching disabled, or new posts and likes will look stale.
Copy the ID it prints into `wrangler.jsonc`. Never commit your database password.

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
