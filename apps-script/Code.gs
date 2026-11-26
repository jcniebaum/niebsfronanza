/**
 * Niebsfronanza, Second Edition: RSVP backend
 * -------------------------------------------------------------
 * Paste this whole file into Extensions → Apps Script on your
 * RSVP Google Sheet, run `setup` once, then Deploy → New deployment
 * → Web app (Execute as: Me, Who has access: Anyone).
 * See README.md for the step-by-step version.
 *
 * What it does
 *  - Saves each RSVP as one row on the "RSVPs" tab. Submitting again
 *    with the same email updates that row instead of adding a new one.
 *  - Rebuilds three helper tabs after every RSVP:
 *      Nights – who is staying each night, and how many of them are kids
 *      Rides  – everyone grouped by where they're leaving from, plus
 *               drivers with open seats and people who need a ride
 *      Kids   – families with kids: ages, what would help, notes
 *  - Only accepts RSVPs. It never sends anyone's answers back to the
 *    website, so guest details stay in this sheet.
 */

// ---- Settings you might change ------------------------------------------

/**
 * First and last day of the trip (YYYY-MM-DD). Keep in sync with config.js.
 * Guests pick nights from TRIP_START up to the night before TRIP_END.
 */
const TRIP_START = '2027-07-01';
const TRIP_END = '2027-07-06';

// ---- Internals ------------------------------------------------------------

const RSVP_SHEET = 'RSVPs';
const NIGHTS_SHEET = 'Nights';
const RIDES_SHEET = 'Rides';
const KIDS_SHEET = 'Kids';

const STATUS_LABELS = { yes: "I'm in", maybe: 'Maybe', no: "Can't make it" };
const TRAVEL_LABELS = {
  'driving-room': 'Driving, has open seats',
  'driving-full': 'Driving, car is full',
  'need-ride': 'Needs a ride',
  unsure: 'Still figuring it out',
};

const BASE_HEADERS = [
  'Submitted', 'Last updated', 'Name', 'Email', 'Phone', 'Coming?',
  'Nights staying', 'Nights', 'Adults', 'Kids', 'Group size', 'Others in group',
  'Kid ages', 'Would help (kids)', 'Kid notes',
  'Leaving from', 'Getting there', 'Open seats', 'Seats needed', 'Notes',
];

/** Columns that must stay plain text so Sheets doesn't reformat them. */
const TEXT_COLUMNS = ['Phone', 'Nights staying', 'Kid ages'];

function tripDays_() {
  const days = [];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (s) => s.split('-').map(Number);
  const [y1, m1, d1] = p(TRIP_START);
  const [y2, m2, d2] = p(TRIP_END);
  let t = Date.UTC(y1, m1 - 1, d1);
  const end = Date.UTC(y2, m2 - 1, d2);
  while (t <= end && days.length < 31) {
    const d = new Date(t);
    const key = d.toISOString().slice(0, 10);
    days.push({ key, label: WD[d.getUTCDay()] + ' ' + MO[d.getUTCMonth()] + ' ' + d.getUTCDate() });
    t += 86400000;
  }
  return days;
}

/** Nights are named by the date they start on. */
function tripNights_() {
  const days = tripDays_();
  return days.length > 1 ? days.slice(0, -1) : days;
}

function nightHeader_(n) {
  return n.label + ' night';
}

function headers_() {
  return BASE_HEADERS.concat(tripNights_().map(nightHeader_));
}

function spreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

