# VM cheat sheet

How the pieces fit: Netlify serves the website and forwards `/api/*` to the API on the Oracle VM
(`http://129.153.38.196:5000`). The API calls the Azure AI Foundry agent using the VM's Azure login.

- Project folder on the VM: `/home/ubuntu/Cross-Walking-Tool`
- Branch to run: `main`
- API port: `5000`

---

## 1. Deploy an update (do this every time you push new code)

On your laptop, push first:
```bash
git push
```

On the VM:
```bash
cd /home/ubuntu/Cross-Walking-Tool
git stash                  # the VM has a local edit to server/index.js (port 5000 + CORS for Netlify)
git pull
git stash pop              # puts the VM edit back
grep -n "<<<<<<<\|>>>>>>>" server/index.js || echo "no conflict markers"
git log --oneline -1       # confirm it is the commit you just pushed
npm install                # only needed if package.json changed, but safe to run
```
Then **restart the API** (section 2). A pull alone does nothing: the running process keeps the old code.

---

## 2. Restart the API

Find out how it is running:
```bash
pm2 list                         # if it lists an app, you use pm2
ps -o pid,lstart,cmd -C node     # any plain node processes and when they started
```

- **pm2:** `pm2 restart all --update-env`   (logs: `pm2 logs`)
- **Plain node:** stop it with `kill <pid>`, then start it so it survives logging out:
  ```bash
  cd /home/ubuntu/Cross-Walking-Tool
  nohup npm run api:prod > api.log 2>&1 &
  ```
  Logs: `tail -50 api.log`

The API must run as the **same Linux user** that ran `az login` (section 3).

---

## 3. Azure sign-in (when the page says "The server isn't signed in to Azure")

The VM signs in to Azure with your account. That login expires. To refresh it, as the user that runs the API:
```bash
az login --use-device-code       # then open https://microsoft.com/devicelogin on your laptop and enter the code
az account show                  # confirm it worked
```
No restart is needed afterwards.

First-time install of the Azure CLI on this Ubuntu VM:
```bash
curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash
```

---

## 4. Settings the VM needs in its `.env`

```
DATABASE_URL=...                      (already set)
PORT=5000
FOUNDRY_PROJECT_ENDPOINT=...          (same value as on your laptop)
FOUNDRY_AGENT_NAME=...                (same value as on your laptop)
```
After editing `.env`, restart the API (section 2).

---

## 5. Quick tests

Is the new route live? (`400` = yes, `404` = the running API is old code, restart it)
```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "Content-Type: application/json" -d '{}' http://localhost:5000/api/syllabus/parse
```
Which routes does the running API have? (a route you just pushed is missing = the API is running old code, restart it)
```bash
curl -s http://localhost:5000/api/_routes
```
This only works on the VM itself (it uses `localhost`). Through Netlify, or from any other machine, it returns `404` on purpose.

Is the API healthy and talking to the database?
```bash
curl -s http://localhost:5000/api/health
```
Does the Netlify proxy reach it?
```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "Content-Type: application/json" -d '{}' https://cplcrosswalking.netlify.app/api/syllabus/parse
```

---

## 6. Database change (one time, on the VM's database)

Needed so large syllabus PDFs can be saved. From the project folder on the VM:
```bash
node -e '
require("dotenv").config();
const mysql = require("mysql2/promise");
(async () => {
  const c = await mysql.createConnection(process.env.DATABASE_URL);
  const typeOf = async () => (await c.query("SHOW COLUMNS FROM CUNY_Course"))[0].find((x) => x.Field === "syllabus_file_url").Type;
  console.log("before:", await typeOf());
  await c.query("ALTER TABLE CUNY_Course MODIFY syllabus_file_url MEDIUMTEXT");
  console.log("after: ", await typeOf());
  await c.end();
})().catch((e) => console.log("error:", e.message));'
```

Needed for outcome importance weights (the + and - buttons and the weighted match bar). Do this **before** restarting
the API on code that saves weights. It is safe to run twice, and it is instant (no table rebuild):
```bash
node -e '
require("dotenv").config();
const mysql = require("mysql2/promise");
(async () => {
  const c = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    const has = (await c.query("SHOW COLUMNS FROM Outcome LIKE \"weight\""))[0].length > 0;
    if (!has) await c.query("ALTER TABLE Outcome ADD COLUMN weight TINYINT NOT NULL DEFAULT 0 AFTER category, ALGORITHM=INSTANT");
    console.log("weight column:", has ? "already there" : "added");
  } finally { await c.end(); }
})().catch((e) => console.log("error:", e.message));'
```

---

## 7. If something breaks

| What you see | Likely cause | Fix |
|---|---|---|
| `404` on `/api/syllabus/parse` | VM runs old code | pull + **restart** the API (sections 1 and 2) |
| "The server isn't signed in to Azure" | Azure login expired, or the API runs as a different user | section 3, as the API's user |
| "the syllabus agent isn't configured" (503) | `FOUNDRY_*` missing from the VM `.env` | section 4, then restart |
| `git pull` says local changes would be overwritten | the VM has local edits | `git stash`, `git pull`, `git stash pop`. For `package-lock.json` only: `git checkout -- package-lock.json` |
| Terminal stuck on `(END)` | git pager | press `q` (or use `git --no-pager ...`) |
| "Data too long" saving a course | column still `TEXT` | section 6 |
| "Failed to save outcomes" / "Unknown column 'weight'" in the log | `Outcome.weight` column missing | section 6 (weights) |
| API won't start after a pull | missing package or a syntax error | `npm install`, then read `api.log` or `pm2 logs` |

Useful checks:
```bash
git log --oneline -3                       # what code is on disk
ss -ltnp | grep 5000                       # what is listening on port 5000
ls -l /proc/$(ss -ltnp | grep ':5000' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)/cwd   # folder the running API started from
```
