/**
 * No Breakers Free Card Scanner: sheet script (v1.0, December 2026)
 * © 2026 No Breakers (no-breakers.com). Free to use with the No Breakers Free Card Scanner.
 * Please don't resell or rebrand it.
 *
 * It lets the scanner app add, edit and sell cards in THIS sheet, save card photos to your
 * Google Drive, and read cards with Claude (Anthropic's AI) using YOUR key.
 *
 * SETUP (the app's "Set up your sheet" screen walks you through this)
 * 1. Project Settings (gear, left side) > Script Properties > Add:
 *      APP_PASSWORD        a password you pick (you type it into the app once)
 *      ANTHROPIC_API_KEY   your key from console.anthropic.com (starts with sk-ant-)
 *    Or, to use Google Gemini instead (UNTESTED, card reading only):
 *      AI_PROVIDER         gemini
 *      GEMINI_API_KEY      your key from aistudio.google.com (Get API key)
 *      GEMINI_MODEL        optional: which Gemini model (default gemini-3.6-flash)
 *      EBAY_CLIENT_ID      optional: eBay App ID, for eBay price lookups
 *      EBAY_CLIENT_SECRET  optional: eBay Cert ID (the secret), same app
 *    Your keys stay here. They never go in the app, this code, or anywhere else.
 * 2. Pick "setup" in the list next to ▷ Run, click Run, and allow what Google asks
 *    (Google Drive for photos, Sheets for the private sales log, and an outside service for the AI).
 * 3. Deploy > New deployment > gear > Web app. Execute as: Me. Who has access: Anyone.
 *    Deploy, then copy the Web app URL into the app.
 *    Changed this code later? Deploy > Manage deployments > pencil > Version: New version > Deploy.
 *
 * Photos go to a Drive folder "Card Inventory Photos" (viewable by anyone with the link).
 * Sales go to a private sheet "Card Sales (private)" in your Drive.
 * Your inventory is the FIRST tab of this sheet (row 1 = headers). setup lays it out for you:
 *   Bin | Year | Set | Player | Card # | Team | Qty | Price | Notes | Photo
 * Afterwards, reload the sheet for the 📷 Scanner menu (Tidy up sheet, Fill in missing teams).
 */


const PROPS = PropertiesService.getScriptProperties();

// Your app password lives in Script Properties as APP_PASSWORD, not in this code.
// Optional: CUT_MODEL in Script Properties = model used to find cards on flatbed scans (default: MODEL).
const APP_PASSWORD = PROPS.getProperty('APP_PASSWORD') || ('no-password-set-' + Math.random());

// Claude model used to identify cards. Haiku is fast and cheapest;
// switch to 'claude-sonnet-5-5' for better accuracy on tricky cards.
const MODEL = 'claude-haiku-5-5';

// Columns that identify a card. Same card in the same bin = same row.
const MATCH_ON = ['bin', 'year', 'set', 'player', 'card #'];

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.password !== APP_PASSWORD) return reply({ ok: false, error: 'Wrong password' });
    if (data.action === 'ping') return reply(ping());
    if (data.action === 'list') return reply(listCards());
    if (data.action === 'identify') return reply(identify(data.images || []));
    if (aiProvider() === 'gemini' && (data.action === 'cutcards' || data.action === 'gradeCheck')) return reply({ ok: false, error: 'This feature only works with Anthropic (Claude) for now. Gemini can read single cards.' });
    if (data.action === 'cutcards') return reply(cutCards(data));
    if (data.action === 'sold') return reply(sold(data.card || {}, data.qty, data.price));
    if (data.action === 'today') return reply({ ok: true, today: todayTotals() });
    if (data.action === 'ebay') return reply(ebayPrice(data.query || '', !!data.graded));
    if (data.action === 'updateCard') return reply(updateCard(data.match || {}, data.changes || {}, data.photos));
    if (data.action === 'deleteCard') return reply(deleteCard(data.match || {}));
    if (data.action === 'gradeCheck') return reply(gradeCheck(data));
    if (data.action === 'photoData') return reply(photoData(String(data.url || '')));
    if (data.action && data.action !== 'addCard') return reply({ ok: false, error: 'Unknown action "' + data.action + '". Paste the newest script and redeploy (New version).' });
    const photos = (Array.isArray(data.photos) ? data.photos : (data.photo ? [data.photo] : [])).filter(Boolean).slice(0, MAX_PHOTOS);
    return reply(addCard(data.card || {}, photos));
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err) });
  }
}

