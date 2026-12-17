# Running the store on Windows

This guide covers setting up the project on a Windows PC, and fixing the
**"Error evaluating Node.js code / require() of ES Module ... not supported"**
build error. Everything here uses **PowerShell** (the default terminal in
Windows Terminal and VS Code).

> **Short version:** install the current Node.js LTS (26), close and reopen
> the terminal and VS Code, run `npm ci`, then `npm run dev`.

---

## 1. If you saw the "require() of ES Module" error

You opened <http://localhost:3000> and got this instead of the store:

```text
Build Error
Error evaluating Node.js code
./src/app/(frontend)/styles.css
Error: require() of ES Module C:\...\node_modules\@tailwindcss\node\node_modules\magic-string\dist\index.mjs not supported.
Instead change the require of ... to a dynamic import() ...
    [at TracingChannel.traceSync (node:diagnostics_channel:315:14)]
```

**Cause:** the installed Node.js is too old (most likely **22.11** or another
22.x below 22.12). See [section 5](#5-why-this-happens-the-technical-detail)
for the details. **Fix:**

1. Check what you have:

   ```powershell
   node -v            # anything below v22.23.5 is too old for this project
   where.exe node     # more than one line = more than one Node install (see Troubleshooting)
   ```

2. Install Node.js 26 LTS using **one** of the options in
   [section 2](#2-install-nodejs). The simplest is the installer from
   <https://nodejs.org>.
3. **Close every terminal and VS Code completely**, then reopen them. Windows
   only gives new windows the updated `PATH`, so an old terminal keeps
   running the old Node.
4. In the project folder:

   ```powershell
   node -v            # should now print v26.x (v24.22.3+ or v22.23.5+ also work)
   git pull           # get the latest code, including this fix
   npm ci             # clean reinstall of node_modules from package-lock.json
   npm run dev
   ```

`npm run dev` notices that Node.js changed and deletes the `.next` cache
folder once, printing a `[check-node] Cleared the Next.js cache` line. This
step matters: **Turbopack saves the failed build in `.next`**, so without it
the same error can keep showing even on the new Node. (We confirmed this while
reproducing the bug.) If you ever need to do it by hand: `npm run devsafe`.

---

## 2. Install Node.js

Supported versions (from `"engines"` in `package.json`, which is the range
Payload CMS 3 supports):

| Node.js line         | Minimum version | Status (Dec 2026)                         |
| -------------------- | --------------- | ----------------------------------------- |
| **26 "Lithium" LTS** | 26.13.1         | **Recommended.** Active LTS. In `.nvmrc`. |
| 24 "Krypton" LTS     | 24.22.3         | Maintenance LTS, also works               |
| 22 "Jod" LTS         | 22.23.5         | Maintenance LTS until April 2027          |
| 23, 25 (odd numbers) | not supported   | never LTS, out of support                 |

The test suite and dev server were checked on 26.15.0, 24.24.0 and 22.23.5.

Pick **one** of these. Don't mix them: two installs fight over `PATH`.

### Option A: the official installer (simplest)

1. Go to <https://nodejs.org> and download the **LTS** Windows Installer (`.msi`).
2. Run it and accept the defaults. If an older Node.js was installed the same
   way, the installer **replaces** it.
3. Leave "Automatically install the necessary tools" **unchecked**: this
   project only uses prebuilt native packages, so it doesn't need the C++
   build tools.

### Option B: winget (same thing, from the terminal)

```powershell
winget install OpenJS.NodeJS.LTS
# or, if Node was installed through winget before:
winget upgrade OpenJS.NodeJS.LTS
```

### Option C: a version manager (if you work on several Node projects)

A version manager keeps several Node versions side by side and switches
between them per project. This repo has a `.nvmrc` file (`26`) for them.

**fnm** (recommended: fast, and reads `.nvmrc` automatically):

```powershell
winget install Schniz.fnm
# One-time shell setup: open your PowerShell profile...
if (!(Test-Path $PROFILE)) { New-Item -ItemType File -Path $PROFILE -Force }
notepad $PROFILE
# ...add this line, save, and open a new terminal:
#   fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression

# Then, in the project folder:
fnm install        # installs the version from .nvmrc
fnm use            # with --use-on-cd this happens automatically on `cd`
```

**nvm-windows** (if you already use it; uninstall any other Node.js first):

```powershell
nvm install 26
nvm use 26
```

nvm-windows does not read `.nvmrc` by itself, so pass the version explicitly.

---

## 3. First-time project setup (Windows)

The [README](../README.md#quick-start-windows-macos-or-linux) has the full
quick start. In PowerShell it is:

```powershell
git clone https://github.com/MaanasKollegal/Online-Store.git
cd Online-Store
git switch feature/nextjs-payload   # until it is merged into main

node -v                             # v26.x (see section 2)
npm ci                              # installs exactly what package-lock.json lists

Copy-Item .env.example .env
# then edit .env and set PAYLOAD_SECRET to the output of:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npm run seed                        # optional sample products
npm run dev                         # http://localhost:3000 and /admin
```

`npm ci` vs `npm install`: `npm ci` deletes `node_modules` and installs exactly
the versions in `package-lock.json`. Use it after pulling changes or switching
Node versions. Use `npm install <package>` only to add or upgrade a dependency.

---

## 4. How the project now protects against a wrong Node.js

Before this fix, `package.json` already listed the supported versions in
`"engines"`, but npm treats that field as advice for the project itself:
`npm install` on Node 22.11 succeeded without even a warning, and the error
only appeared later, in the browser. Now there are four layers:

| Where                            | What it does                                                                                                                                                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.npmrc` → `engine-strict=true`  | `npm install` / `npm ci` **refuse to run** on a Node outside `engines`, with `npm error code EBADENGINE`, showing the required and actual versions.                                                               |
| `scripts/check-node-version.cjs` | Runs before `npm run dev`, `devsafe`, `build` and `start` (the `pre…` scripts in `package.json`). On an unsupported Node it prints what's wrong, why, and the Windows fix steps, and stops before Next.js starts. |
| the same script with `--dev`     | Before `dev`/`devsafe`: if the Node version changed since the last run, deletes `.next` so Turbopack can't replay an error cached by the old version.                                                             |
| `.nvmrc`                         | Tells fnm, nvm and GitHub Actions (`node-version-file: .nvmrc`) which Node to use.                                                                                                                                |

Run the check on its own with `npm run check:node` (prints nothing and exits
0 when all is well).

The supported range lives in **one place**, `package.json` → `engines.node`;
the script reads it from there. If Payload raises its minimum in a future
upgrade, update `engines.node` (and `.nvmrc` if the recommended line changes).

To bypass the script (for example to try a brand-new Node release), set
`SKIP_NODE_VERSION_CHECK=1` for that command:

```powershell
$env:SKIP_NODE_VERSION_CHECK = "1"; npm run dev; Remove-Item Env:SKIP_NODE_VERSION_CHECK
```

(`engine-strict` can be bypassed for one install with
`npm ci --engine-strict=false`.) Neither is recommended: the version limits
exist because older Node versions really do break the app.

---

## 5. Why this happens (the technical detail)

1. Turbopack compiles `src/app/(frontend)/styles.css` through PostCSS, using
   `postcss.config.mjs` → `@tailwindcss/postcss`. It runs that plugin in a
   Node.js worker, which is why the message says "Error evaluating Node.js
   code".
2. `@tailwindcss/postcss` loads `@tailwindcss/node`, whose CommonJS build
   (`dist/index.js`) calls `require("magic-string")`.
3. `@tailwindcss/node@4.3.5` depends on `magic-string@^1.1.0`. npm installed
   **magic-string 1.5.0** in `node_modules/@tailwindcss/node/node_modules/`
   (nested, because other packages use magic-string 0.30). magic-string 1.x is
   published as an **ES module only** (`"type": "module"`, exports only
   `dist/index.mjs`), and declares no `engines`, so npm can't warn about it.
4. `require()` of an ES module ("require(esm)") is only enabled by default in
   **Node.js 22.12+** (backported to 20.19), and in 23+. On older versions,
   Node throws `ERR_REQUIRE_ESM`, the exact text in the error. You can check a
   given Node with `node -p "process.features.require_module"`: `false` (or
   `undefined` on very old versions) means it can't.

**Pinning down the version from the stack trace.** The frame
`TracingChannel.traceSync (node:diagnostics_channel:315:14)` only appears on
Node versions where CommonJS `require()` goes through a tracing channel
(22.4.0 and later) and line 315 of `diagnostics_channel.js` is that call
(22.4.0 to 22.11.x; 23.x has it too but supports require(esm)). Combined with
`ERR_REQUIRE_ESM`, that means the PC was on **Node 22.4 to 22.11**. Node
22.11.0 was the 22 LTS release from late 2024, so an install from that time
fits.

**Reproduced** in a Linux container with the official Node 22.11.0 binary:
`next dev` served the same 500 error with the same stack frames
(`diagnostics_channel:315:14`, `@tailwindcss/node/dist/index.js:15:232`). On
Node 22.23.5, 24.24.0 and 26.15.0 the page renders and all integration tests
pass, **but only after deleting `.next`**: with the cache from the failed run
still there, Node 22.23.5 showed the old error too. That is why `npm run dev`
now clears `.next` when the Node version changes.

Why not just pin `magic-string` back to 0.30 with an npm `overrides` entry?
It would hide this one symptom, but Payload 3.96 itself declares
`^22.23.5 || ^24.22.3 || >=26.13.1`, as do jsdom, vite and others in the
dependency tree. An old Node would just fail somewhere else later. Fixing the
Node version is the real fix.

---

## 6. Other Windows troubleshooting

- **`npm error code EBADENGINE` ... `Not compatible with your version of
node/npm: online-store`**: working as intended. Your Node is outside the
  supported range; follow [section 2](#2-install-nodejs).
- **`node -v` still shows the old version after installing**: close **all**
  terminals and VS Code (including VS Code's integrated terminals) and reopen
  them. Then run `where.exe node`. If it lists several paths, the first one
  wins: uninstall the extra Node.js from _Settings → Apps → Installed apps_ (or
  `nvm`/`fnm` uninstall), or remove its folder from `PATH`.
- **`'node' is not recognized as an internal or external command`**: Node isn't
  on `PATH`. Reinstall with Option A (it adds itself to `PATH`), then reopen the
  terminal.
- **`npm.ps1 cannot be loaded because running scripts is disabled on this
system`**: PowerShell's execution policy blocks npm's PowerShell wrapper.
  Either use `npm.cmd` instead of `npm` in that window, or allow locally
  created scripts for your user only:
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (this changes a
  Windows security setting, so only do it if you're comfortable with that).
- **`EPERM` / `EBUSY` when deleting `.next` or `node_modules`**: another
  process still has files open. Stop every `npm run dev` (Ctrl+C in each
  terminal), close VS Code if needed, then retry `npm run devsafe` or `npm ci`.
- **The admin looks unstyled, or the dev server acts strangely after pulling**:
  `npm ci`, then `npm run devsafe`.
