"""Builds index.html, the No Breakers Free Card Scanner, from the phone scanner (addAI.html).

addAI.html lives in the cardinventory repo (same GitHub account as this one). This script
downloads it, takes out everything personal (sheet link, shop, game, cart), adds the
free scanner's own parts (welcome and setup steps, Reset, desktop/mobile views, AI and
eBay switches) and writes index.html in this repo.

    python3 tools/build_app.py --dev                 # TEST COPY: dev/index.html + dev/help.html (scanner.no-breakers.com/dev/)
    python3 tools/build_app.py                       # PROMOTE: the live index.html + help.html
    add --addai ../cardinventory/addAI.html to use a copy on your computer instead of downloading it

The help page and the sheet script live in src/ (src/help.html, src/scanner-script.gs): edit them there,
and the build writes them out to dev/ (test copy) or to the top folder (live).
The dev copy is hidden from Google, has a DEV ribbon, and never installs or caches (no service worker).
sw.js, the manifest and icons are edited directly. For a new version: change VERSION
below and the cache name in sw.js.
"""
import shutil, re, os, sys, json, argparse, subprocess, urllib.request, urllib.error

VERSION = "1.5"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
ap = argparse.ArgumentParser(description="Build the free scanner (index.html) from the phone scanner, addAI.html.")
ap.add_argument('--addai', help='use this addAI.html instead of downloading it')
ap.add_argument('--ref', default='main', help='branch of cardinventory to download from (default: main)')
ap.add_argument('--dev', action='store_true', help='build the test copy in dev/ instead of the live pages')
args = ap.parse_args()

