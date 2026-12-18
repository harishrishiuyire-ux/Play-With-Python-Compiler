# Play With Python Compiler

People sign in with Google or email, write basic Python, run it, and save their programs.

| Part | Where it runs | Folder |
| --- | --- | --- |
| Website and Python editor | Vercel | `frontend/` |
| Accounts and saved programs | Render, with Postgres | `backend/` |

Python runs inside each visitor's browser (using Pyodide). Your server never runs
code written by strangers, and runs don't wait for the server.

## Put it online

1. **Render:** choose **New > Blueprint** and pick this repository. It reads `render.yaml`
   and creates the API and database. Copy the service address when it is live.
2. **GitHub:** in `vercel.json`, replace `YOUR-RENDER-SERVICE.onrender.com` with that
   address and commit. Keep the `/api/:path*` ending.
3. **Vercel:** choose **Add New > Project**, import this repository, and deploy with
   the settings as they are.
4. **Google sign-in:** create a **Web application** client at
   https://console.developers.google.com/auth/clients with this redirect URI:

   `https://YOUR-SITE.vercel.app/api/google/callback`

   Then add these in the Render service's **Environment** page:

   | Key | Value |
   | --- | --- |
   | `GOOGLE_CLIENT_ID` | from Google |
   | `GOOGLE_CLIENT_SECRET` | from Google |
   | `SITE_URL` | `https://YOUR-SITE.vercel.app` |

   The Google button appears once all three are set. Email login works without them.

Never put the client secret in this repository.

## Free plan limits

- Render's free API sleeps after 15 quiet minutes. The next login can take about a minute.
- **Render's free database expires 30 days after you create it**, and is deleted 14 days
  later unless you upgrade. To avoid this, upgrade it, or use a Postgres database from
  another provider: remove the `databases:` part of `render.yaml`, and set
  `DATABASE_URL` yourself in the Render service's Environment page.

See https://render.com/docs/free

## Run it on your computer

```
cd backend
pip install -r requirements.txt
python dev.py
```

Open http://localhost:8000. Accounts are kept in `backend/local.db`.

## Change things

- Examples: `frontend/examples.js`
- Colours: the top of `frontend/style.css`
- Name: search for `Play With Python` in `frontend/index.html`; the logo is `frontend/icon.svg`

## What it doesn't do yet

- Reset a forgotten password or verify emails. Both need an email service.
- Run packages such as numpy, or window programs such as tkinter and turtle.
  It includes Python's standard library only.
