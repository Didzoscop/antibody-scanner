# Opening an AbScanner panel in Cytomix automatically

**For:** the Atlascope / Cytomix team
**From:** AbScanner (antibody inventory app, https://didzoscop.github.io/antibody-scanner/)
**Status:** AbScanner already sends the panel (since v1.65). Cytomix needs a short change to read it.

## What the user sees today

In AbScanner, a *panel* is a list of antibodies chosen from the lab inventory. The panel page has a
**Check spectrum (Cytomix)** button. It:

1. downloads the panel as a `.cytomix` save file (same format as Cytomix's own save files), and
2. opens `https://app.getatlascope.com/cytomix/` in a new tab, with the panel in the address:

```
https://app.getatlascope.com/cytomix/#cmx=<panel>
```

Today, the user still has to open the downloaded file by hand in Cytomix. The goal is that Cytomix opens
the panel by itself when it sees `#cmx=` in the address.

## What `#cmx=` contains

`<panel>` is **base64url** (no padding) of the **UTF-8** JSON below. It is a reduced `.cytomix` save
file: same keys, without the `mix`, `titration`, `gating` and `report` sections.

```json
{
  "cmx_version": 2,
  "save_name": "Lung ILC2 panel",
  "instrument": "aurora_5l",
  "rows": [
    { "marker": "CD3",  "fluoro": "BV421" },
    { "marker": "CD2",  "fluoro": "AF647" },
    { "marker": "CD19", "fluoro": "PE-Cy7" }
  ]
}
```

- `instrument` is the cytometer chosen in AbScanner's settings. AbScanner uses these keys:
  `aurora_5l`, `aurora_4l_uv`, `aurora_4l_yg`, `aurora_3l`, `nl_3l`, `nl_2l_vb`, `nl_2l_br`, `nl_1l`.
  Please tell us if Cytomix's keys differ.
- `fluoro` uses Cytomix's names: AbScanner's fluorochrome table comes from a Cytomix export ("peaks per
  config", 464 fluorochromes). For example, `Alexa Fluor 647` becomes `AF647` and `PE/Cyanine7`
  becomes `PE-Cy7`. If a name is not in the table, it is sent as read on the vial label.
- `marker` is free text from the label or the inventory (for example `CD45.1` or `FcεRIα`). It can contain
  non-ASCII characters, so decode it as UTF-8.
- Anything after `#` is never sent to a server, and a 40-antibody panel is under 2 KB.

**Test link** (CD3 BV421, CD2 AF647, CD19 PE-Cy7, Aurora 5L):

```
https://app.getatlascope.com/cytomix/#cmx=eyJjbXhfdmVyc2lvbiI6Miwic2F2ZV9uYW1lIjoiVGVzdCBwYW5lbCIsImluc3RydW1lbnQiOiJhdXJvcmFfNWwiLCJyb3dzIjpbeyJtYXJrZXIiOiJDRDMiLCJmbHVvcm8iOiJCVjQyMSJ9LHsibWFya2VyIjoiQ0QyIiwiZmx1b3JvIjoiQUY2NDcifSx7Im1hcmtlciI6IkNEMTkiLCJmbHVvcm8iOiJQRS1DeTcifV19
```

## What Cytomix needs to do

1. **On page load**, look for `#cmx=` in the address.
2. **Survive sign-in.** Without a session, Cytomix redirects to `auth.getatlascope.com`; the `#cmx=` part
   reaches that page. Before redirecting, save the code with
   `sessionStorage.setItem('cmxPending', code)`, then read it back once the user is signed in.
3. **Remove `#cmx=` from the address right away** with `history.replaceState`. A reload then does not import
   twice, and the panel does not end up in analytics that log the full URL.
4. **Decode and validate**, keeping only the expected fields (see the security rules below).
5. **Ask the user**: "Open the panel “X” (n antibodies) sent from AbScanner?"
6. **Open it with the existing `.cytomix` loader** as a new, unsaved panel, filling the missing sections
   with the usual defaults.

```js
const MAX_ROWS = 60, MAX_LEN = 80;
const INSTRUMENTS = ['aurora_5l', 'aurora_4l_uv', 'aurora_4l_yg', 'aurora_3l', 'nl_3l', 'nl_2l_vb', 'nl_2l_br', 'nl_1l'];
const clean = s => typeof s === 'string' ? s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_LEN) : '';

// Call before redirecting to sign-in:
function keepPanelForAfterSignIn() {
  const code = (location.hash.match(/[#&]cmx=([A-Za-z0-9_-]{1,8000})/) || [])[1];
  if (code) sessionStorage.setItem('cmxPending', code);
}

// Call once the user is signed in and Cytomix is ready:
function readPanelFromUrl() {
  const code = (location.hash.match(/[#&]cmx=([A-Za-z0-9_-]{1,8000})/) || [])[1] || sessionStorage.getItem('cmxPending');
  sessionStorage.removeItem('cmxPending');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (!code) return;

  let raw;
  try {
    const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch { return; }                       // broken or forged link: ignore it
  if (!raw || raw.cmx_version !== 2 || !Array.isArray(raw.rows)) return;

  // Copy ONLY these fields, checked; never use or merge the received object as is.
  const panel = {
    save_name: clean(raw.save_name) || 'Panel from AbScanner',
    instrument: INSTRUMENTS.includes(raw.instrument) ? raw.instrument : 'aurora_5l',
    rows: raw.rows.slice(0, MAX_ROWS)
      .map(r => ({ marker: clean(r && r.marker), fluoro: clean(r && r.fluoro) }))
      .filter(r => r.marker || r.fluoro),
  };
  if (!panel.rows.length) return;

  if (!confirm(`Open the panel “${panel.save_name}” (${panel.rows.length} antibodies) sent from AbScanner?`)) return;
  openCytomixSave(panel);                   // <- replace with Cytomix's existing .cytomix loader
}
```

`openCytomixSave` is a placeholder: use the function that already opens `.cytomix` files.

## Security rules

Anyone can craft a `#cmx=` link and send it by email, so treat its content as untrusted.

- **Display names as text only** (`textContent`, or normal React/Vue rendering), never through `innerHTML`.
  A marker such as `<img src=x onerror=…>` must show as plain text. The same applies to `.cytomix` files
  opened by hand.
- **Whitelist the fields**: copy `save_name`, `instrument` and `rows[].marker` / `rows[].fluoro` after type and
  length checks. Never deep-merge the received object into the app state, because of keys like `__proto__`.
- **Cap the size**: at most 60 rows and 80 characters per field.
- **Never act on the user's behalf**: always ask before opening. The link must not save, overwrite,
  share or delete anything on its own.
- **Drop the hash at once**, before any analytics script reads the URL.

With these rules, a forged link can at worst propose a fake panel, which the user declines.

## How to check

1. Open the test link while signed out: after sign-in, Cytomix should ask to open “Test panel” with 3
   antibodies on Aurora 5L.
2. Open it while signed in: same question, and the address shows no `#cmx=` afterwards.
3. Reload the page: nothing is imported again.
4. Use a link whose marker is `<b>x</b>`: it shows the characters `<b>x</b>` (or `bx`, once stripped), never
   bold text.
5. Use a broken link (`#cmx=abc`): nothing happens and nothing breaks.

## Nothing to change in AbScanner

AbScanner already sends this format. As soon as Cytomix reads `#cmx=`, the **Check spectrum (Cytomix)**
button opens the panel directly. Please tell us if you prefer another parameter name, other instrument
keys or more fields per row (clone, supplier, catalogue number, channel): AbScanner has them.
