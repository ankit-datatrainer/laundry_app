# Deploy Crisply to a VPS (web version)

This puts the **web version** of Crisply on your server, next to your other pm2 apps. It runs as one pm2 process called `crisply-web` on `127.0.0.1:3060`, and nginx serves it on your domain with HTTPS.

The **iPhone and Android apps** are not deployed to the VPS. They are built with EAS and sent to the App Store and Google Play (see the end of this file). Both the web and mobile apps talk to the same Supabase database.

---

## What you need

- A Linux VPS with **Node.js 22.13 or newer**, **pm2**, **git** and **nginx** (your server already runs pm2).
- A domain or subdomain, for example `app.yourdomain.com`, with a DNS **A record** pointing to the VPS IP.
- Your Supabase **Project URL** and **publishable key** (the same two values as in your local `.env`).

## 1. Check Node.js

```bash
node -v
```

If it prints anything lower than `v22.13`, install Node 22 LTS first (with nvm: `nvm install 22 && nvm alias default 22`, then reinstall pm2 with `npm i -g pm2`).

## 2. Check port 3060 is free

```bash
ss -ltnp | grep 3060
```

No output means it is free. If something is already using it, pick another port (for example 3070) and use `PORT=3070` in step 4 and in the nginx file.

## 3. Download the code and add the `.env` file

```bash
mkdir -p /var/www && cd /var/www
git clone https://github.com/ankit-datatrainer/laundry_app.git
cd laundry_app
nano .env
```

Paste these two lines with your own values, then save (Ctrl+O, Enter, Ctrl+X):

```
EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxxxxxxxxxx
```

> Never put the Supabase **secret** or **service_role** key here. These two values are built into the website and anyone can read them; the database security rules protect the data.

If the GitHub repository is private, `git clone` asks for a username and a password: use your GitHub username and a **personal access token** (GitHub → Settings → Developer settings → Personal access tokens), not your GitHub password.

## 4. Build and start it

```bash
bash deploy/deploy.sh
```

To use a different port: `PORT=3070 bash deploy/deploy.sh`

The script checks Node and `.env`, installs packages, builds the website into `dist/`, starts it with pm2 as `crisply-web`, saves the pm2 list and checks the app answers. It ends with `==> Crisply is running on http://127.0.0.1:3060`.

Check it:

```bash
pm2 list
curl -I http://127.0.0.1:3060
```

## 5. Put it on your domain with nginx

```bash
cp deploy/nginx-crisply.conf /etc/nginx/sites-available/crisply
nano /etc/nginx/sites-available/crisply
```

Replace `app.yourdomain.com` with your domain (and `3060` if you changed the port). Then:

```bash
ln -s /etc/nginx/sites-available/crisply /etc/nginx/sites-enabled/crisply
nginx -t
systemctl reload nginx
```

## 6. Add HTTPS

```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d app.yourdomain.com
```

Open `https://app.yourdomain.com` in a browser.

Then make browsers always use HTTPS for the site (HSTS). This edits the nginx file certbot just changed, keeps a backup in `/root`, and reloads nginx:

```bash
sudo bash deploy/enable-hsts.sh
```

## 7. Start automatically after a reboot

If you have not done this before for your other apps:

```bash
pm2 startup
pm2 save
```

Run the command that `pm2 startup` prints, then `pm2 save` again.

## Updating later

After pushing new code to GitHub:

```bash
cd /var/www/laundry_app
bash deploy/deploy.sh
```

The script pulls the latest code, rebuilds and reloads `crisply-web`. Your other pm2 apps are not touched.

If an update also changed the database or the payment function, PAYMENTS.md and the commit message say so: run the new SQL file in the Supabase SQL Editor and redeploy the function (`npx supabase@latest functions deploy stripe --no-verify-jwt --project-ref <ref>`).

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Node ... is too old` | Install Node 22 LTS (step 1). |
| `Missing or empty .env` | Create `.env` in `/var/www/laundry_app` (step 3). |
| `The app did not answer on port 3060` | Run `pm2 logs crisply-web`. If the port is taken, use another port (step 2). |
| `502 Bad Gateway` from nginx | The app is not running or nginx points to the wrong port. Check `pm2 list` and the port in `/etc/nginx/sites-available/crisply`. |
| Site shows demo accounts | `.env` was empty when you built. Fix `.env`, then run `bash deploy/deploy.sh` again. |
| Sign-up or log-in fails | Check the Supabase settings in [SUPABASE_SETUP.md](SUPABASE_SETUP.md), step 3. |
| Browser shows "Not secure" | Open the site with `https://`. If it still says Not secure, the browser remembered an old certificate warning: click "Not secure" and choose **Turn on warnings** (or restart the browser). Run `sudo bash deploy/enable-hsts.sh` so browsers always use HTTPS. |
| Old icon in the browser tab | Browsers cache icons. Reload with Ctrl+Shift+R, or open the site in a private window. |
| `$'\r': command not found` | The script got Windows line endings. Run `sed -i 's/\r$//' deploy/deploy.sh` and try again. |

Useful pm2 commands: `pm2 logs crisply-web`, `pm2 restart crisply-web`, `pm2 stop crisply-web`.

---

## iPhone and Android apps (EAS)

These are built in the cloud by Expo, not on the VPS. On your computer, in the project folder:

```bash
npx eas-cli@latest login
npx eas-cli@latest build:configure
npx eas-cli@latest build --platform android
npx eas-cli@latest build --platform ios
npx eas-cli@latest submit --platform android
npx eas-cli@latest submit --platform ios
```

Add the same two `EXPO_PUBLIC_SUPABASE_...` values, plus `EXPO_PUBLIC_SITE_URL=https://your-domain` (where Stripe sends customers back after paying), as EAS environment variables (expo.dev → your project → Environment variables) so the store builds connect to your database. You need an Apple Developer account for iOS and a Google Play Console account for Android.