// Lets the app check the connection and password from its Connect screen.
function doGet(e) {
  const ok = e && e.parameter && e.parameter.password === APP_PASSWORD;
  return reply(ok ? ping() : { ok: false, error: 'Wrong password' });
}
// What the app shows after "Test connection": the sheet's name, how many cards and bins, and what's set up.
function ping() {
  const inv = inventory(), last = inv.sheet.getLastRow(), bi = inv.low.indexOf('bin');
  const rows = last > 1 ? inv.sheet.getRange(2, 1, last - 1, inv.width).getDisplayValues().filter(r => r.some(v => String(v).trim())) : [];
  return { ok: true, sheet: SpreadsheetApp.getActiveSpreadsheet().getName(), cards: rows.length,
    bins: bi < 0 ? 0 : new Set(rows.map(r => String(r[bi]).trim()).filter(Boolean)).size, hasBin: bi >= 0,
    ai: !!PROPS.getProperty(aiProvider() === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY'), provider: aiProvider(), ebay: !!PROPS.getProperty('EBAY_CLIENT_ID') };
}

// Run once from the editor to grant permissions and create the photo folder + sales sheet.
function setup() {
  UrlFetchApp.fetch('https://api.anthropic.com', { muteHttpExceptions: true });
  const f = photoFolder(), s = salesSheet();
  if (!String(inventory().sheet.getRange(1, 1).getValue()).trim()) setupSheet();
  Logger.log('Photo folder: ' + f.getUrl());
  Logger.log('Sales sheet: ' + s.getParent().getUrl());
}

/* ---------------- inventory sheet helpers ---------------- */
function inventory() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const width = Math.max(sheet.getLastColumn(), 1);
  const head = sheet.getRange(1, 1, 1, width).getDisplayValues()[0].map(h => String(h).trim());
  return { sheet, width, head, low: head.map(h => h.toLowerCase()) };
}

function normalize(input) {
  const card = {};
  Object.keys(input || {}).forEach(k => card[k.trim().toLowerCase()] = String(input[k] ?? '').trim());
  return card;
}

function findRow(inv, card) {
  const last = inv.sheet.getLastRow();
  if (last < 2) return null;
  const rows = inv.sheet.getRange(2, 1, last - 1, inv.width).getDisplayValues();
  const keys = MATCH_ON.map(k => inv.low.indexOf(k)).filter(i => i >= 0);
  const want = keys.map(i => (card[inv.low[i]] || '').toLowerCase()).join('|');
  for (let r = 0; r < rows.length; r++) {
    if (keys.map(i => String(rows[r][i]).trim().toLowerCase()).join('|') === want) return { row: r + 2, values: rows[r] };
  }
  return null;
}

const qtyIndex = low => low.findIndex(h => /^(qty|quantity|count)/.test(h));

const heldIndex = low => low.indexOf('held');

/* ---------------- tidy up the sheet (menu: 📷 Scanner → Tidy up sheet) ----------------
   Styles the header, freezes it, sets column widths, sorts by Bin → Team → Player, adds light
   row stripes and a filter, and colours each Team cell in that team's colours. Safe to run any time:
   the site and the apps find cards by their values, not their row, so sorting doesn't break anything. */
const TEAM_COLORS = [   // [name to look for, background, text]; first match wins (old teams included)
  ['North Stars', '#007A33', '#FFC72C'], ['Nordiques', '#0057B8', '#FFFFFF'], ['Whalers', '#00205B', '#00A651'], ['Thrashers', '#5C88DA', '#041E42'],
  ['Coyotes', '#8C2633', '#E2D6B5'], ['Ducks', '#F47A38', '#000000'], ['Bruins', '#FFB81C', '#000000'], ['Sabres', '#003087', '#FFB81C'],
  ['Flames', '#C8102E', '#F1BE48'], ['Hurricanes', '#CE1126', '#FFFFFF'], ['Blackhawks', '#CF0A2C', '#FFFFFF'], ['Avalanche', '#6F263D', '#FFFFFF'],
  ['Blue Jackets', '#002654', '#FFFFFF'], ['Stars', '#006847', '#FFFFFF'], ['Red Wings', '#CE1126', '#FFFFFF'], ['Oilers', '#041E42', '#FF4C00'],
  ['Panthers', '#C8102E', '#FFFFFF'], ['Kings', '#111111', '#A2AAAD'], ['Wild', '#154734', '#EAAA00'], ['Canadiens', '#AF1E2D', '#FFFFFF'],
  ['Predators', '#FFB81C', '#041E42'], ['Devils', '#CE1126', '#000000'], ['Islanders', '#00539B', '#F47D30'], ['Rangers', '#0038A8', '#FFFFFF'],
  ['Senators', '#000000', '#C2912C'], ['Flyers', '#F74902', '#000000'], ['Penguins', '#000000', '#FCB514'], ['Sharks', '#006D75', '#FFFFFF'],
  ['Kraken', '#001628', '#99D9D9'], ['Blues', '#002F87', '#FCB514'], ['Lightning', '#002868', '#FFFFFF'], ['Maple Leafs', '#00205B', '#FFFFFF'],
  ['Utah', '#6CACE4', '#010101'], ['Canucks', '#00843D', '#FFFFFF'], ['Golden Knights', '#B4975A', '#333F42'], ['Capitals', '#041E42', '#C8102E'],
  ['Jets', '#004C97', '#FFFFFF']
];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('📷 Scanner')
    .addItem('Tidy up sheet', 'tidySheet')
    .addItem('Fill in missing teams (AI)', 'fillTeams')
    .addSeparator()
    .addItem('Set up a blank inventory sheet (headers)', 'setupSheet')
    .addToUi();
}

function tidySheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheets()[0];
  const width = sh.getLastColumn(), last = sh.getLastRow(), max = sh.getMaxRows();
  if (!width) return;
  const head = sh.getRange(1, 1, 1, width).getDisplayValues()[0].map(h => String(h).trim().toLowerCase());
  const col = re => head.findIndex(h => re.test(h)) + 1;   // 1-based, 0 = missing
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    // Added dates as plain text (a few real date cells would make the site's feed drop the rest)
    const ac = col(/^(added|date added)$/);
    if (ac && last > 1) {
      const r = sh.getRange(2, ac, last - 1, 1), tz = Session.getScriptTimeZone();
      const vals = r.getValues().map(([v]) => [v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v)]);
      r.setNumberFormat('@').setValues(vals);   // text format first, or Sheets turns them back into dates
    }
    // Sort cards: Bin, then Team, then Player
    const order = [col(/^bin$/), col(/^team$/), col(/^player$/)].filter(Boolean).map(c => ({ column: c, ascending: true }));
    if (sh.getFilter()) sh.getFilter().remove();
    if (last > 2 && order.length) sh.getRange(2, 1, last - 1, width).sort(order);

    // Header
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, width).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#0E1530').setVerticalAlignment('middle');
    sh.setRowHeight(1, 32);

    // Body: middle-aligned, light stripes
    const body = sh.getRange(1, 1, max, width);
    sh.getBandings().forEach(b => b.remove());
    const band = body.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false);
    band.setHeaderRowColor('#0E1530').setFirstRowColor('#FFFFFF').setSecondRowColor('#F3F5FB');
    sh.getRange(2, 1, max - 1, width).setVerticalAlignment('middle');

    // Column widths (and keep long text tidy)
    const widths = [[/^bin$/, 130], [/^year$/, 80], [/^set$/, 180], [/^player$/, 180], [/^team$/, 170], [/^card ?#|^number$/, 80],
      [/^(qty|quantity|count)$/, 60], [/^(price|asking|ask|\$)$/, 80], [/^added$/, 100], [/^video$/, 160], [/^notes?$/, 320], [/^(photo|image)$/, 110], [/^held$/, 60], [/^(link|url|ebay|ebay link|ebay url|listing)$/, 160]];
    widths.forEach(([re, w]) => { const c = col(re); if (c) sh.setColumnWidth(c, w); });
    [col(/^(photo|image)$/), col(/^(link|url|ebay|ebay link|ebay url|listing)$/), col(/^video$/)].filter(Boolean)
      .forEach(c => sh.getRange(2, c, max - 1, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP).setFontColor('#5A6382'));
    const nc = col(/^notes?$/); if (nc) sh.getRange(2, nc, max - 1, 1).setWrap(true);
    [col(/^year$/), col(/^card ?#|^number$/), col(/^(qty|quantity|count)$/), col(/^(price|asking|ask|\$)$/), col(/^held$/)].filter(Boolean)
      .forEach(c => sh.getRange(1, c, max, 1).setHorizontalAlignment('center'));

    // Team colours (rules apply to new cards automatically)
    const tc = col(/^team$/);
    if (tc) {
      const range = sh.getRange(2, tc, max - 1, 1);
      const keep = sh.getConditionalFormatRules().filter(r => !r.getRanges().some(g => g.getColumn() === tc));
      const rules = TEAM_COLORS.map(([name, bg, fg]) => SpreadsheetApp.newConditionalFormatRule()
        .whenTextContains(name).setBackground(bg).setFontColor(fg).setBold(true).setRanges([range]).build());
      sh.setConditionalFormatRules(keep.concat(rules));
    }

    // Filter buttons on the header (filter by team, bin…)
    sh.getRange(1, 1, Math.max(last, 2), width).createFilter();
  } finally { lock.releaseLock(); }
  ss.toast('Sorted by bin, team and player; header, stripes, widths and team colours set.', '📷 Sheet tidied', 6);
}

/* ---------------- fill in missing teams (run from the editor) ----------------
   In the sheet: 📷 Scanner → Fill in missing teams. (Or select fillTeams in the editor's function menu and click Run.) It asks Claude for the team of every card
   that has a player but no team, 40 cards per request, using player + year + set (no photos needed).
   It stops after about 5 minutes; just click Run again and it carries on where it left off. */
function fillTeams() {
  if (aiProvider() === 'gemini') throw new Error('Fill in missing teams only works with Anthropic (Claude) for now.');
  const key = PROPS.getProperty('ANTHROPIC_API_KEY');
  if (!key) throw new Error('Add ANTHROPIC_API_KEY in Project Settings → Script Properties first');
  const start = Date.now();
  let inv = inventory();
  let tc = inv.low.indexOf('team');
  if (tc < 0) { tc = inv.width; inv.sheet.getRange(1, tc + 1).setValue('Team'); inv = inventory(); }
  const col = n => inv.low.indexOf(n);
  const pc = col('player'), yc = col('year'), sc = col('set'), bc = col('bin');
  if (pc < 0) throw new Error('Row 1 needs a "Player" column');
  const last = inv.sheet.getLastRow();
  if (last < 2) { Logger.log('No cards yet.'); return; }
  const rows = inv.sheet.getRange(2, 1, last - 1, inv.width).getDisplayValues();
  const todo = [];
  rows.forEach((r, i) => { if (String(r[pc]).trim() && !String(r[tc]).trim() && !/misc|ebay/i.test(bc >= 0 ? r[bc] : ''))
    todo.push({ row: i + 2, text: [r[yc] || '', r[sc] || '', r[pc]].map(s => String(s).trim()).filter(Boolean).join(' · ') }); });
  Logger.log(todo.length + ' cards without a team.');
  let filled = 0, unsure = 0;
  for (let i = 0; i < todo.length; i += 40) {
    if (Date.now() - start > 5 * 60 * 1000) { Logger.log('Paused to stay under Google\'s time limit. Run it again to continue.'); try { SpreadsheetApp.getActiveSpreadsheet().toast('Paused for Google\'s time limit — run Fill in missing teams again to finish.', '📷 Teams', 10); } catch (e) {} break; }
    const chunk = todo.slice(i, i + 40);
    const list = chunk.map((c, j) => (j + 1) + '. ' + c.text).join('\n');
    const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({
        model: MODEL, max_tokens: 2000,
        tools: [{ name: 'record_teams', description: 'Record the team for each numbered card.',
          input_schema: { type: 'object', properties: { teams: { type: 'array', items: { type: 'object',
            properties: { n: { type: 'integer' }, team: { type: 'string' } }, required: ['n', 'team'] } } }, required: ['teams'] } }],
        tool_choice: { type: 'tool', name: 'record_teams' },
        messages: [{ role: 'user', content: 'Each line is a trading card: year · set · player. For each, give the team the player is shown with on that card, ' +
          'using the year and set to pick the right team if he was traded (the team he played for that season). Use the full team name, e.g. "Montreal Canadiens". ' +
          'Leave team empty if you are not sure, or if it is a multi-player or non-sport card. Call record_teams with every number.\n\n' + list }]
      })
    });
    const body = JSON.parse(res.getContentText() || '{}');
    if (res.getResponseCode() !== 200) throw new Error('Claude API: ' + (body.error && body.error.message || res.getResponseCode()));
    const use = (body.content || []).find(c => c.type === 'tool_use');
    const got = (use && use.input && use.input.teams) || [];
    const lock = LockService.getScriptLock(); lock.waitLock(15000);
    try {
      got.forEach(t => {
        const c = chunk[(t.n || 0) - 1], team = String(t.team || '').trim();
        if (!c) return;
        if (!team) { unsure++; return; }
        const cell = inv.sheet.getRange(c.row, tc + 1), now = inv.sheet.getRange(c.row, pc + 1).getDisplayValue().trim();
        if (now && c.text.endsWith(now) && !cell.getDisplayValue().trim()) { cell.setValue(team); filled++; }   // skip if the row moved
      });
    } finally { lock.releaseLock(); }
  }
  const msg = 'Filled in ' + filled + ' teams. ' + (unsure ? unsure + ' left blank (not sure). ' : '') + 'Check a few in the sheet; fix any that look wrong.';
  Logger.log(msg);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, '📷 Teams', 8); } catch (e) {}
}

// Lays out a blank inventory tab: the column headers, then widths, colours and a frozen header row. Safe to run again:
// it never touches a tab that already has headers. (setup runs it for you; it's also in the 📷 Scanner menu.)
const INV_HEAD = ['Bin', 'Year', 'Set', 'Player', 'Card #', 'Team', 'Qty', 'Price', 'Notes', 'Photo'];
function setupSheet() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sh.getLastRow() > 0 && String(sh.getRange(1, 1).getValue()).trim()) {
    try { SpreadsheetApp.getActiveSpreadsheet().toast('This tab already has headers in row 1, so nothing was changed.', '📷 Scanner', 8); } catch (e) {}
    return false;
  }
  if (/^sheet ?1$/i.test(sh.getName())) sh.setName('Inventory');
  sh.getRange(1, 1, 1, INV_HEAD.length).setValues([INV_HEAD]).setFontWeight('bold').setBackground('#0e1530').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  [110, 70, 190, 170, 80, 170, 50, 70, 220, 220].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), INV_HEAD.length).setNumberFormat('@');   // keeps "US285", "0123", "2023-24" exactly as typed
  try { SpreadsheetApp.getActiveSpreadsheet().toast('Your inventory tab is ready. Add cards with the scanner app.', '📷 Scanner', 8); } catch (e) {}
  return true;
}

