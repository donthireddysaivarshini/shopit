# What to do when something goes wrong

All commands run on the server, in the folder with `docker-compose.prod.yml`. First tell the shell which version is in service:

```bash
export SHOPIT_TAG=$(cat .release/tag)
alias dc="docker compose -f docker-compose.prod.yml"
```

## Put a new version into service

```bash
git pull
TAG=$(git rev-parse --short HEAD)
set -a; . ./.env; set +a
docker build --build-arg NEXT_PUBLIC_ROOT_DOMAIN="$NEXT_PUBLIC_ROOT_DOMAIN" --build-arg DEPLOYMENT_VERSION=$TAG \
  --build-arg NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY" -t shopit-app:$TAG .
bash scripts/ops/release.sh $TAG
```

The new version starts beside the old one and gets visitors only when it is ready. If it does not become ready, nothing changes.
First time only: `dc build backup && dc up -d backup`, then create the admin with `npm run admin:create`.

## 1. The new version is bad

1. `bash scripts/ops/release.sh --back`. This takes about a minute. The database is not changed back; the old version works with it.
2. Check `https://<root domain>/api/health` and one shop.
3. Write down what happened and when.

## 2. The server is gone

1. Make a new server, install Docker, move the fixed IP address to it.
2. Copy the repository and `.env` (from the password manager) to it.
3. Restore the Caddy data if there is a copy. Without it, certificates are made again on the first visit of each domain.
4. Build and release as above.

## 3. The database is lost or damaged

1. `dc stop worker watch`, so that nothing is sent or booked while you work.
2. First choice: the point-in-time recovery of the database provider, into a **new** database.
3. Second choice, the nightly copy. It writes only into an empty database:
   ```bash
   dc run --rm --no-deps backup bash -c 'ls -t /backups/daily'
   dc run --rm --no-deps backup restore.sh /backups/daily/<file> "<address of the new empty database>"
   ```
4. Change `DATABASE_URL` in `.env` and release the same version again: `bash scripts/ops/release.sh $SHOPIT_TAG`.
5. Payments of the lost time: the worker asks the payment companies about open orders by itself. Compare the day with their dashboards.

## 4. The worker stopped

1. `dc logs --tail 100 worker`, then `dc up -d --no-deps --force-recreate worker`.
2. `/api/health` shows `"worker":"ok"` within a minute. Waiting emails and payment checks are done by themselves.

## 5. A shop's domain has no certificate

1. The merchant's settings page shows which DNS record is missing. Most often it is this.
2. `dc logs caddy | grep <domain>` shows the reason of the certificate company. A `CAA` record of the domain can forbid it.
3. Too many new certificates in a week for one domain name: wait, or use a wildcard certificate for the Shopit addresses.

## 6. A secret became known

1. Replace it where it was made (payment company, email service, database).
2. Change `.env` and release the same version again.
3. `NEXTAUTH_SECRET`, `SHOPPER_AUTH_SECRET` and `ADMIN_AUTH_SECRET`: everybody has to sign in again. `INTEGRATION_ENCRYPTION_KEY`: do **not** simply replace it, or the saved keys of all merchants are lost. Add the new one as `INTEGRATION_ENCRYPTION_KEY_V2`, set `INTEGRATION_ENCRYPTION_ACTIVE_VERSION="v2"`, and ask the merchants to enter their keys again.
4. Look in the activity log and at the provider for use by strangers.

## 7. One shop does harm

1. Suspend it in the admin area. It answers 404 at once and gets no new certificates.
2. Keep its data. Write to the owner.

## Every month

Restore the newest backup into an empty database, open a shop from it, and write down the date and the time it took. A backup that was never restored does not count.

## Alerts

`watch` looks at everything once a minute and writes to `ALERT_EMAIL`. It cannot tell when the whole server is down. For that, set `WATCH_PING_URL` to a service outside that alarms when the calls stop.

## Plans of merchants (Shopit's own Razorpay account)

1. In the Razorpay dashboard: Account settings, API keys. Put the key id and secret into `.env` as `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Ask Razorpay to switch on Subscriptions.
2. Webhooks, add `https://<root>/api/webhooks/razorpay/billing` with a long random secret, the same as `RAZORPAY_WEBHOOK_SECRET`. Choose all `subscription.*` events.
3. `SHOPIT_LEGAL_NAME`, `SHOPIT_ADDRESS` and `SHOPIT_GSTIN` are printed on the invoices. Without a GST number no GST is charged.
4. Release, then make one real payment and send it back in Razorpay.

A message marked "Send this payment back" on the admin page System means: a merchant paid on an old link. Refund it in Razorpay.

## Admin area

- First administrator: `dc run --rm migrate npm run admin:create -- --email you@company`. The first sign-in connects an authenticator app.
- Lost phone: use a recovery code. No codes left: another super admin chooses "Connect a new app" on the page Team.
- The demo shops: `dc run --rm migrate npm run demos:install`. Safe to run again.
