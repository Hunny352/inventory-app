/**
 * Inventory Tracker — Google Sheet backend
 * ------------------------------------------------------------
 * Paste this whole file into: your Google Sheet → Extensions → Apps Script
 * (replace everything in Code.gs), then follow the README "Google Sheet" steps.
 *
 * Data lives in tabs of this Sheet: Locations, Vendors, Items, BOM,
 * Transactions, Settings (+ a Stock Report tab the app can refresh).
 * Who can use the app = who this Sheet is shared with (Editor).
 */

// The app page is loaded from GitHub so updates arrive automatically.
var APP_URL = 'https://hunny352.github.io/inventory-app/index.html';

// For a standalone script: the ID of your Google Sheet (from its URL /d/<ID>/edit).
// Leave empty if this script was opened from the Sheet (Extensions → Apps Script).
var SHEET_ID = '';

var TABLES = {
  locations:    { tab: 'Locations',    cols: ['id','name','created_at'] },
  vendors:      { tab: 'Vendors',      cols: ['id','name','contact','phone','email','lead_days','notes','created_at'] },
  items:        { tab: 'Items',        cols: ['id','sku','name','category','type','unit','vendor_id','unit_cost','sell_price','reorder_level','reorder_qty','active','created_at'] },
  bom:          { tab: 'BOM',          cols: ['id','finished_item_id','material_item_id','qty_per_unit','created_at'] },
  transactions: { tab: 'Transactions', cols: ['id','tx_date','type','item_id','location_id','to_location_id','qty','unit_price','unit_cost','discount','party','ref','reason','notes','batch_id','created_by','created_at'] }
};
var NUM_COLS = ['id','lead_days','vendor_id','unit_cost','sell_price','reorder_level','reorder_qty','finished_item_id','material_item_id','qty_per_unit','item_id','location_id','to_location_id','qty','unit_price','discount'];
var BOOL_COLS = ['active'];
var UNIQUE = { items: 'sku', locations: 'name', vendors: 'name' };
var TX_TYPES = ['purchase','sale','adjustment','transfer','production','consume'];

// ---------------------------------------------------------------- web app
function doGet() {
  ensureSetup_();
  var cache = CacheService.getScriptCache();
  var html = cache.get('app_html');
  if (!html) {
    var res = UrlFetchApp.fetch(APP_URL + '?v=' + Date.now(), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) {
      return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">Could not load the app from GitHub (HTTP ' +
        res.getResponseCode() + '). Check APP_URL in Code.gs.</p>');
    }
    html = res.getContentText();
    try { cache.put('app_html', html, 600); } catch (e) {}   // refresh from GitHub every 10 min
  }
  return HtmlService.createHtmlOutput(html)
    .setTitle(getSetting_('Business name') + ' · Inventory')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Run once from the Apps Script editor (select "setup" → Run) to create the tabs.
function setup() {
  ensureSetup_();
  teamPin_();
  var sh1 = ss_().getSheetByName('Sheet1');
  if (sh1 && sh1.getLastRow() === 0 && ss_().getSheets().length > 1) ss_().deleteSheet(sh1);   // remove the empty default tab
  Logger.log('Inventory tabs are ready in "' + ss_().getName() + '". Now Deploy → New deployment → Web app.');
}

// ---------------------------------------------------------------- API (called by the app)
function api(req) {
  req = req || {};
  if (req.op === 'load') return load_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    switch (req.op) {
      case 'insert': return insert_(req.table, req.rows || []);
      case 'update': update_(req.table, req.id, req.patch || {}); return true;
      case 'remove': remove_(req.table, req.ids || []); return true;
      case 'report': writeReport_(req.rows || []); return true;
      default: throw new Error('Unknown operation');
    }
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- JSON API for the GitHub app
// Deploy a SECOND web app: Execute as = Me, Who has access = Anyone. The GitHub page calls it
// with the team PIN (Settings tab → "Team PIN"). Works in any browser, no Google login needed.
var CURRENT_USER = '';
function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkPin_(body.pin);
    CURRENT_USER = String(body.user || '').trim().slice(0, 60) || 'Team';
    var res = api(body.req || {});
    out = { ok: true, data: res };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function checkPin_(pin) {
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('pin_fails') || 0);
  if (fails >= 10) throw new Error('Too many wrong PIN attempts. Try again in 15 minutes.');
  if (String(pin || '').trim() !== teamPin_()) {
    cache.put('pin_fails', String(fails + 1), 900);
    throw new Error('Wrong PIN');
  }
}