/* ---------------- add ---------------- */
const MAX_PHOTOS = 4;

   // per card, kept in the Photo column separated by spaces
function addCard(input, photos) {
  photos = photos || [];
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const card = normalize(input);
    const inv = inventory();
    if (inv.low.indexOf('bin') < 0) return { ok: false, error: 'Row 1 needs a "Bin" column' };
    if (!card.bin) return { ok: false, error: 'Pick a bin' };

    // Make sure there's a Photo column if a photo came with the card
    let photoCol = inv.low.indexOf('photo');
    if (photos.length && photoCol < 0) {
      photoCol = inv.width;
      inv.sheet.getRange(1, photoCol + 1).setValue('Photo');
      inv.width++; inv.head.push('Photo'); inv.low.push('photo');
    }

    // Make sure there's a Team column if the card has a team
    let teamCol = inv.low.indexOf('team');
    if (card.team && teamCol < 0) {
      teamCol = inv.width;
      inv.sheet.getRange(1, teamCol + 1).setValue('Team');
      inv.width++; inv.head.push('Team'); inv.low.push('team');
    }

    // Highlight video link (from the card's QR code): add a Video column the first time
    let videoCol = inv.low.indexOf('video');
    const video = /^https?:\/\/\S+$/i.test(String(card.video || '').trim()) ? String(card.video).trim() : '';
    if (video && videoCol < 0) {
      videoCol = inv.width;
      inv.sheet.getRange(1, videoCol + 1).setValue('Video');
      inv.width++; inv.head.push('Video'); inv.low.push('video');
    }
    card.video = video;
    // AI grade check summary (scanner app): a private "Grade check" column, added the first time
    const grade = String(card['grade check'] || '').trim().slice(0, 500);
    if (grade && inv.low.indexOf('grade check') < 0) {
      inv.sheet.getRange(1, inv.width + 1).setValue('Grade check');
      inv.width++; inv.head.push('Grade check'); inv.low.push('grade check');
    }
    card['grade check'] = grade;

    const qtyCol = qtyIndex(inv.low);
    const addQty = parseInt(card.qty || card.quantity || '1', 10) || 1;
    const hit = qtyCol >= 0 ? findRow(inv, card) : null;

    if (hit) {
      const now = (parseInt(hit.values[qtyCol], 10) || 0) + addQty;
      inv.sheet.getRange(hit.row, qtyCol + 1).setNumberFormat('@').setValue(String(now));
      if (card.team && teamCol >= 0 && !String(hit.values[teamCol] || '').trim()) inv.sheet.getRange(hit.row, teamCol + 1).setValue(card.team);   // fill in a missing team
      if (video && videoCol >= 0 && !String(hit.values[videoCol] || '').trim()) inv.sheet.getRange(hit.row, videoCol + 1).setValue(video);   // fill in a missing video
      const gc = inv.low.indexOf('grade check');
      if (grade && gc >= 0) inv.sheet.getRange(hit.row, gc + 1).setNumberFormat('@').setValue(grade);           // newest grade check wins
      // Same card scanned again: add its photos, up to MAX_PHOTOS in total
      const have = photoCol >= 0 ? String(hit.values[photoCol] || '').split(/\s+/).filter(Boolean) : [];
      const room = Math.max(0, MAX_PHOTOS - have.length);
      if (photos.length && photoCol >= 0 && room) {
        const added = photos.slice(0, room).map(p => savePhoto(p, card)).filter(Boolean);
        if (added.length) inv.sheet.getRange(hit.row, photoCol + 1).setValue(have.concat(added).join(' '));
      }
      return { ok: true, merged: true, qty: now, row: hit.row };
    }

    // Date added (for "Just added" on the site); the column is created the first time
    let addedCol = inv.low.indexOf('added');
    if (addedCol < 0) {
      addedCol = inv.width;
      inv.sheet.getRange(1, addedCol + 1).setValue('Added');
      inv.width++; inv.head.push('Added'); inv.low.push('added');
    }
    const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');   // with the time, so "Just added" knows which came last
    const photoUrl = photos.map(p => savePhoto(p, card)).filter(Boolean).join(' ');
    const row = inv.low.map((h, i) => i === qtyCol ? String(addQty) : i === photoCol ? photoUrl : i === addedCol ? today : (card[h] || ''));
    const at = inv.sheet.getLastRow() + 1;
    const range = inv.sheet.getRange(at, 1, 1, inv.width);
    range.setNumberFormat('@');          // keep "US285", "0123" etc. exactly as typed
    range.setValues([row]);
    return { ok: true, merged: false, row: at };
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- edit a card from the app (fields and photos) ---------------- */
// match = the card's current Bin/Year/Set/Player/Card #; changes = new values by column name;
// photos = the new photo list in order: { keep: url } for photos already on the card, { data: jpeg } for new ones.
const EDITABLE = ['bin', 'year', 'set', 'player', 'card #', 'team', 'price', 'qty', 'notes', 'video', 'grade check'];

function updateCard(match, changes, photos) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const inv = inventory();
    const hit = findRow(inv, normalize(match));
    if (!hit) return { ok: false, error: 'Card not found. The sheet may have changed; reload and try again.' };
    const ch = normalize(changes);
    const col = name => {
      let i = name === 'qty' ? qtyIndex(inv.low) : inv.low.indexOf(name);
      if (i < 0 && ['team', 'video', 'price', 'notes', 'photo', 'qty', 'grade check'].includes(name)) {   // add the column the first time it's needed
        const label = name === 'qty' ? 'Qty' : name === 'grade check' ? 'Grade check' : name.charAt(0).toUpperCase() + name.slice(1);
        i = inv.width; inv.sheet.getRange(1, i + 1).setValue(label);
        inv.width++; inv.head.push(label); inv.low.push(name);
      }
      return i;
    };
    const after = {}; inv.low.forEach((h, i) => after[h] = hit.values[i] || '');
    let failed = 0;
    EDITABLE.forEach(k => {
      if (!(k in ch)) return;
      let v = String(ch[k]).trim();
      if (k === 'bin' && !v) return;                                     // a card always needs a bin
      if (k === 'qty') v = String(Math.max(0, parseInt(v, 10) || 0));
      if (k === 'video' && v && !/^https?:\/\/\S+$/i.test(v)) return;
      if (v === String(after[k] ?? '').trim()) return;
      if (!v && (k === 'team' || k === 'video' || k === 'price' || k === 'notes' || k === 'grade check') && inv.low.indexOf(k) < 0) return;
      const i = col(k); if (i < 0) return;
      inv.sheet.getRange(hit.row, i + 1).setNumberFormat('@').setValue(v);
      after[inv.low[i]] = v;
    });
    if (Array.isArray(photos)) {
      const had = String(after.photo || '').split(/\s+/).filter(Boolean);
      const named = Object.assign({}, after);
      const list = photos.slice(0, MAX_PHOTOS).map(p => {
        if (p && p.keep) return had.includes(p.keep) ? p.keep : '';      // only photos that were already on this card
        if (p && p.data) { const u = savePhoto(p.data, named); if (!u) failed++; return u; }
        return '';
      }).filter(Boolean);
      if (list.join(' ') !== had.join(' ')) {
        const i = col('photo');
        inv.sheet.getRange(hit.row, i + 1).setValue(list.join(' '));
        after.photo = list.join(' ');
      }
    }
    const card = {}; inv.head.forEach((h, i) => card[h] = after[inv.low[i]] ?? '');
    return { ok: true, card, failed };
  } finally {
    lock.releaseLock();
  }
}