/** Run once from the Apps Script editor. Creates the tabs and header row. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  ensureRsvpSheet_(ss);
  rebuildViews_(ss);
}

function ensureRsvpSheet_(ss) {
  const sh = sheet_(ss, RSVP_SHEET);
  const headers = headers_();
  const width = Math.max(headers.length, sh.getLastColumn());
  const current = sh.getLastRow() >= 1
    ? sh.getRange(1, 1, 1, width).getValues()[0].slice(0, headers.length)
    : [];
  if (current.join('|') !== headers.join('|')) {
    // Plain text, so headers like "Thu Jul 1 night" don't turn into dates.
    sh.getRange(1, 1, 1, headers.length).setNumberFormat('@').setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  TEXT_COLUMNS.forEach((h) => {
    const col = headers.indexOf(h) + 1;
    sh.getRange(1, col, sh.getMaxRows(), 1).setNumberFormat('@');
  });
  return sh;
}

// ---- Web endpoints ----------------------------------------------------------

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad_json', message: 'The RSVP could not be read. Please try again.' });
  }

  // Bots fill in hidden fields; people don't. Pretend it worked.
  if (body.website) return json_({ ok: true, updated: false });

  const clean = cleanRsvp_(body);
  if (clean.error) return json_({ ok: false, error: 'invalid', message: clean.error });

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return json_({ ok: false, error: 'busy', message: 'Lots of RSVPs at once. Please try again in a moment.' });
  }
  try {
    const ss = spreadsheet_();
    const sh = ensureRsvpSheet_(ss);
    const headers = headers_();
    const now = new Date();
    const lastRow = sh.getLastRow();
    const emailCol = headers.indexOf('Email');

    let rowIndex = -1;
    let submitted = now;
    if (lastRow > 1) {
      const values = sh.getRange(2, 1, lastRow - 1, headers.length).getValues();
      for (let i = 0; i < values.length; i++) {
        if (String(values[i][emailCol]).trim().toLowerCase() === clean.email) {
          rowIndex = i + 2;
          submitted = values[i][0] || now;
          break;
        }
      }
    }

    const row = toRow_(clean, submitted, now);
    if (rowIndex > 0) {
      sh.getRange(rowIndex, 1, 1, row.length).setValues([row]);
    } else {
      sh.getRange(lastRow + 1, 1, 1, row.length).setValues([row]);
    }

    rebuildViews_(ss);
    return json_({ ok: true, updated: rowIndex > 0 });
  } finally {
    lock.releaseLock();
  }
}

/** Visiting the URL in a browser just confirms it's running. No guest data is returned. */
function doGet() {
  return json_({ ok: true, message: 'Niebsfronanza RSVPs are being collected.' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---- Cleaning and row building ----------------------------------------------

function text_(v, max) {
  let s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 300);
  // Stop typed text being treated as a spreadsheet formula.
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function num_(v, min, max) {
  const n = Math.round(Number(v));
  if (!isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function list_(v) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => text_(x, 60)).filter(Boolean).slice(0, 20);
}

function cleanRsvp_(b) {
  const nightKeys = tripNights_().map((d) => d.key);
  const name = text_(b.name, 80);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  const status = ['yes', 'maybe', 'no'].indexOf(b.status) >= 0 ? b.status : '';

  if (!name) return { error: 'Please add your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Please add a valid email address.' };
  if (!status) return { error: 'Please say whether you can come.' };

  const c = {
    name, email, status,
    phone: text_(b.phone, 40),
    nights: [], adults: 0, kids: 0, groupNames: '',
    kidAges: '', kidHelp: [], kidNotes: '',
    leavingFrom: '', travel: '', seatsOffered: 0, seatsNeeded: 0,
    notes: text_(b.notes, 1000),
  };
  if (status === 'no') return c;

  const picked = Array.isArray(b.nights) ? b.nights : [];
  c.nights = nightKeys.filter((k) => picked.indexOf(k) >= 0);
  if (!c.nights.length) return { error: 'Please pick at least one night you’ll be staying.' };
  c.adults = num_(b.adults, 0, 30);
  c.kids = num_(b.kids, 0, 30);
  if (c.adults + c.kids < 1) c.adults = 1;
  c.groupNames = text_(b.groupNames, 300);
  if (c.kids > 0) {
    c.kidAges = text_(b.kidAges, 100);
    c.kidHelp = list_(b.kidHelp);
    c.kidNotes = text_(b.kidNotes, 500);
  }
  c.leavingFrom = text_(b.leavingFrom, 80);
  c.travel = TRAVEL_LABELS[b.travel] ? b.travel : 'unsure';
  if (c.travel === 'driving-room') c.seatsOffered = num_(b.seatsOffered, 1, 12);
  if (c.travel === 'need-ride') c.seatsNeeded = num_(b.seatsNeeded, 1, 12);
  return c;
}

function toRow_(c, submitted, now) {
  const nights = tripNights_();
  const coming = c.status !== 'no';
  const group = c.adults + c.kids;
  const perNight = nights.map((n) => (coming && c.nights.indexOf(n.key) >= 0 ? group : 0));
  const staying = nights.filter((n) => c.nights.indexOf(n.key) >= 0).map((n) => n.label).join(', ');
  return [
    submitted, now, c.name, c.email, c.phone, STATUS_LABELS[c.status],
    staying, coming ? c.nights.length : '',
    coming ? c.adults : '', coming ? c.kids : '', coming ? group : '', c.groupNames,
    c.kidAges, c.kidHelp.join(', '), c.kidNotes,
    c.leavingFrom, c.travel ? TRAVEL_LABELS[c.travel] : '',
    c.seatsOffered || '', c.seatsNeeded || '', c.notes,
  ].concat(perNight);
}

// ---- Reading rows back ----------------------------------------------------------

function readRsvps_(ss) {
  const sh = ss.getSheetByName(RSVP_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const headers = headers_();
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
  const nights = tripNights_();
  const col = (h) => headers.indexOf(h);
  const str = (r, h) => String(r[col(h)] == null ? '' : r[col(h)]).replace(/^'/, '');
  const statusKey = (label) => Object.keys(STATUS_LABELS).find((k) => STATUS_LABELS[k] === label) || '';
  const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  return values
    .filter((r) => String(r[col('Email')]).trim())
    .map((r) => ({
      name: str(r, 'Name'),
      email: str(r, 'Email'),
      phone: str(r, 'Phone'),
      status: statusKey(str(r, 'Coming?')),
      staying: str(r, 'Nights staying'),
      group: Number(r[col('Group size')]) || 0,
      kids: Number(r[col('Kids')]) || 0,
      kidAges: str(r, 'Kid ages'),
      kidHelp: split(r[col('Would help (kids)')]),
      kidNotes: str(r, 'Kid notes'),
      leavingFrom: str(r, 'Leaving from'),
      travel: str(r, 'Getting there'),
      seatsOffered: Number(r[col('Open seats')]) || 0,
      seatsNeeded: Number(r[col('Seats needed')]) || 0,
      perNight: nights.map((n) => Number(r[col(nightHeader_(n))]) || 0),
    }));
}

// ---- Helper tabs for the host -------------------------------------------------

function writeTable_(ss, name, rows, boldRows) {
  const sh = sheet_(ss, name);
  sh.clear();
  const width = rows.reduce((w, r) => Math.max(w, r.length), 1);
  // Guests' text is re-escaped here so nothing they typed can act as a formula.
  const esc = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v);
  const grid = rows.map((r) => r.concat(Array(width - r.length).fill('')).map(esc));
  if (!grid.length) return;
  // Plain text, so labels like "Thu Jul 1" stay as written.
  sh.getRange(1, 1, grid.length, width).setNumberFormat('@').setValues(grid);
  (boldRows || []).forEach((i) => sh.getRange(i + 1, 1, 1, width).setFontWeight('bold'));
  sh.setFrozenRows(name === NIGHTS_SHEET ? 1 : 0);
}

function rebuildViews_(ss) {
  const rows = readRsvps_(ss);
  const nights = tripNights_();
  const going = rows.filter((r) => r.status === 'yes' || r.status === 'maybe');
  const tag = (r) => (r.status === 'maybe' ? ' (maybe)' : '');

  // Nights
  const nightRows = [['Night', 'Staying (people)', 'Maybe (people)', 'Kids', 'Who']];
  nights.forEach((n, i) => {
    const here = going.filter((r) => r.perNight[i] > 0);
    nightRows.push([
      n.label + ' night',
      here.filter((r) => r.status === 'yes').reduce((s, r) => s + r.perNight[i], 0),
      here.filter((r) => r.status === 'maybe').reduce((s, r) => s + r.perNight[i], 0),
      here.reduce((s, r) => s + r.kids, 0),
      here.map((r) => r.name + (r.perNight[i] > 1 ? ' +' + (r.perNight[i] - 1) : '') + tag(r)).join(', '),
    ]);
  });
  writeTable_(ss, NIGHTS_SHEET, nightRows, [0]);

  // Rides
  const rideRows = [];
  const bold = [];
  const head = (title, cols) => { bold.push(rideRows.length, rideRows.length + 1); rideRows.push([title], cols); };

  head('By departure city', ['Leaving from', 'People', 'Who', 'Getting there']);
  const cities = [];
  going.forEach((r) => { const c = r.leavingFrom || 'Not given'; if (cities.indexOf(c) < 0) cities.push(c); });
  cities.forEach((city) => {
    const here = going.filter((r) => (r.leavingFrom || 'Not given') === city);
    rideRows.push([
      city,
      here.reduce((s, r) => s + r.group, 0),
      here.map((r) => r.name + tag(r)).join(', '),
      here.map((r) => r.name + ': ' + (r.travel || 'not given')).join('; '),
    ]);
  });
  if (!cities.length) rideRows.push(['Nobody yet']);
  rideRows.push([]);

  const drivers = going.filter((r) => r.seatsOffered > 0);
  head('Drivers with open seats', ['Name', 'Leaving from', 'Nights', 'Open seats', 'Phone', 'Email']);
  drivers.forEach((r) => rideRows.push([r.name + tag(r), r.leavingFrom, r.staying, r.seatsOffered, r.phone, r.email]));
  if (!drivers.length) rideRows.push(['Nobody yet']);
  rideRows.push([]);

  const riders = going.filter((r) => r.seatsNeeded > 0);
  head('Needs a ride', ['Name', 'Leaving from', 'Nights', 'Seats needed', 'Phone', 'Email']);
  riders.forEach((r) => rideRows.push([r.name + tag(r), r.leavingFrom, r.staying, r.seatsNeeded, r.phone, r.email]));
  if (!riders.length) rideRows.push(['Nobody yet']);
  rideRows.push([]);

  bold.push(rideRows.length);
  rideRows.push([
    'Totals', 'Seats offered', drivers.reduce((s, r) => s + r.seatsOffered, 0),
    'Seats needed', riders.reduce((s, r) => s + r.seatsNeeded, 0),
  ]);
  writeTable_(ss, RIDES_SHEET, rideRows, bold);

  // Kids
  const families = going.filter((r) => r.kids > 0);
  const kidRows = [['Families with kids'], ['Name', 'Nights', 'Kids', 'Ages', 'Would help', 'Notes', 'Phone']];
  const kidBold = [0, 1];
  families.forEach((r) => kidRows.push([r.name + tag(r), r.staying, r.kids, r.kidAges, r.kidHelp.join(', '), r.kidNotes, r.phone]));
  if (!families.length) kidRows.push(['No kids on the RSVP list yet']);
  kidRows.push([]);
  kidBold.push(kidRows.length, kidRows.length + 1);
  kidRows.push(['What families asked for'], ['Request', 'Families', 'Who']);
  const asks = [];
  families.forEach((r) => r.kidHelp.forEach((h) => { if (asks.indexOf(h) < 0) asks.push(h); }));
  asks.forEach((h) => {
    const who = families.filter((r) => r.kidHelp.indexOf(h) >= 0);
    kidRows.push([h, who.length, who.map((r) => r.name).join(', ')]);
  });
  if (!asks.length) kidRows.push(['Nothing yet']);
  writeTable_(ss, KIDS_SHEET, kidRows, kidBold);
}