// Reads the "Team PIN" row from Settings; creates one (random 6 digits) if missing.
function teamPin_() {
  var st = ss_().getSheetByName('Settings');
  if (!st) { ensureSetup_(); st = ss_().getSheetByName('Settings'); }
  var last = st.getLastRow();
  var vals = last >= 2 ? st.getRange(2, 1, last - 1, 2).getValues() : [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === 'Team PIN') {
      var v = String(vals[i][1]).trim();
      if (v) return v;
    }
  }
  var pin = String(Math.floor(100000 + Math.random() * 900000));
  var r = st.getRange(last + 1, 1, 1, 2);
  r.setNumberFormats([['@', '@']]);
  r.setValues([['Team PIN', pin]]);
  return pin;
}

function load_() {
  ensureSetup_();
  var data = {};
  Object.keys(TABLES).forEach(function (t) { data[t] = readTable_(t).rows; });
  return {
    user: CURRENT_USER || Session.getActiveUser().getEmail() || 'Signed in',
    settings: { BUSINESS_NAME: getSetting_('Business name'), CURRENCY: getSetting_('Currency') },
    data: data
  };
}

// ---------------------------------------------------------------- sheet helpers
function ss_() {
  if (SHEET_ID) return SpreadsheetApp.openById(SHEET_ID);
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var s = SpreadsheetApp.getActiveSpreadsheet();
  if (!s) throw new Error('Open the Sheet → Extensions → Apps Script and run "setup" once.');
  props.setProperty('SHEET_ID', s.getId());
  return s;
}

function ensureSetup_() {
  var ss = ss_();
  Object.keys(TABLES).forEach(function (t) {
    var def = TABLES[t];
    var sh = ss.getSheetByName(def.tab);
    if (!sh) {
      sh = ss.insertSheet(def.tab);
      var hdr = sh.getRange(1, 1, 1, def.cols.length);
      hdr.setValues([def.cols]).setFontWeight('bold').setBackground('#1f3a5f').setFontColor('#ffffff');
      sh.setFrozenRows(1);
    }
  });
  var st = ss.getSheetByName('Settings');
  if (!st) {
    st = ss.insertSheet('Settings');
    st.getRange(1, 1, 4, 2).setValues([
      ['Setting', 'Value'],
      ['Business name', 'My Business'],
      ['Currency', '₹'],
      ['Note', 'Make entries through the app. Do not edit or reorder the id columns in the data tabs.']
    ]);
    st.getRange(1, 1, 1, 2).setFontWeight('bold');
  }
  var loc = ss.getSheetByName('Locations');
  if (loc.getLastRow() < 2) {
    writeRows_(loc, 'locations', [{ id: 1, name: 'Main Warehouse', created_at: new Date().toISOString() }], 2);
  }
}

function getSetting_(key) {
  var st = ss_().getSheetByName('Settings');
  if (!st || st.getLastRow() < 2) return key === 'Currency' ? '₹' : 'My Business';
  var vals = st.getRange(2, 1, st.getLastRow() - 1, 2).getValues();
  for (var i = 0; i < vals.length; i++) if (String(vals[i][0]).trim() === key) return String(vals[i][1]);
  return key === 'Currency' ? '₹' : 'My Business';
}

function sheet_(t) {
  if (!TABLES[t]) throw new Error('Unknown table ' + t);
  return ss_().getSheetByName(TABLES[t].tab);
}

// Reads a tab → { sh, rows (objects), rowNums (sheet row of each) }
function readTable_(t) {
  var sh = sheet_(t), cols = TABLES[t].cols, last = sh.getLastRow();
  var out = { sh: sh, rows: [], rowNums: [] };
  if (last < 2) return out;
  var hdr = sh.getRange(1, 1, 1, cols.length).getValues()[0].map(function (h) { return String(h).trim(); });
  var vals = sh.getRange(2, 1, last - 1, cols.length).getValues();
  var tz = ss_().getSpreadsheetTimeZone();
  for (var r = 0; r < vals.length; r++) {
    var o = {}, empty = true;
    for (var c = 0; c < cols.length; c++) {
      var name = hdr[c] || cols[c], v = vals[r][c];
      if (v instanceof Date) v = name === 'tx_date' ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v.toISOString();
      if (v === '' || v === null) v = null;
      else if (NUM_COLS.indexOf(name) >= 0) { v = Number(v); if (isNaN(v)) v = null; }
      else if (BOOL_COLS.indexOf(name) >= 0) v = (v === true || String(v).toUpperCase() === 'TRUE');
      else v = String(v);
      if (v !== null) empty = false;
      o[name] = v;
    }
    if (empty || o.id == null) continue;
    out.rows.push(o); out.rowNums.push(r + 2);
  }
  return out;
}