// Remove a card's row completely (not a sale: nothing goes in the sales log). Refused while the card is on hold.
function deleteCard(match) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const inv = inventory();
    const hit = findRow(inv, normalize(match));
    if (!hit) return { ok: false, error: 'Card not found. The sheet may have changed; reload and try again.' };
    const hc = heldIndex(inv.low);
    if (hc >= 0 && (parseInt(hit.values[hc], 10) || 0) > 0) return { ok: false, error: 'This card is on hold for a buyer request. Cancel or finish that request first.' };
    inv.sheet.deleteRow(hit.row);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// The full photo, so the app can rotate it (a phone can't edit a Drive image directly). Only photos in your photo folder.
function photoData(url) {
  const id = (url.match(/[?&]id=([\w-]+)/) || url.match(/\/d\/([\w-]+)/) || [])[1];
  if (!id) return { ok: false, error: 'Not a Drive photo' };
  const file = DriveApp.getFileById(id), folder = photoFolder().getId();
  let mine = false; const ps = file.getParents(); while (ps.hasNext()) if (ps.next().getId() === folder) mine = true;
  if (!mine) return { ok: false, error: 'That photo isn\'t in your card photo folder' };
  const blob = file.getBlob();
  return { ok: true, data: 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/* ---------------- sold ---------------- */
function sold(input, qty, price) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const inv = inventory();
    const card = normalize(input);
    const qtyCol = qtyIndex(inv.low);
    if (qtyCol < 0) return { ok: false, error: 'Row 1 needs a "Qty" column to track sales' };
    const hit = findRow(inv, card);
    if (!hit) return { ok: false, error: 'Card not found — it may have been changed in the sheet' };

    const have = parseInt(hit.values[qtyCol], 10);
    const current = isNaN(have) ? 1 : have;
    if (current <= 0) return { ok: false, error: 'That card is already sold out' };
    const n = Math.min(Math.max(1, parseInt(qty, 10) || 1), current);
    const left = current - n;
    inv.sheet.getRange(hit.row, qtyCol + 1).setNumberFormat('@').setValue(String(left));
    const hc = heldIndex(inv.low);
    if (hc >= 0 && (parseInt(hit.values[hc], 10) || 0) > left) inv.sheet.getRange(hit.row, hc + 1).setNumberFormat('@').setValue(left ? String(left) : '');

    let each = parseFloat(price);
    if (isNaN(each)) { const f = flatPrice(card.bin); each = f == null ? 0 : f; }
    const val = k => hit.values[inv.low.indexOf(k)] || card[k] || '';
    salesSheet().appendRow([new Date(), val('bin'), val('year'), val('set'), val('player'), val('card #'), n, each, n * each]);

    return { ok: true, left: left, today: todayTotals() };
  } finally {
    lock.releaseLock();
  }
}