def gh(url, raw=False):
    h = {'User-Agent': 'nb-free-scanner-build', 'Accept': 'application/vnd.github.raw+json' if raw else 'application/vnd.github+json'}
    if os.environ.get('GITHUB_TOKEN'): h['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=30) as r: return r.read()
    except urllib.error.HTTPError as e: sys.exit(f"GitHub said {e.code} for {url}. Or pass --addai with a local copy.")
    except urllib.error.URLError as e: sys.exit(f"Couldn't reach GitHub ({e.reason}). Check your internet, or pass --addai with a local copy.")

def addai():
    if args.addai:
        if not os.path.isfile(args.addai): sys.exit(f"Can't find {args.addai}.")
        return open(args.addai, encoding='utf-8').read(), 'addAI.html (local copy)'
    # cardinventory sits under the same GitHub account as this repo
    try: remote = subprocess.run(['git', '-C', ROOT, 'config', '--get', 'remote.origin.url'], capture_output=True, text=True).stdout
    except OSError: remote = ''
    m = re.search(r'github\.com[:/]([^/]+)/', remote)
    if not m: sys.exit("Couldn't tell which GitHub account this repo is under. Pass --addai with a local copy of addAI.html.")
    repo = m.group(1) + '/cardinventory'
    last = json.loads(gh(f'https://api.github.com/repos/{repo}/commits?path=addAI.html&sha={args.ref}&per_page=1'))
    if not last: sys.exit(f"addAI.html wasn't found in {repo}.")
    sha = last[0]['sha']
    return gh(f'https://api.github.com/repos/{repo}/contents/addAI.html?ref={sha}', raw=True).decode('utf-8'), f'cardinventory/addAI.html@{sha[:7]}'

s, FROM = addai()
# the shop's own sheet link and site address are blanked whatever they are
s = re.sub(r'const SHEET_CSV_URL = "[^"]*";', 'const SHEET_CSV_URL = "SHEET";', s, count=1)
s = re.sub(r'const SITE_URL = "[^"]*";', 'const SITE_URL = "SITE";', s, count=1)
s = re.sub(r'<!-- Card Bin Inventory v[^>]*-->', '<!-- Card Bin Inventory -->', s, count=1)
def sub(a,b,cnt=1):
    global s
    assert s.count(a)==cnt,(s.count(a),a[:90]); s=s.replace(a,b)
TEMPLATE_URL=""   # set to the shared template sheet's link once it exists
# ---- head
sub('<!-- Card Bin Inventory -->','<!-- No Breakers Free Card Scanner v'+VERSION+' (December 2026; built from '+FROM+' by tools/build_app.py). © 2026 No Breakers (no-breakers.com). Free to use; please don\'t resell or rebrand it. -->')
sub('<title>Card Scanner AI</title>','<title>No Breakers Free Card Scanner</title>\n<meta name="description" content="A free card scanning app from No Breakers: snap a card and the AI adds it to your own Google Sheet.">')
sub('<meta name="theme-color" content="#1f43c9">','<meta name="theme-color" content="#0e1530">')
sub('<meta name="apple-mobile-web-app-title" content="Scanner AI">','<meta name="apple-mobile-web-app-title" content="NB Scanner">')
sub('<link rel="manifest" href="manifest-ai.webmanifest">','<link rel="manifest" href="manifest.webmanifest">')
sub('<link rel="apple-touch-icon" href="icon-ai-192.png">','<link rel="apple-touch-icon" href="icon-192.png">')
sub('<link rel="icon" href="icon-ai-512.png">','<link rel="icon" href="icon-192.png">')
sub('''<script>
/* Same read-only sheet link as index.html — used to list bins and find cards to sell. */
const SHEET_CSV_URL = "SHEET";
</script>''','''<script>
const SHEET_CSV_URL = "";   // not used: cards are read through your own sheet's script, so your sheet can stay private
const TEMPLATE_URL = "%s";   // the shared template sheet (File > Make a copy). "" = new sheet + paste the script
const SCRIPT_FILE = "scanner-script.gs";   // the sheet script, next to this page
</script>''' % TEMPLATE_URL)
sub('--blue:#1f43c9;--yel:#ffd23f;','--blue:#0e1530;--yel:#ffd43b;')
# ---- header brand
sub('<div class="r"><h1>Card Scanner <em>AI</em></h1><button id="setBtn" type="button">Settings</button></div>',
    '<div class="r"><h1 class="nbrand"><img src="logo-wordmark.png" alt="No Breakers" width="200" height="27"><span>Free Card Scanner</span></h1><button id="setBtn" type="button">Settings</button></div>')
CSS='''.nbrand{display:flex;flex-direction:column;gap:3px}.nbrand img{width:200px;height:auto;display:block}.nbrand span{font:700 11px Inter,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--yel)}
.top .tabs [aria-selected="true"]{border-bottom-color:var(--yel)!important}
.btn.pri{background:var(--yel)!important;color:#1a1300!important;border-color:var(--yel)!important}
.onb{position:fixed;inset:0;z-index:20;background:var(--bg);overflow-y:auto}
.onb .pane{max-width:520px;margin:0 auto;min-height:100%;display:flex;flex-direction:column}
.onb .hero{background:#0e1530;color:#fff;padding:calc(22px + env(safe-area-inset-top)) 20px 22px;display:flex;flex-direction:column;gap:8px}
.onb .hero h2{margin:0;font:400 26px/1.15 "Archivo Black",Inter,sans-serif}.onb .hero p{margin:0;color:#b9c4d6;font-size:14px}
.onb .back{align-self:flex-start;background:none;border:0;color:#9fb3d1;font:inherit;font-size:14px;min-height:36px;padding:0;cursor:pointer}
.onb .body{padding:16px;display:flex;flex-direction:column;gap:12px;flex:1}
.onb .hero .big{font:400 32px/1.1 "Archivo Black",Inter,sans-serif;margin:18px 0 4px;color:#fff}.onb .hero .lead{font-size:16px;line-height:1.5;color:#b9c4d6}
.onb .pts{display:flex;flex-direction:column;gap:10px;background:#172133;border:1px solid #26334a;border-radius:14px;padding:14px;font-size:14px;color:#dbe3ef}
.onb .pts b{color:#fff}
.onb .welcome{background:#0e1530;color:#fff;min-height:100%}
.onb .welcome .body{padding:0 20px 24px}
.onb .ghost{display:block;text-align:center;border:1px solid #2c3a52;border-radius:12px;padding:13px;color:#b9c4d6;background:none;font:inherit;font-weight:600;width:100%;cursor:pointer}
.onb .fine{font-size:12px;color:#8a97ad;text-align:center;margin:0}.onb .fine a{color:var(--yel)}
.onb ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px;counter-reset:st}
.onb li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 14px 14px 56px;position:relative;font-size:14px;line-height:1.5;counter-increment:st}
.onb li::before{content:counter(st);position:absolute;left:14px;top:14px;width:30px;height:30px;border-radius:50%;background:var(--yel);color:#1a1300;font-weight:800;display:grid;place-items:center}
.onb li h3{margin:0 0 4px;font-size:16px}.onb li p{margin:0}.onb li .btn{display:inline-flex;align-items:center;margin:8px 6px 0 0;min-height:40px;padding:0 14px;font:inherit;font-size:14px;font-weight:600;text-decoration:none;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);cursor:pointer}
.onb .did{margin:6px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:3px}.onb .did li{background:none;border:0;padding:0;border-radius:0}.onb .did li::before{content:none}
.onb .alt{margin-top:8px!important;font-size:13px;color:var(--mute)}.beta{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;background:#fff1c2;color:#6b4e00;border-radius:999px;padding:1px 8px;margin-right:2px}.beta.soon{background:#e6ecf7;color:#2c3a52}
.onb .kv{display:flex;justify-content:space-between;gap:8px;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:7px 10px;font:12px ui-monospace,Menlo,monospace;margin-top:6px}
.onb .tip{background:#fff8e6;border:1px solid #f1dca4;border-radius:12px;padding:12px;font-size:13px;color:#5a4612}
.onb label{font-weight:600;font-size:14px}.onb input[type=password],.onb input#sUrl{width:100%}
.onb .okbox{display:flex;gap:10px;background:#e9f7ef;border:1px solid #b7e2c8;color:#174d2f;border-radius:12px;padding:12px;font-size:14px}
.onb .errbox{background:#fdeceb;border:1px solid #f3c1bd;color:#7a1c14;border-radius:12px;padding:12px;font-size:14px}
.onb .sw{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:14px}.onb .sw small{display:block;color:var(--mute);font-weight:400}
.sethd{margin:8px 0 0;font-size:15px}
#ebayNote:empty{display:none}#ebayNote{font-size:13px;background:#fff8e6;border:1px solid #f1dca4;color:#5a4612;border-radius:10px;padding:10px}
.noai #autoAdd,.noai #bRead{display:none!important}.noai .auto:has(#autoAdd){display:none!important}
.copyr{font-size:11px;color:var(--mute);text-align:center;margin:18px 0 0}
.nograde .gradeRow,.nograde #gaBox{display:none!important}
'''
sub('.hide{display:none!important}','.hide{display:none!important}\n'+CSS)
# ---- remove the old settings dialog, add the onboarding/connect screens
a=s.index('<div class="ov hide" id="ov"><div class="dlg">'); b=s.index('</div></div>',a)+len('</div></div>')
step12 = ('<li><h3>Copy the template sheet</h3><p>Open it, then <b>File → Make a copy</b>. It comes with the inventory headers and the script already inside.</p><a class="btn" target="_blank" rel="noopener" id="tplLink" href="#">Open the template sheet ↗</a></li>'
          if TEMPLATE_URL else
          '<li><h3>Make a new Google Sheet</h3><p>Go to <b>sheets.new</b> (or Google Sheets → Blank) and give it a name, like "My Card Inventory".</p><a class="btn" target="_blank" rel="noopener" href="https://sheets.new">Open a new sheet ↗</a></li>'
          '<li><h3>Paste in the scanner script</h3><p>In your sheet: <b>Extensions → Apps Script</b>. Delete what\'s there, paste the script, and click 💾 Save.</p><button class="btn" type="button" id="copyScript">Copy the script</button> <a class="btn" id="dlScript" download="scanner-script.gs" href="">Download it</a></li>')
ONB=f'''<div class="onb hide" id="onb" role="dialog" aria-modal="true" aria-label="Connect to your sheet">
<section class="pane welcome" id="pWelcome">
  <div class="hero" style="background:none;padding-bottom:0"><h1 class="nbrand"><img src="logo-wordmark.png" alt="No Breakers" width="280" height="38" style="width:280px"><span style="font-size:13px">Free Card Scanner</span></h1>
  <p class="big">Snap a card.<br>It lands in your sheet.</p>
  <p class="lead">A free card scanning app from No Breakers. Take a photo and the AI reads the year, set, player and card number, then adds the card to your own Google Sheet.</p></div>
  <div class="body">
    <div class="pts"><span><b>Your sheet.</b> Cards, photos and prices live in your Google Drive.</span><span><b>Your keys.</b> Your password and AI key stay in your sheet's script. This app never stores or sees your key.</span><span><b>About 15 minutes</b> to set up, once.</span></div>
    <div style="flex:1"></div>
    <button class="btn pri" type="button" data-go="pSetup" style="width:100%;min-height:52px;font-size:17px">Set up my sheet</button>
    <button class="ghost" type="button" data-go="pConnect">I already have one: connect</button>
    <button class="ghost inst hide" type="button" data-install>📲 Install the app on this device</button>
    <p class="fine">Free to use. You pay Anthropic only for your own AI reads, a small charge per card.<br>© 2026 <a href="https://no-breakers.com" target="_blank" rel="noopener">No Breakers</a> · hockey singles, no breaks.</p>
  </div>
</section>
<section class="pane hide" id="pSetup">
  <div class="hero"><button class="back" type="button" data-go="pWelcome">‹ Back</button><h2>Set up your sheet</h2><p>Once. Everything stays in your own Google account.</p></div>
  <div class="body"><ol>
    {step12}
    <li><h3>Get your AI key</h3><p>Sign in at <a href="https://console.anthropic.com" target="_blank" rel="noopener"><b>console.anthropic.com</b></a> → <b>API Keys</b> → <b>Create key</b>. Add a few dollars of credit under <b>Billing</b>. Copy the key (it starts with sk-ant-).</p><p class="alt"><b>Run the AI on your own computer?</b> <span class="beta soon">In the works</span></p></li>
    <li><h3>Put your keys in the script</h3><p>In Apps Script: ⚙ <b>Project Settings</b> → <b>Script Properties</b> → <b>Add script property</b>, twice:</p><div class="kv"><b>APP_PASSWORD</b><span>a password you pick</span></div><div class="kv"><b>ANTHROPIC_API_KEY</b><span>sk-ant-…</span></div></li>
    <li><h3>Run setup once</h3><p>Back in the editor, pick <b>setup</b> in the list next to ▷ <b>Run</b>, click Run, and allow what Google asks. It does the rest for you:</p>
      <ul class="did"><li>Lays out your sheet: renames the first tab <b>Inventory</b> and adds the columns, widths and a frozen header row.</li><li>Makes a <b>Card Inventory Photos</b> folder in your Google Drive.</li><li>Makes a private <b>Card Sales</b> sheet for your sales log.</li></ul>
      <div class="kv" style="font-size:12px;display:block;line-height:1.6">Bin · Year · Set · Player · Card # · Team · Qty · Price · Notes · Photo</div>
      <p style="margin-top:6px;color:var(--mute);font-size:13px">Reload your sheet afterwards to see the <b>📷 Scanner</b> menu (Tidy up sheet, Fill in missing teams). Already have cards in a sheet? Setup won't touch a tab that has headers: make the first row match these columns.</p></li>
    <li><h3>Publish it as a web app</h3><p><b>Deploy → New deployment</b> → ⚙ → <b>Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Click Deploy and copy the <b>Web app URL</b>.</p></li>
    <li><h3>Connect this app</h3><p>Tap the button below, then paste the URL and your password.</p></li>
  </ol>
  <p style="margin:0;text-align:center"><a href="help.html" target="_blank" rel="noopener">Full instructions, with troubleshooting ↗</a></p>
  <div class="tip"><b>"Google hasn't verified this app"?</b> That's normal for your own script. Click <b>Advanced → Go to (your project)</b>, then <b>Allow</b>.</div>
  <button class="btn pri" type="button" data-go="pConnect" style="width:100%;min-height:52px;font-size:17px">I've deployed it: connect</button>
  </div>
</section>
<section class="pane hide" id="pConnect">
  <div class="hero"><button class="back" type="button" data-go="pWelcome" id="cBack">‹ Back</button><h2>Connect your sheet</h2><p>Saved on this phone only. Never sent to No Breakers.</p></div>
  <div class="body">
    <label for="sUrl">Web app URL</label><input id="sUrl" placeholder="https://script.google.com/macros/s/…/exec" autocapitalize="off" autocorrect="off">
    <small style="color:var(--mute);margin-top:-6px">From Deploy → Manage deployments in your sheet's Apps Script.</small>
    <label for="sPw">Password</label><input id="sPw" type="password" autocapitalize="off" autocorrect="off">
    <small style="color:var(--mute);margin-top:-6px">The APP_PASSWORD you put in Script Properties.</small>
    <div id="sMsg" role="status"></div>
    <h3 class="sethd">Settings on this device</h3>
    <div class="sw"><span>AI reads cards<small>Fills in year, set, player and number from the photo. Off = you type them (no AI cost).</small></span><input type="checkbox" class="switch" id="sAi" aria-label="AI reads cards"></div>
    <div class="sw"><span>AI grade check<small>Estimates condition and centering. Uses more AI credit per card.</small></span><input type="checkbox" class="switch" id="sGrade" aria-label="AI grade check"></div>
    <div class="sw"><span>eBay price lookup<small>Fills in Price from current eBay listings. Needs your own free eBay developer keys: <a href="help.html#ebay" target="_blank" rel="noopener">how to set it up</a>.</small></span><input type="checkbox" class="switch" id="sEbay" aria-label="eBay price lookup"></div>
    <div id="ebayNote" role="status"></div>
    <div style="flex:1"></div>
    <div class="row"><button class="btn" type="button" id="sCancel">Close</button><button class="btn pri" type="button" id="sSave">Test &amp; connect</button></div>
    <button class="ghost" type="button" data-go="pSetup" style="color:var(--mute);border-color:var(--line)">How do I set up my sheet?</button>
    <a class="ghost" href="help.html" target="_blank" rel="noopener" style="color:var(--mute);border-color:var(--line);text-decoration:none">Full instructions ↗</a>
    <button class="ghost inst hide" type="button" data-install style="color:var(--ink);border-color:var(--line)">📲 Install the app on this device</button>
    <p class="iosinst hide" style="margin:0;font-size:13px;color:var(--mute);text-align:center">To install on iPhone or iPad: tap Share, then <b>Add to Home Screen</b>.</p>
    <p class="copyr">No Breakers Free Card Scanner · © 2026 No Breakers · free to use, please don't resell or rebrand it</p>
  </div>
</section>
</div>'''
s=s[:a]+ONB+s[b:]
# ---- constants and inert extras
sub('const store = { get(k, d=""){ try { return localStorage.getItem("csai_"+k) ?? d; } catch { return d; } },\n                set(k, v){ try { localStorage.setItem("csai_"+k, v); } catch {} } };',
    'const store = { get(k, d=""){ try { return localStorage.getItem("nbfs_"+k) ?? d; } catch { return d; } },\n                set(k, v){ try { localStorage.setItem("nbfs_"+k, v); } catch {} } };')
sub('const SITE_URL = "SITE";','const SITE_URL = "";')
sub('const REQUESTS_TAB = true; ','const REQUESTS_TAB = false;')
sub('const GAME_BINS = ["Battle Deck", "Prizes · good", "Prizes · hit"];','const GAME_BINS = [];')
sub('const isGameDeck = b => /^battle/i.test(String(b || "").trim());','const isGameDeck = b => false;')
# report: drop the NHL "Player stats" option
a=s.index('      <label><input type="radio" name="rp" value="players">'); b=s.index('</label>',a)+len('</label>')
s=s[:a]+s[b:]
# ---- read cards through the script (sheet can stay private)
sub('''async function fetchSheet(){
  const t = await (await fetch(SHEET_CSV_URL + "&t=" + Date.now(), { cache: "no-store" })).text();
  const rows = parseCSV(t).map(r => r.map(c => (c || "").trim()));
  const head = rows.shift() || [];
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
}
(async () => {
  try {''','''async function fetchSheet(){
  const j = await call({ action: "list" });
  const head = (j.head || []).map(h => String(h).trim());
  return (j.rows || []).map(r => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? "").trim()])));
}
async function loadBins(){
  if (!store.get("url")) return;
  try {
    $("binList").innerHTML = "";''')
sub('''      .forEach(b => { const o = document.createElement("option"); o.value = b; $("binList").appendChild(o); });
  } catch {}
})();''','''      .forEach(b => { const o = document.createElement("option"); o.value = b; $("binList").appendChild(o); });
  } catch {}
}
loadBins();''')
# ---- AI read on/off, eBay lookup on/off (both settings, on this device)
sub('const FIELDS = ["Bin","Year","Set","Player","Team","Card #","Qty","Price","Notes","Video"];','const FIELDS = ["Bin","Year","Set","Player","Team","Card #","Qty","Price","Notes","Video"];\nconst aiOn = () => store.get("aiOff") !== "1";          // Settings: AI reads cards (on unless turned off)\nconst ebayOnFeature = () => store.get("ebayFeat") === "1";   // Settings: eBay price lookup (off unless turned on; needs your own eBay keys)')
sub("""async function identify(){
  const imgs""","""async function identify(){
  if (!aiOn()){ $("status").innerHTML = `<span>AI read is off. Type the details, then add.</span>`; return; }
  const imgs""")
sub('const todo = batch.filter(r => (r.st === "ready" || (r.st === "error" && r.stage === "save")) && !r.dupOf);','const todo = batch.filter(r => (r.st === "ready" || (!aiOn() && r.st === "new") || (r.st === "error" && r.stage === "save")) && !r.dupOf);')
# ---- settings → onboarding
a=s.index('/* ---------------- settings ---------------- */'); b=s.index('updateSoldLink();\n}',a)
SET='''/* ---------------- connect / onboarding ---------------- */
const panes = ["pWelcome", "pSetup", "pConnect"];
function showPane(id){ panes.forEach(p => $(p).classList.toggle("hide", p !== id)); $("onb").scrollTop = 0; if (id === "pConnect") fillConnect(); }
function fillConnect(){ $("sUrl").value = store.get("url"); $("sPw").value = store.get("pw"); $("sGrade").checked = store.get("grade") === "1"; $("sAi").checked = aiOn(); $("sEbay").checked = ebayOnFeature(); ebayNote(); $("sCancel").classList.toggle("hide", !store.get("url")); }
function ebayNote(){ $("ebayNote").innerHTML = ebayOnFeature() && store.get("url") && store.get("ebayReady") !== "1" ? `eBay keys not found in your sheet's Script Properties yet (EBAY_CLIENT_ID and EBAY_CLIENT_SECRET). <a href="help.html#ebay" target="_blank" rel="noopener">How to get them</a>, then tap Test &amp; connect.` : ""; }
function openSettings(){ $("onb").classList.remove("hide"); $("sMsg").innerHTML = ""; showPane(store.get("url") ? "pConnect" : "pWelcome"); }
const applyGrade = () => document.body.classList.toggle("nograde", store.get("grade") !== "1");
const applyEbay = () => { const row = $("ebayOn").closest(".auto"); if (row) row.classList.toggle("hide", !(ebayOnFeature() && store.get("ebayReady") === "1")); if (!ebayOnFeature()) $("ebayOn").checked = false; };
const applyAi = () => { document.body.classList.toggle("noai", !aiOn()); if (!aiOn()) $("autoAdd").checked = false; };
applyGrade(); applyEbay(); applyAi();
$("sAi").onchange = () => { store.set("aiOff", $("sAi").checked ? "" : "1"); applyAi(); };
$("sEbay").onchange = () => { store.set("ebayFeat", $("sEbay").checked ? "1" : ""); applyEbay(); ebayNote(); };
$("onb").addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) showPane(g.dataset.go); });
$("sGrade").onchange = () => { store.set("grade", $("sGrade").checked ? "1" : ""); applyGrade(); };
$("setBtn").onclick = openSettings;
$("sCancel").onclick = () => $("onb").classList.add("hide");
if ($("tplLink")) $("tplLink").href = TEMPLATE_URL;
if ($("dlScript")) $("dlScript").href = SCRIPT_FILE;
if ($("copyScript")) $("copyScript").onclick = async () => {
  try { const t = await (await fetch(SCRIPT_FILE, { cache: "no-store" })).text(); await navigator.clipboard.writeText(t); toast("Script copied. Paste it into Apps Script."); }
  catch { toast("Couldn't copy here. Use Download instead.", true); }
};
$("sSave").onclick = async () => {
  const url = $("sUrl").value.trim(), pw = $("sPw").value, m = $("sMsg");
  if (!/^https:\\/\\/script\\.google(usercontent)?\\.com\\//.test(url)){ m.innerHTML = `<div class="errbox">That doesn't look like a Web app URL. It starts with https://script.google.com/macros/s/ and ends with /exec.</div>`; return; }
  m.innerHTML = "Testing…";
  try {
    const j = await (await fetch(url + (url.includes("?") ? "&" : "?") + "password=" + encodeURIComponent(pw))).json();
    if (!j.ok) throw new Error(/password/i.test(j.error || "") ? "Wrong password. Use the APP_PASSWORD from Script Properties." : (j.error || "failed"));
    store.set("url", url); store.set("pw", pw); store.set("ebayReady", j.ebay ? "1" : ""); applyEbay(); ebayNote();
    const old = j.cards === undefined;   // a script from before this app: it can add cards but can't list them
    const warn = [old && "Your sheet's script is an older version, so this app can't list your cards yet. Paste in the newest script and redeploy: Deploy → Manage deployments → ✏️ → New version.", !j.ai && "No ANTHROPIC_API_KEY in Script Properties yet, so the AI can't read cards.", j.hasBin === false && "Row 1 of your first tab needs headers (run setup, or 📷 Scanner → Set up a blank inventory sheet)."].filter(Boolean);
    m.innerHTML = `<div class="okbox"><span>✓</span><span><b>Connected to "${esc(j.sheet || "your sheet")}"</b><br>${old ? "" : `${j.cards ?? 0} card${j.cards === 1 ? "" : "s"} · ${j.bins ?? 0} bin${j.bins === 1 ? "" : "s"} · `}AI key ${j.ai ? "found" : "missing"}${j.ebay ? " · eBay ready" : ""}</span></div>` + (warn.length ? `<div class="errbox" style="margin-top:8px">${warn.map(esc).join("<br>")}</div>` : "");
    $("sCancel").classList.remove("hide"); $("sCancel").textContent = "Start scanning";
    loadBins();
  } catch (e){
    m.innerHTML = `<div class="errbox"><b>Couldn't connect.</b> ${esc(e.message === "Failed to fetch" ? "Check the URL, and that the deployment's access is set to Anyone." : e.message)}<br>Changed the script? Deploy → Manage deployments → ✏️ → New version.</div>`;
  }
};
if (!store.get("url")) openSettings();
'''
s=s[:a]+SET+s[b:]
# footer note under the Sell/Edit list
sub('  <ul class="res" id="res"></ul>\n</main>','  <ul class="res" id="res"></ul>\n  <p class="copyr">No Breakers Free Card Scanner · © 2026 No Breakers · free to use, please don\'t resell or rebrand it</p>\n</main>')
sub('  } catch { $("sStatus").textContent = "Couldn\'t load inventory."; }','  } catch (e){ $("sStatus").textContent = /unknown action/i.test(e.message) ? "Your sheet\'s script is an older version, so it can\'t list your cards. Paste in the newest script and redeploy (New version)." : "Couldn\'t load your cards: " + e.message; }')
# no service worker on this page
s=s.replace('<script>if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});</script>','<script>if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});</script>')

# ===================== v1.1: reset + desktop/mobile views =====================
def sub2(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
# two columns on desktop: wrap the Add view's halves
sub2('<main id="addView">\n','<main id="addView">\n<div class="acol aL">\n')
sub2('<button class="btn" type="button" id="countStop">Stop</button></div>\n','<button class="btn" type="button" id="countStop">Stop</button></div>\n</div>\n<div class="acol aR">\n')
a=s.index('<div class="recent hide" id="recentWrap">'); b=s.index('</main>',a)
s=s[:b]+'</div>\n'+s[b:]
# header: view switch next to Settings
sub2('<button id="setBtn" type="button">Settings</button></div>','<span class="hbtns"><button id="viewBtn" type="button">Desktop view</button><button id="setBtn" type="button">Settings</button></span></div>')
# reset, in the Connect screen
sub2('''    <button class="ghost" type="button" data-go="pSetup" style="color:var(--mute);border-color:var(--line)">How do I set up my sheet?</button>
    <a class="ghost" href="help.html" target="_blank" rel="noopener" style="color:var(--mute);border-color:var(--line);text-decoration:none">Full instructions ↗</a>
    <button class="ghost inst hide" type="button" data-install style="color:var(--ink);border-color:var(--line)">📲 Install the app on this device</button>
    <p class="iosinst hide" style="margin:0;font-size:13px;color:var(--mute);text-align:center">To install on iPhone or iPad: tap Share, then <b>Add to Home Screen</b>.</p>''','''    <button class="ghost" type="button" data-go="pSetup" style="color:var(--mute);border-color:var(--line)">How do I set up my sheet?</button>
    <a class="ghost" href="help.html" target="_blank" rel="noopener" style="color:var(--mute);border-color:var(--line);text-decoration:none">Full instructions ↗</a>
    <button class="ghost inst hide" type="button" data-install style="color:var(--ink);border-color:var(--line)">📲 Install the app on this device</button>
    <p class="iosinst hide" style="margin:0;font-size:13px;color:var(--mute);text-align:center">To install on iPhone or iPad: tap Share, then <b>Add to Home Screen</b>.</p>
    <div class="resetbox"><button class="ghost danger" type="button" id="resetBtn">Reset this app</button><small id="resetNote">Forgets your sheet link, password and settings on this device. Your sheet and cards aren't touched.</small></div>''')
CSS2='''.hbtns{display:flex;gap:6px;flex:none}.hbtns button{white-space:nowrap;font-size:14px!important;padding:0 10px!important}
@media (max-width:420px){.top .nbrand img{width:165px}.top .r{gap:8px}}
.danger{color:var(--red)!important;border-color:color-mix(in srgb,var(--red) 45%,transparent)!important}
.resetbox{display:flex;flex-direction:column;gap:4px;margin-top:6px}.resetbox small{color:var(--mute);font-size:12px;text-align:center}
/* ---------- desktop view (wide screens, or picked with the Desktop view button) ---------- */
.desk .top{padding-left:max(24px,calc(50% - 576px));padding-right:max(24px,calc(50% - 576px))}
.desk .tabs{max-width:560px}
.desk main{max-width:1200px;padding:24px}
.desk #addView{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:32px;align-items:start}
.desk #addView.hide{display:none!important}
.desk .aL{position:sticky;top:16px}
.desk .aR form{margin-top:0}
.desk .save{padding-left:max(24px,calc(50% - 576px));padding-right:max(24px,calc(50% - 576px));display:flex;justify-content:flex-end}
.desk .save .btn{max-width:420px;margin:0}
.desk .res{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px}.desk .res li{margin:0}
.desk #bList{display:grid;grid-template-columns:repeat(auto-fill,minmax(460px,1fr));gap:12px}.desk .brow{margin:0}
.desk .onb{background:#0e1530}
.desk .onb .pane{min-height:0;margin:40px auto;border-radius:20px;overflow:hidden;box-shadow:0 20px 60px rgb(0 0 0/.35)}
.desk .onb .pane:not(.welcome){background:var(--bg)}
.desk .dlg{place-self:center}
'''
sub2('.nograde .gradeRow,.nograde #gaBox{display:none!important}','.nograde .gradeRow,.nograde #gaBox{display:none!important}\n'+CSS2)
JS='''/* ---------------- install as an app (Android/desktop Chrome: real prompt; iPhone: Add to Home Screen tip) ---------------- */
let installEvt = null;
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; document.querySelectorAll("[data-install]").forEach(b => b.classList.remove("hide")); });
window.addEventListener("appinstalled", () => { installEvt = null; document.querySelectorAll("[data-install]").forEach(b => b.classList.add("hide")); toast("Installed. Open it from your home screen."); });
document.addEventListener("click", async e => { if (!e.target.closest("[data-install]") || !installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; });
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) document.querySelectorAll(".iosinst").forEach(p => p.classList.remove("hide"));
/* ---------------- desktop / mobile view ---------------- */
const wantDesk = () => { const v = store.get("view"); return v ? v === "desktop" : matchMedia("(min-width: 900px)").matches; };
function applyView(){ const d = wantDesk(); document.body.classList.toggle("desk", d); $("viewBtn").textContent = d ? "📱 Mobile view" : "🖥"; $("viewBtn").setAttribute("aria-label", d ? "Switch to the mobile view" : "Switch to the desktop view"); }
$("viewBtn").onclick = () => { store.set("view", wantDesk() ? "mobile" : "desktop"); applyView(); };
matchMedia("(min-width: 900px)").addEventListener("change", applyView);
applyView();
/* ---------------- reset this app (this device only) ---------------- */
$("resetBtn").onclick = () => {
  const b = $("resetBtn");
  if (!b.dataset.sure){ b.dataset.sure = "1"; b.textContent = "Tap again to reset"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Reset this app"; }, 5000); return; }
  try { Object.keys(localStorage).filter(k => k.startsWith("nbfs_")).forEach(k => localStorage.removeItem(k)); } catch {}
  location.reload();
};
if (!store.get("url")) openSettings();
'''
sub2("if (!store.get(\"url\")) openSettings();\n", JS)
assert 'SHEET' not in re.findall(r'const SHEET_CSV_URL = "([^"]*)"', s) and 'docs.google.com/spreadsheets/d/' not in s, 'a sheet link got through'
# First visit (not set up, not installed, no ?app): go to the landing page, start/. "Open the app" there comes back with ?app=1.
LANDING_JS = '<script>(function(){try{var q=new URLSearchParams(location.search);if(q.has("app")){localStorage.setItem("nbfs_seen","1");return}if(matchMedia("(display-mode: standalone)").matches||navigator.standalone)return;if(localStorage.getItem("nbfs_url")||localStorage.getItem("nbfs_seen"))return;location.replace("start/")}catch(e){}})();</script>'
assert '<meta charset="utf-8">' in s
s = s.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + LANDING_JS, 1)
start_ = open(P('src', 'start.html'), encoding='utf-8').read()
help_ = open(P('src', 'help.html'), encoding='utf-8').read()
script_ = open(P('src', 'scanner-script.gs'), encoding='utf-8').read()
RIBBON = '<div style="position:fixed;left:10px;bottom:10px;z-index:9999;padding:6px 12px;border-radius:999px;background:#d64545;color:#fff;font:800 13px system-ui,sans-serif;letter-spacing:.08em;box-shadow:0 4px 12px rgba(0,0,0,.35);pointer-events:none">DEV · test copy</div>'
def devcopy(page):
    """The test copy: pictures from the live folder, hidden from Google, a DEV ribbon, and no installing or caching."""
    page = re.sub(r'(src|href)="(logo-wordmark\.png|logo-badge\.png|icon-[\w-]+\.png)"', r'\1="../\2"', page)
    page = re.sub(r'<link rel="manifest"[^>]*>\n?', '', page)
    page = re.sub(r'<script>if \("serviceWorker" in navigator[^<]*</script>\n?', '', page)
    page = page.replace('<meta name="viewport"', '<meta name="robots" content="noindex,nofollow">\n<meta name="viewport"', 1)
    page = re.sub(r'<title>', '<title>[DEV] ', page, count=1)
    return page.replace('</body>', RIBBON + '\n</body>', 1)
if args.dev:
    os.makedirs(P('dev'), exist_ok=True)
    open(P('dev', 'index.html'), 'w', encoding='utf-8').write(devcopy(s))
    open(P('dev', 'help.html'), 'w', encoding='utf-8').write(devcopy(help_))
    open(P('dev', 'scanner-script.gs'), 'w', encoding='utf-8').write(script_)
    os.makedirs(P('dev', 'start'), exist_ok=True)
    open(P('dev', 'start', 'index.html'), 'w', encoding='utf-8').write(devcopy(start_).replace('<link rel="canonical" href="https://scanner.no-breakers.com/start/">\n', ''))
    shutil.copyfile(P('src', 'start-app.png'), P('dev', 'start', 'app.png'))
    print(f'Built the TEST copy: dev/index.html + dev/help.html + dev/scanner-script.gs + dev/start/ (v{VERSION}, from {FROM}). Live pages untouched.')
else:
    open(P('index.html'), 'w', encoding='utf-8').write(s)
    open(P('help.html'), 'w', encoding='utf-8').write(help_)
    open(P('scanner-script.gs'), 'w', encoding='utf-8').write(script_)
    os.makedirs(P('start'), exist_ok=True)
    open(P('start', 'index.html'), 'w', encoding='utf-8').write(start_)
    shutil.copyfile(P('src', 'start-app.png'), P('start', 'app.png'))
    print(f'Built the LIVE pages: index.html + help.html + scanner-script.gs + start/ (v{VERSION}, {len(s):,} characters, from {FROM})')