function writeRows_(sh, t, recs, startRow) {
  var cols = TABLES[t].cols;
  var values = recs.map(function (rec) {
    return cols.map(function (c) {
      var v = rec[c];
      if (v === undefined || v === null) return '';
      if (BOOL_COLS.indexOf(c) >= 0) return !!v;
      return v;
    });
  });
  var formats = recs.map(function () {
    return cols.map(function (c) { return NUM_COLS.indexOf(c) >= 0 ? '0.###' : (BOOL_COLS.indexOf(c) >= 0 ? 'General' : '@'); });
  });
  var rng = sh.getRange(startRow, 1, recs.length, cols.length);
  rng.setNumberFormats(formats);   // text columns stay text (keeps SKU 001, dates as yyyy-mm-dd)
  rng.setValues(values);
}

// ---------------------------------------------------------------- validation
function clean_(t, rec) {
  var out = {};
  TABLES[t].cols.forEach(function (c) {
    if (c === 'id' || c === 'created_at' || c === 'created_by') return;
    if (!(c in rec)) return;
    var v = rec[c];
    if (v === '' || v === undefined) v = null;
    if (v !== null && NUM_COLS.indexOf(c) >= 0) { v = Number(v); if (!isFinite(v)) throw new Error('"' + c + '" must be a number'); }
    if (v !== null && BOOL_COLS.indexOf(c) >= 0) v = !!v;
    if (v !== null && typeof v === 'string') v = v.trim();
    out[c] = v;
  });
  return out;
}