function salesSheet() {
  const id = PROPS.getProperty('SALES_SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id).getSheets()[0]; } catch (e) {} }
  const ss = SpreadsheetApp.create('Card Sales (private)');
  const sh = ss.getSheets()[0];
  sh.appendRow(['Date', 'Bin', 'Year', 'Set', 'Player', 'Card #', 'Qty', 'Price each', 'Total']);
  sh.setFrozenRows(1);
  PROPS.setProperty('SALES_SHEET_ID', ss.getId());
  return sh;
}

function todayTotals() {
  const sh = salesSheet(), last = sh.getLastRow();
  if (last < 2) return { cards: 0, total: 0 };
  const tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const rows = sh.getRange(2, 1, last - 1, 9).getValues();
  let cards = 0, total = 0;
  rows.forEach(r => {
    if (r[0] instanceof Date && Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') === today) {
      cards += Number(r[6]) || 0; total += Number(r[8]) || 0;
    }
  });
  return { cards, total: Math.round(total * 100) / 100 };
}

/* ---------------- photos ---------------- */
function photoFolder() {
  const id = PROPS.getProperty('PHOTO_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder('Card Inventory Photos');
  try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  PROPS.setProperty('PHOTO_FOLDER_ID', f.getId());
  return f;
}

function savePhoto(dataUrl, card) {
  try {
    const b64 = String(dataUrl).replace(/^data:image\/\w+;base64,/, '');
    const name = [card.bin, card.year, card.player, card['card #']].filter(Boolean).join(' ').replace(/[^\w $#.-]/g, '').slice(0, 80) || 'card';
    const file = photoFolder().createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', name + '.jpg'));
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w600';
  } catch (e) {
    return '';   // a failed photo never blocks adding the card
  }
}

// Text typed by strangers must never become a formula in your sheet.
const safeText = (v, max) => {
  const t = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max);
  return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
};

/* ---------------- identify with Claude ---------------- */
/* ---------------- flatbed: AI finds each card and matches the backs ----------------
   Gets a fronts scan (and optionally a backs scan) and returns a box for every card on the fronts scan,
   plus the box of the same card's back. Optional Script Property CUT_MODEL picks a different model. */
/* ---------------- AI grade check (an estimate for YOUR decisions, never a grade for listings) ----------------
   The app measures centering itself (code); this reads corners, edges and surface from the photos plus close-ups of
   each corner. Optional Script Property GRADE_MODEL picks the model (default: a stronger one than card identify). */
function gradeCheck(d) {
  const key = PROPS.getProperty('ANTHROPIC_API_KEY');
  if (!key) return { ok: false, error: 'Add ANTHROPIC_API_KEY in Project Settings > Script Properties' };
  const strip = s => String(s || '').replace(/^data:image\/\w+;base64,/, '');
  if (!d.front) return { ok: false, error: 'No front photo' };
  const content = [{ type: 'text', text: 'FRONT of the card:' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: strip(d.front) } }];
  if (d.back) content.push({ type: 'text', text: 'BACK of the card:' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: strip(d.back) } });
  (Array.isArray(d.corners) ? d.corners.slice(0, 8) : []).forEach(c => { if (c && c.data) content.push({ type: 'text', text: 'Close-up: ' + safeText(c.label, 40) + ' corner' },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: strip(c.data) } }); });
  const cen = d.centering || {};
  content.push({ type: 'text', text:
    'You are helping a card seller decide whether a raw sports card is worth sending to PSA. Look closely at the photos and close-ups.\n' +
    'Centering was MEASURED from the borders by code (trust these over your eye): front ' + (cen.front || 'not measurable') + ', back ' + (cen.back || 'not measurable') + '.\n' +
    'PSA centering limits: 10 = 55/45 front & 75/25 back; 9 = 60/40 & 90/10; 8 = 65/35; 7 = 70/30; 6 = 80/20. A grade range must respect them.\n' +
    'Judge corners (sharp / slight wear / worn / damaged), edges (whitening, chipping, rough cuts) and surface (scratches, print lines, dimples, ' +
    'stains, creases). Be conservative: flat photos hide many surface flaws, so say so instead of assuming the surface is clean, and never give 10 ' +
    'unless every corner and edge looks perfect. If the card is in a toploader, slab or other holder (a penny sleeve is OK), set in_holder = true: ' +
    'it hides edges and corners. Estimate a PSA range (grade_low to grade_high, at most 2 apart) and how confident you are.' });
  const tool = { name: 'record_condition', description: 'Record the card\'s condition and estimated PSA range.',
        input_schema: { type: 'object', properties: {
          in_holder: { type: 'boolean' },
          photo_quality: { type: 'string', enum: ['good', 'fair', 'poor'] }, photo_note: { type: 'string' },
          corners: { type: 'array', items: { type: 'object', properties: { where: { type: 'string' }, condition: { type: 'string', enum: ['sharp', 'slight wear', 'worn', 'damaged', 'can\'t tell'] }, note: { type: 'string' } }, required: ['where', 'condition'] } },
          edges: { type: 'string' }, surface: { type: 'string' },
          grade_low: { type: 'integer', minimum: 1, maximum: 10 }, grade_high: { type: 'integer', minimum: 1, maximum: 10 },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] }, summary: { type: 'string' } },
          required: ['in_holder', 'photo_quality', 'corners', 'edges', 'surface', 'grade_low', 'grade_high', 'confidence', 'summary'] } };
  // Some models won't be forced to use a tool: then ask nicely (tool_choice auto) and accept a JSON answer in text too.
  const ask = forced => {
    const r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify(Object.assign({ model: PROPS.getProperty('GRADE_MODEL') || 'claude-sonnet-5-5', max_tokens: 3000, tools: [tool],
        messages: [{ role: 'user', content: forced ? content : content.concat([{ type: 'text', text: 'Answer by calling the record_condition tool.' }]) }] },
        forced ? { tool_choice: { type: 'tool', name: 'record_condition' } } : {}))
    });
    return { code: r.getResponseCode(), body: JSON.parse(r.getContentText() || '{}') };
  };
  const cache = CacheService.getScriptCache(), ck = 'noForce_' + (PROPS.getProperty('GRADE_MODEL') || 'claude-sonnet-5-5');
  let out = cache.get(ck) ? ask(false) : ask(true);
  if (out.code === 400 && /tool_choice/i.test(String(out.body.error && out.body.error.message))) { cache.put(ck, '1', 21600); out = ask(false); }
  const body = out.body;
  if (out.code !== 200) return { ok: false, error: 'Claude API: ' + (body.error && body.error.message || out.code) };
  const use = (body.content || []).find(c => c.type === 'tool_use');
  let g = (use && use.input) || null;
  if (!g) { const t = (body.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n'), m = t.match(/\{[\s\S]*\}/);
    try { g = m ? JSON.parse(m[0]) : null; } catch (e) { g = null; } }
  if (!g) return { ok: false, error: 'The AI didn\'t return a grade. Try again.' };
  let lo = Math.max(1, Math.min(10, parseInt(g.grade_low, 10) || 1)), hi = Math.max(lo, Math.min(10, parseInt(g.grade_high, 10) || lo));
  return { ok: true, grade: { inHolder: !!g.in_holder, photoQuality: g.photo_quality || '', photoNote: safeText(g.photo_note, 200),
    corners: (g.corners || []).slice(0, 8).map(c => ({ where: safeText(c.where, 40), condition: safeText(c.condition, 20), note: safeText(c.note, 120) })),
    edges: safeText(g.edges, 300), surface: safeText(g.surface, 300), low: lo, high: hi, confidence: g.confidence || 'low', summary: safeText(g.summary, 400),
    model: modelName(body.model || PROPS.getProperty('GRADE_MODEL') || 'claude-sonnet-5-5') } };
}

// "claude-sonnet-5-5" → "Claude Sonnet 5.5" (for showing which AI did the grade check)
function modelName(id) {
  const parts = String(id).replace(/-\d{8}$/, '').split('-'), words = [], nums = [];
  parts.forEach(p => /^\d+$/.test(p) ? nums.push(p) : words.push(p.charAt(0).toUpperCase() + p.slice(1)));
  return (words.join(' ') + (nums.length ? ' ' + nums.join('.') : '')).trim();
}

function cutCards(d) {
  const key = PROPS.getProperty('ANTHROPIC_API_KEY');
  if (!key) return { ok: false, error: 'Add ANTHROPIC_API_KEY in Project Settings > Script Properties' };
  const strip = s => String(s || '').replace(/^data:image\/\w+;base64,/, '');
  if (!d.fronts) return { ok: false, error: 'No scan' };
  const fw = Math.round(+d.fw || 0), fh = Math.round(+d.fh || 0), bw = Math.round(+d.bw || 0), bh = Math.round(+d.bh || 0);
  const hasBacks = !!d.backs && bw > 0 && bh > 0;
  const content = [
    { type: 'text', text: 'Image 1: flatbed scan of the FRONTS, ' + fw + ' x ' + fh + ' pixels.' },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: strip(d.fronts) } }
  ];
  if (hasBacks) content.push(
    { type: 'text', text: 'Image 2: the same cards flipped over (BACKS), ' + bw + ' x ' + bh + ' pixels.' },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: strip(d.backs) } });
  content.push({ type: 'text', text:
    'Find every trading card in image 1. A card may be in a penny sleeve or a toploader: box the whole card including its holder. ' +
    'For each card give front = [x0, y0, x1, y1], a tight box around it in image 1 pixel coordinates (x to the right, y down, origin top-left). ' +
    (hasBacks ? 'Then find that same card\'s back in image 2 and give back = [x0, y0, x1, y1] in image 2 pixel coordinates. ' +
      'Match by what is printed (player name, card number, set) on both sides, and by position: each card was usually flipped over where it lay, ' +
      'or the whole group was flipped left to right (mirrored). Every back is used at most once; use [] if you cannot find it. ' : 'Use back = []. ') +
    'label = the player name if readable, else "". List cards top row first, left to right. Do not invent cards; ignore anything that is not a card.' });
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({
      model: PROPS.getProperty('CUT_MODEL') || MODEL, max_tokens: 2000,
      tools: [{ name: 'record_cards', description: 'Record each card\'s front box and matching back box.',
        input_schema: { type: 'object', properties: { cards: { type: 'array', items: { type: 'object',
          properties: { front: { type: 'array', items: { type: 'number' } }, back: { type: 'array', items: { type: 'number' } }, label: { type: 'string' } },
          required: ['front', 'back', 'label'] } } }, required: ['cards'] } }],
      tool_choice: { type: 'tool', name: 'record_cards' },
      messages: [{ role: 'user', content: content }]
    })
  });
  const body = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200) return { ok: false, error: 'Claude API: ' + (body.error && body.error.message || res.getResponseCode()) };
  const use = (body.content || []).find(c => c.type === 'tool_use');
  const box = (b, w, h) => Array.isArray(b) && b.length === 4 && b.every(n => isFinite(n))
    ? [Math.max(0, Math.min(w, b[0])), Math.max(0, Math.min(h, b[1])), Math.max(0, Math.min(w, b[2])), Math.max(0, Math.min(h, b[3]))] : null;
  const cards = ((use && use.input && use.input.cards) || []).slice(0, 24).map(c => ({
    front: box(c.front, fw, fh), back: hasBacks ? box(c.back, bw, bh) : null, label: String(c.label || '').slice(0, 80)
  })).filter(c => c.front && c.front[2] - c.front[0] > fw * 0.04 && c.front[3] - c.front[1] > fh * 0.04);
  return { ok: true, cards: cards };
}

function identify(images) {
  if (aiProvider() === 'gemini') return identifyGemini(images);
  const key = PROPS.getProperty('ANTHROPIC_API_KEY');
  if (!key) return { ok: false, error: 'Add ANTHROPIC_API_KEY in Project Settings > Script Properties' };
  if (!images.length) return { ok: false, error: 'No photo' };

  const content = images.slice(0, 2).map(img => ({
    type: 'image',
    source: { type: 'base64', media_type: 'image/jpeg', data: String(img).replace(/^data:image\/\w+;base64,/, '') }
  }));
  content.push({ type: 'text', text:
    'These photos show one trading card (front and/or back, or a graded slab). Identify it and call record_card. ' +
    'year = the card\'s release/season year as printed on the card or slab label (copyright year on the back), not a stat year. ' +
    'set = brand and product, e.g. "Topps Chrome Update", "Panini Prizm", "Bowman Chrome Prospects". ' +
    'card_number = exactly as printed, e.g. "US285", "BCP-12", "257". ' +
    'team = the team the player is shown with on this card, full name, e.g. "Montreal Canadiens", "Toronto Maple Leafs" (empty for multi-team or non-sport cards). ' +
    'notes = short extras only if visible: RC, parallel/refractor color, serial number like /99, autograph, relic, or grade like "PSA 9". ' +
    'Leave a field empty rather than guessing. confidence = high only if player, set and card number are all clearly readable; otherwise medium or low.' });

  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      model: MODEL,
      max_tokens: 400,
      tools: [{
        name: 'record_card',
        description: 'Record the identified card.',
        input_schema: {
          type: 'object',
          properties: {
            year: { type: 'string' }, set: { type: 'string' }, player: { type: 'string' },
            team: { type: 'string' }, card_number: { type: 'string' }, notes: { type: 'string' },
            confidence: { type: 'string', enum: ['high', 'medium', 'low'] }
          },
          required: ['year', 'set', 'player', 'team', 'card_number', 'notes', 'confidence']
        }
      }],
      tool_choice: { type: 'tool', name: 'record_card' },
      messages: [{ role: 'user', content: content }]
    })
  });

  const body = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200) {
    const msg = body.error && body.error.message || ('HTTP ' + res.getResponseCode());
    return { ok: false, error: 'Claude API: ' + msg };
  }
  const use = (body.content || []).find(c => c.type === 'tool_use');
  if (!use) return { ok: false, error: 'No answer from Claude' };
  const c = use.input || {};
  return { ok: true, card: {
    'Year': c.year || '', 'Set': c.set || '', 'Player': c.player || '', 'Team': c.team || '',
    'Card #': c.card_number || '', 'Notes': c.notes || ''
  }, confidence: c.confidence || '' };
}

// A bin has one fixed price only if its name has a single $ amount and no range:
// "A1 - $5" yes; "$20+", "H2 - $100 & Up", "H1 - $20 - $100" no.
const flatPrice = (b => { const s = String(b || '').split(/\s*[›>|]\s*/).pop(), all = s.match(/\$\s*\d+(?:\.\d+)?/g) || []; if (all.length !== 1 || /\+|&|\bup\b|\bplus\b|\bor more\b|\bover\b|\bunder\b/i.test(s)) return null; return parseFloat(all[0].replace(/[^\d.]/g, '')); });