function validate_(t, r, ctx) {
  var has = function (table, id) { return ctx[table].some(function (x) { return x.id === id; }); };
  var key = UNIQUE[t];
  if (key) {
    if (!r[key]) throw new Error(key.toUpperCase() + ' is required.');
    var k = String(r[key]).toLowerCase();
    if (ctx[t].some(function (x) { return x.id !== r.id && String(x[key]).toLowerCase() === k; }))
      throw new Error('"' + r[key] + '" already exists.');
  }
  if (t === 'items') {
    if (!r.name) throw new Error('Item name is required.');
    if (['Product', 'Material'].indexOf(r.type || 'Product') < 0) throw new Error('Type must be Product or Material.');
    ['unit_cost', 'sell_price', 'reorder_level', 'reorder_qty'].forEach(function (c) { if (r[c] < 0) throw new Error(c + ' cannot be negative.'); });
  }
  if (t === 'bom') {
    if (!has('items', r.finished_item_id) || !has('items', r.material_item_id)) throw new Error('Item not found.');
    if (r.finished_item_id === r.material_item_id) throw new Error("An item can't be its own material.");
    if (!(r.qty_per_unit > 0)) throw new Error('Qty per unit must be more than 0.');
    if (ctx.bom.some(function (x) { return x.id !== r.id && x.finished_item_id === r.finished_item_id && x.material_item_id === r.material_item_id; }))
      throw new Error('That BOM line already exists.');
  }
  if (t === 'transactions') {
    if (TX_TYPES.indexOf(r.type) < 0) throw new Error('Unknown entry type.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.tx_date || '')) throw new Error('Date must be YYYY-MM-DD.');
    if (!has('items', r.item_id)) throw new Error('Item not found.');
    if (!has('locations', r.location_id)) throw new Error('Location not found.');
    if (!r.qty) throw new Error('Quantity is required.');
    if (r.type !== 'adjustment' && r.qty <= 0) throw new Error('Quantity must be more than 0.');
    if (r.type === 'transfer') {
      if (!has('locations', r.to_location_id)) throw new Error('To location not found.');
      if (r.to_location_id === r.location_id) throw new Error('From and To must be different.');
    } else if (r.to_location_id != null) throw new Error('Only transfers have a To location.');
  }
}

function context_(tables) {
  var ctx = {};
  tables.forEach(function (t) { ctx[t] = readTable_(t).rows; });
  return ctx;
}
function deps_(t) {
  return { items: ['items'], locations: ['locations'], vendors: ['vendors'], bom: ['items', 'bom'], transactions: ['items', 'locations'] }[t] || [t];
}

// ---------------------------------------------------------------- writes
function insert_(t, rows) {
  if (!rows.length) return [];
  var tbl = readTable_(t);
  var ctx = context_(deps_(t).filter(function (x) { return x !== t; }));
  ctx[t] = tbl.rows.slice();
  var nextId = tbl.rows.reduce(function (m, r) { return Math.max(m, r.id); }, 0) + 1;
  var now = new Date().toISOString(), user = CURRENT_USER || Session.getActiveUser().getEmail() || '';
  var recs = rows.map(function (raw) {
    var r = clean_(t, raw);
    r.id = nextId++; r.created_at = now;
    if (t === 'items') { if (!r.type) r.type = 'Product'; if (!r.unit) r.unit = 'Pcs'; if (r.active == null) r.active = true; }
    if (t === 'transactions') { r.created_by = user; if (r.discount == null) r.discount = 0; }
    validate_(t, r, ctx);
    ctx[t].push(r);
    return r;
  });
  writeRows_(tbl.sh, t, recs, tbl.sh.getLastRow() + 1);
  return recs;
}

function update_(t, id, patch) {
  var tbl = readTable_(t);
  var i = tbl.rows.map(function (r) { return r.id; }).indexOf(Number(id));
  if (i < 0) throw new Error('Record not found — someone may have deleted it. Refresh the page.');
  var ctx = context_(deps_(t).filter(function (x) { return x !== t; }));
  ctx[t] = tbl.rows;
  var r = Object.assign({}, tbl.rows[i], clean_(t, patch));
  validate_(t, r, ctx);
  writeRows_(tbl.sh, t, [r], tbl.rowNums[i]);
}

function remove_(t, ids) {
  ids = ids.map(Number);
  var tx = (t === 'items' || t === 'locations') ? readTable_('transactions').rows : [];
  if (t === 'items' && tx.some(function (x) { return ids.indexOf(x.item_id) >= 0; }))
    throw new Error("This item has transactions — it can't be deleted. Mark it inactive instead.");
  if (t === 'locations' && tx.some(function (x) { return ids.indexOf(x.location_id) >= 0 || ids.indexOf(x.to_location_id) >= 0; }))
    throw new Error("This location has transactions — it can't be deleted.");
  deleteWhere_(t, function (r) { return ids.indexOf(r.id) >= 0; });
  if (t === 'items') deleteWhere_('bom', function (b) { return ids.indexOf(b.finished_item_id) >= 0 || ids.indexOf(b.material_item_id) >= 0; });
  if (t === 'vendors') {
    var items = readTable_('items');
    items.rows.forEach(function (it, k) {
      if (ids.indexOf(it.vendor_id) >= 0) { it.vendor_id = null; writeRows_(items.sh, 'items', [it], items.rowNums[k]); }
    });
  }
}

function deleteWhere_(t, test) {
  var tbl = readTable_(t);
  var rows = [];
  tbl.rows.forEach(function (r, k) { if (test(r)) rows.push(tbl.rowNums[k]); });
  rows.sort(function (a, b) { return b - a; }).forEach(function (n) { tbl.sh.deleteRow(n); });
}

// Writes the app's stock summary into a "Stock Report" tab for Sheet users.
function writeReport_(rows) {
  if (!rows.length) return;
  var ss = ss_(), sh = ss.getSheetByName('Stock Report') || ss.insertSheet('Stock Report');
  sh.clear();
  var w = rows[0].length;
  rows = rows.map(function (r) { var a = r.slice(0, w); while (a.length < w) a.push(''); return a; });
  var rng = sh.getRange(1, 1, rows.length, w);
  rng.setNumberFormats(rows.map(function (r) { return r.map(function (v) { return typeof v === 'string' ? '@' : '0.##'; }); }));
  rng.setValues(rows);
  sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#1f3a5f').setFontColor('#ffffff');
  sh.setFrozenRows(1);
}