/* ---------------- eBay price (current Buy It Now listings) ---------------- */
// eBay only lets approved partners read SOLD prices, so this uses the public
// Browse API: the median asking price of current fixed-price listings.
function ebayToken() {
  const cache = CacheService.getScriptCache(), hit = cache.get('EBAY_TOKEN');
  if (hit) return hit;
  const id = PROPS.getProperty('EBAY_CLIENT_ID'), secret = PROPS.getProperty('EBAY_CLIENT_SECRET');
  if (!id || !secret) throw new Error('Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET in Script Properties');
  const res = UrlFetchApp.fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'post', muteHttpExceptions: true,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(id + ':' + secret) },
    payload: { grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }
  });
  const body = JSON.parse(res.getContentText() || '{}');
  if (!body.access_token) throw new Error('eBay sign-in failed: ' + (body.error_description || body.error || res.getResponseCode()));
  cache.put('EBAY_TOKEN', body.access_token, Math.min(6600, (body.expires_in || 7200) - 300));
  return body.access_token;
}

function ebayPrice(query, graded) {
  query = String(query).replace(/\s+/g, ' ').trim();
  if (!query) return { ok: false, error: 'Nothing to search for' };
  const url = 'https://api.ebay.com/buy/browse/v1/item_summary/search?limit=100&q=' + encodeURIComponent(query) +
    '&filter=' + encodeURIComponent('buyingOptions:{FIXED_PRICE},priceCurrency:USD');
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ebayToken(), 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' } });
  if (res.getResponseCode() === 401) { CacheService.getScriptCache().remove('EBAY_TOKEN'); return { ok: false, error: 'eBay sign-in expired, try again' }; }
  const body = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200) return { ok: false, error: 'eBay: ' + ((body.errors && body.errors[0] && body.errors[0].message) || res.getResponseCode()) };

  const skip = graded ? /\b(lot|lots|set of|you pick|pick your|choose)\b/i
                      : /\b(lot|lots|set of|you pick|pick your|choose|psa|bgs|sgc|cgc|beckett|graded|slab)\b/i;
  const prices = (body.itemSummaries || [])
    .filter(it => it.price && it.price.currency === 'USD' && !skip.test(it.title || ''))
    .map(it => parseFloat(it.price.value)).filter(p => p > 0).sort((a, b) => a - b);
  if (!prices.length) return { ok: true, count: 0 };
  const pct = q => { const i = (prices.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return prices[lo] + (prices[hi] - prices[lo]) * (i - lo); };
  const r = n => Math.round(n * 100) / 100;
  return { ok: true, count: prices.length, median: r(pct(0.5)), low: r(pct(0.25)), high: r(pct(0.75)) };
}

// The app's Sell / Edit list and bin names. Read through this script, so your sheet can stay private.
function listCards() {
  const inv = inventory(), last = inv.sheet.getLastRow();
  const rows = last > 1 ? inv.sheet.getRange(2, 1, last - 1, inv.width).getDisplayValues() : [];
  return { ok: true, head: inv.head, rows: rows.filter(r => r.some(v => String(v).trim())) };
}

/* ---------------- Google Gemini (UNTESTED) ----------------
   Script Properties: AI_PROVIDER = gemini, GEMINI_API_KEY = your key (aistudio.google.com), GEMINI_MODEL optional.
   Only card reading (identify) uses Gemini. Flatbed cutting, grade check and Fill in missing teams need Anthropic. */
function aiProvider() { return String(PROPS.getProperty('AI_PROVIDER') || 'anthropic').trim().toLowerCase(); }
const GEMINI_MODEL_DEFAULT = 'gemini-3.6-flash';
function identifyGemini(images) {
  const key = PROPS.getProperty('GEMINI_API_KEY');
  if (!key) return { ok: false, error: 'Add GEMINI_API_KEY in Project Settings > Script Properties (AI_PROVIDER is gemini)' };
  if (!images.length) return { ok: false, error: 'No photo' };
  const parts = images.slice(0, 2).map(img => ({ inline_data: { mime_type: 'image/jpeg', data: String(img).replace(/^data:image\/\w+;base64,/, '') } }));
  parts.push({ text:
    'These photos show one trading card (front and/or back, or a graded slab). Identify it and answer with JSON only. ' +
    'year = the card\'s release/season year as printed on the card or slab label (copyright year on the back), not a stat year. ' +
    'set = brand and product, e.g. "Topps Chrome Update", "Panini Prizm", "Bowman Chrome Prospects". ' +
    'card_number = exactly as printed, e.g. "US285", "BCP-12", "257". ' +
    'team = the team the player is shown with on this card, full name, e.g. "Montreal Canadiens" (empty for multi-team or non-sport cards). ' +
    'notes = short extras only if visible: RC, parallel/refractor color, serial number like /99, autograph, relic, or grade like "PSA 9". ' +
    'Leave a field empty rather than guessing. confidence = high only if player, set and card number are all clearly readable; otherwise medium or low.' });
  const str = { type: 'STRING' };
  const model = String(PROPS.getProperty('GEMINI_MODEL') || GEMINI_MODEL_DEFAULT).trim();
  const res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ role: 'user', parts: parts }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: { type: 'OBJECT',
        properties: { year: str, set: str, player: str, team: str, card_number: str, notes: str, confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] } },
        required: ['year', 'set', 'player', 'team', 'card_number', 'notes', 'confidence'] } }
    })
  });
  let body = {}; try { body = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
  if (res.getResponseCode() !== 200) return { ok: false, error: 'Gemini API: ' + (body.error && body.error.message || ('HTTP ' + res.getResponseCode())) };
  const cand = (body.candidates || [])[0], text = cand && cand.content ? (cand.content.parts || []).filter(p => !p.thought).map(p => p.text || '').join('') : '';
  let c; try { c = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { return { ok: false, error: 'No answer from Gemini' + (cand && cand.finishReason ? ' (' + cand.finishReason + ')' : '') }; }
  return { ok: true, card: {
    'Year': c.year || '', 'Set': c.set || '', 'Player': c.player || '', 'Team': c.team || '',
    'Card #': c.card_number || '', 'Notes': c.notes || ''
  }, confidence: c.confidence || '' };
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
