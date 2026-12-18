"use strict";

/* Year-at-a-glance work calendar. Reads pattern.csv and exceptions.csv from a private GitHub repo (see README.md). */

const CONFIG = {
  owner: "inspectorG4dget",
  repo: "work-calendar-data",
  dir: "",  // folder inside the data repo holding the CSVs; blank = repo root
  ref: "main",
};

// Legend order is the key order. inner/innerSize draw a centered circle; countAs folds a category into another's count.
const CATEGORIES = {
  office: {label: "Working day (office)", fill: "#1D9E75"},
  weekend: {label: "Weekend", fill: "#B3B3B3"},
  holiday: {label: "Company holiday", fill: "#B3B3B3", inner: "#FFFFFF", innerSize: 34, counted: true},
  wfh: {label: "Work from home", fill: "#85B7EB"},
  prenatal: {label: "Prenatal appt", fill: "#ED93B1", counted: true},
  "wfh-prenatal": {label: "WFH + prenatal appt", fill: "#85B7EB", inner: "#ED93B1", innerSize: 56,
                   countAs: "prenatal", legend: false},
  pto: {label: "PTO", fill: "#639922", counted: true},
  parental: {label: "Parental leave", fill: "#639922", inner: "#ED93B1", innerSize: 56, counted: true},
  none: {label: "No data yet", fill: "#E24B4A"},
};

const TOKEN_KEY = "holidayCalendar.token";
const THEME_KEY = "holidayCalendar.theme";  // "light" (default) or "dark"; screen only, printing is always light
const PATTERN_FILE = "pattern.csv";
const EXCEPTIONS_FILE = "exceptions.csv";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];  // index = Date.getDay()
const MONTH_LETTERS = "JFMAMJJASOND";
const TIME_FORMAT = {hour: "2-digit", minute: "2-digit"};

const params = new URLSearchParams(location.search);
const SETTINGS = Object.fromEntries(Object.entries(CONFIG).map(([key, value]) => [key, params.get(key) ?? value]));
const LOCAL = params.has("local") ? params.get("local").replace(/\/?$/, "/") : null;  // dev mode: same-origin folder, no token

const $ = id => document.getElementById(id);

document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) ?? "light";  // before first render, to avoid a flash


/** Format a Date as a YYYY-MM-DD string in local time (used as map keys and for ordering). */
function iso(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
}


/** Return true if text is a real YYYY-MM-DD calendar date (rejects e.g. 2027-02-30). */
function isValidDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const date = new Date(+match[1], match[2] - 1, +match[3]);  // local date; never new Date("YYYY-MM-DD"), which is UTC
  return date.getMonth() === match[2] - 1 && date.getDate() === +match[3];
}


/** Return the Date.getDay() index for a weekday name ("mon" or "monday", any case), or -1 if unknown. */
function weekdayIndex(name) {
  name = name.toLowerCase();
  return WEEKDAYS.findIndex(day => name === day || name === day.slice(0, 3));
}


/** Build a "Data problems" entry for a CSV row. */
function problem(row, reason, isWarning = false) {
  return {file: row.file, line: row.line, raw: row.raw, reason, isWarning};
}


/**
 * Split CSV text into rows of trimmed cells (RFC 4180 quoting, BOM and CRLF tolerated).
 * :param text: str. The raw file contents.
 * :return: list of {line, raw, cells}. line is the 1-based line where the row starts; raw is its original text.
 */
function splitCsv(text) {
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const answer = [];
  let cells = [], cell = "", quoted = false, line = 1, startLine = 1, start = 0;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];  // undefined at end of text, which closes the last row
    if (quoted && i < text.length) {
      if (ch === '"' && text[i + 1] === '"') i++;  // escaped quote: keep one, skip the other
      else if (ch === '"') { quoted = false; continue; }
      line += ch === "\n" ? 1 : 0;  // a quoted field may span lines
      cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") { quoted = true; continue; }  // a quote only opens at the start of a field
    if (ch === ",") { cells.push(cell); cell = ""; continue; }
    if (ch !== "\n" && i < text.length) { cell += ch; continue; }
    cells.push(cell);
    answer.push({line: startLine, raw: text.slice(start, i), cells: cells.map(c => c.trim())});
    cells = [];
    cell = "";
    start = i + 1;
    startLine = ++line;
  }
  return answer;
}


/**
 * Parse a CSV file into records keyed by header name, matched case-insensitively in any column order.
 * :param text: str. The raw file contents.
 * :param file: str. File name, for problem reports.
 * :param required: list of str. Columns that must be in the header and present in every row.
 * :param optional: list of str. Columns that may be absent; they read as "" when missing.
 * :return: {records, problems}. Each record is {file, line, raw, fields}, fields mapping every column name to its cell.
 */
function parseCsv(text, file, required, optional = []) {
  const rows = splitCsv(text).filter(row => row.cells.some(c => c !== "") && !row.cells[0].startsWith("#"))
    .map(row => ({...row, file}));  // drop blank and comment lines
  const header = rows.length ? rows[0].cells.map(c => c.toLowerCase()) : [];
  const missing = required.filter(name => !header.includes(name));
  if (missing.length) {
    const where = rows.length ? rows[0] : {file, line: 1, raw: ""};  // an empty file has no header row to point at
    return {records: [], problems: [problem(where, `missing header column(s): ${missing.join(", ")}`)]};
  }
  const needed = Math.max(...required.map(name => header.indexOf(name))) + 1;  // cells needed to reach every required column
  const answer = {records: [], problems: []};
  for (const row of rows.slice(1)) {
    if (row.cells.length < needed) {
      answer.problems.push(problem(row, `expected at least ${needed} columns, found ${row.cells.length}`));
      continue;
    }
    const fields = Object.fromEntries([...required, ...optional].map(name => [name, row.cells[header.indexOf(name)] ?? ""]));
    answer.records.push({...row, fields});
  }
  return answer;
}


/**
 * Validate pattern.csv records (one weekday per row, optional from/to bounds).
 * :param parsed: {records, problems}. Output of parseCsv.
 * :return: {rows, problems}. rows are {day, type, from, to}, with from/to as ISO strings (open bounds widened).
 */
function parsePattern(parsed) {
  const answer = {rows: [], problems: [...parsed.problems]};
  for (const record of parsed.records) {
    const {day, from, to} = record.fields, type = record.fields.type.toLowerCase();
    const reason = weekdayIndex(day) < 0 ? `unknown weekday "${day}"`
      : !(type in CATEGORIES) ? `unknown type "${type}"`
      : from && !isValidDate(from) ? `invalid from date "${from}"`
      : to && !isValidDate(to) ? `invalid to date "${to}"`
      : from && to && to < from ? "to is earlier than from"
      : null;
    if (reason) {
      answer.problems.push(problem(record, reason));
      continue;
    }
    answer.rows.push({day: weekdayIndex(day), type, from: from ? from : "0000-01-01", to: to ? to : "9999-12-31"});
  }
  return answer;
}


/**
 * Validate exceptions.csv records (one date per row). A repeated date wins over earlier rows and is flagged as a warning.
 * :param parsed: {records, problems}. Output of parseCsv.
 * :return: {rows, problems}. rows is a Map of ISO date -> {type, note}.
 */
function parseExceptions(parsed) {
  const answer = {rows: new Map(), problems: [...parsed.problems]};
  for (const record of parsed.records) {
    const {date, note} = record.fields, type = record.fields.type.toLowerCase();
    const reason = !isValidDate(date) ? `invalid date "${date}"` : !(type in CATEGORIES) ? `unknown type "${type}"` : null;
    if (reason) {
      answer.problems.push(problem(record, reason));
      continue;
    }
    if (answer.rows.has(date)) answer.problems.push(problem(record, `duplicate date ${date}; this later row wins`, true));
    answer.rows.set(date, {type, note});
  }
  return answer;
}


/**
 * Work out each day's category: weekend/none default, then the last matching pattern row, then an exception.
 * :param pattern: list of {day, type, from, to}. From parsePattern.
 * :param exceptions: Map of ISO date -> {type, note}. From parseExceptions.
 * :param days: list of Date. Every day in the visible window.
 * :return: Map of ISO date -> {type, note}.
 */
function resolve(pattern, exceptions, days) {
  return new Map(days.map(date => {
    const key = iso(date);
    const rule = exceptions.get(key)
      ?? pattern.findLast(row => row.day === date.getDay() && row.from <= key && key <= row.to)
      ?? {type: date.getDay() % 6 ? "none" : "weekend"};
    return [key, {type: rule.type, note: rule.note ?? ""}];
  }));
}


/** Create an element with optional class and text (text always via textContent, so CSV content is never parsed as HTML). */
function make(tag, className = "", text = "") {
  const answer = document.createElement(tag);
  answer.className = className;
  answer.textContent = text;
  return answer;
}


/** Give a dot or legend swatch its category colors as CSS custom properties (CSP-safe, unlike inline style attributes). */
function paint(element, type) {
  const category = CATEGORIES[type];
  element.style.setProperty("--fill", category.fill);
  if (!category.inner) return;
  element.classList.add("ringed");
  element.style.setProperty("--inner", category.inner);
  element.style.setProperty("--inner-size", `${category.innerSize}%`);
}


/**
 * Draw the 12-month dot grid, title and status.
 * :param months: list of Date. First day of each visible month.
 * :param resolved: Map of ISO date -> {type, note}. From resolve.
 * :param today: Date. The real current date.
 */
function render(months, resolved, today) {
  const todayKey = iso(today);
  const grid = $("grid");
  grid.replaceChildren();
  for (const month of months) {
    grid.append(make("div", "month", MONTH_LETTERS[month.getMonth()]));
    const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    for (let d = 1; d <= 31; d++) {
      if (d > length) {
        grid.append(make("div"));  // Feb 30 and the like: empty cell
        continue;
      }
      const date = new Date(month.getFullYear(), month.getMonth(), d), key = iso(date), {type, note} = resolved.get(key);
      const dot = make("div", "dot");
      paint(dot, type);
      dot.classList.toggle("past", key < todayKey);
      dot.classList.toggle("today", key === todayKey);
      if (date.getDay() === 6) dot.append(make("span", "", String(d)));  // only Saturdays show their number
      const label = date.toLocaleDateString("en-US", {month: "long", day: "numeric", year: "numeric"});
      dot.title = `${label}: ${CATEGORIES[type].label}${key === todayKey ? " (today)" : ""}${note ? ` — ${note}` : ""}`;
      grid.append(dot);
    }
  }
  const monthName = date => date.toLocaleDateString("en-US", {month: "short", year: "numeric"});
  $("title").textContent = `${monthName(months[0])} – ${monthName(months[months.length - 1])}`;
}


/**
 * Draw the legend and header status. Counts cover today through the end of the window.
 * :param counts: Map of category key -> number of days from today onward (countAs already applied).
 */
function renderLegend(counts) {
  const missing = counts.get("none") ?? 0;
  $("status").textContent = !missing ? "Every day has data"
    : `${missing} ${missing === 1 ? "weekday still needs" : "weekdays still need"} data`;
  $("legend").replaceChildren(...Object.entries(CATEGORIES)
    .filter(([key, category]) => category.legend !== false && (key !== "none" || missing))
    .map(([key, category]) => {
      const entry = make("span", "entry");
      const swatch = make("span", "swatch");
      paint(swatch, key);
      entry.append(swatch, make("span", "", category.counted ? `${category.label} · ${counts.get(key) ?? 0}` : category.label));
      return entry;
    }));
}


/** List skipped rows and warnings in the "Data problems" panel, hiding it when there are none. */
function renderProblems(problems) {
  $("problems").hidden = !problems.length;
  $("problem-rows").replaceChildren(...problems.map(p => {
    const row = make("tr", p.isWarning ? "warning" : "");
    const raw = make("td");
    raw.append(make("code", "", p.raw));
    row.append(make("td", "", `${p.file}:${p.line}`), raw, make("td", "", `${p.isWarning ? "Warning: " : ""}${p.reason}`));
    return row;
  }));
}


/** Parse both CSVs, resolve the 12-month window starting this month, and draw everything. */
function show(patternText, exceptionsText) {
  const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const pattern = parsePattern(parseCsv(patternText, PATTERN_FILE, ["day", "type"], ["from", "to"]));
  const exceptions = parseExceptions(parseCsv(exceptionsText, EXCEPTIONS_FILE, ["date", "type"], ["note"]));
  const months = Array.from({length: 12}, (_unused, i) => new Date(today.getFullYear(), today.getMonth() + i, 1));
  const days = months.flatMap(month => Array.from({length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()},
                                                  (_unused, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)));
  const resolved = resolve(pattern.rows, exceptions.rows, days);
  const counts = new Map();
  for (const [key, {type}] of resolved) {
    if (key < iso(today)) continue;  // counts start today
    const counted = CATEGORIES[type].countAs ?? type;
    counts.set(counted, (counts.get(counted) ?? 0) + 1);
  }
  render(months, resolved, today);
  renderLegend(counts);
  renderProblems([pattern, exceptions].flatMap(parsed => parsed.problems.sort((a, b) => a.line - b.line)));  // by file, then line
  $("loaded").textContent = `Last loaded ${now.toLocaleTimeString([], TIME_FORMAT)}`;
  $("calendar").hidden = false;
}


/** Build an Error carrying an HTTP status (or "network"), so callers can react to 401s. */
function failure(message, status) {
  return Object.assign(new Error(message), {status});
}


/**
 * Fetch one CSV's text, from the GitHub contents API or (in ?local= dev mode) from the same origin.
 * :param token: str or null. Fine-grained PAT; unused in local mode.
 * :param file: str. pattern.csv or exceptions.csv.
 * :return: Promise of str. The file's text. Rejects with a user-facing message and a status.
 */
async function loadFile(token, file) {
  const path = [...SETTINGS.dir.split("/").filter(Boolean), file].join("/");
  const {owner, repo, ref} = SETTINGS;
  const url = LOCAL !== null ? `${LOCAL}${file}`
    : `https://api.github.com/repos/${owner}/${repo}/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref)}`;
  const headers = LOCAL !== null ? {}
    : {Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28"};
  let response;
  try {
    response = await fetch(url, {headers, cache: "no-store"});
  } catch {
    throw failure("Couldn't reach GitHub. Check your connection.", "network");
  }
  if (response.ok) return response.text();
  const status = response.status;
  if (LOCAL !== null) throw failure(`${url}: HTTP ${status}`, status);
  if (status === 401) throw failure("Token is invalid or expired.", status);
  if (status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
    const time = new Date(response.headers.get("x-ratelimit-reset") * 1000).toLocaleTimeString([], TIME_FORMAT);
    throw failure(`GitHub rate limit reached. Try again after ${time}`, status);
  }
  if (status === 403) throw failure(`${file}: Token doesn't have permission to read this repo.`, status);
  if (status === 404) {
    throw failure(`Couldn't find ${owner}/${repo}/${path} on ${ref}. `
                  + "Check the config, and that the token has access to this repo.", status);
  }
  throw failure(`${file}: GitHub returned HTTP ${status}.`, status);
}


/** Switch between the token card and the calendar view; message is shown on the card (e.g. after a 401). */
function showTokenCard(message = "") {
  document.body.dataset.view = "token";
  $("token-error").textContent = message;
  $("token-input").focus();
}


/** Load both files and draw the calendar, or route errors to the token card or the message banner. */
async function refresh() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (LOCAL === null && token === null) return showTokenCard();
  document.body.dataset.view = "calendar";
  $("message").hidden = true;
  let texts;
  try {
    texts = await Promise.all([PATTERN_FILE, EXCEPTIONS_FILE].map(file => loadFile(token, file)));
  } catch (e) {
    if (e.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      return showTokenCard(e.message);
    }
    $("message").textContent = e.message;  // the last rendered calendar, if any, stays visible
    $("message").hidden = false;
    return;
  }
  show(...texts);
}


/** Wire up the buttons and token form, then load. */
function init() {
  $("token-repo").textContent = `${SETTINGS.owner}/${SETTINGS.repo}`;
  $("theme").value = document.documentElement.dataset.theme;
  $("theme").addEventListener("change", event => {
    document.documentElement.dataset.theme = event.target.value;
    localStorage.setItem(THEME_KEY, event.target.value);
  });
  $("print").addEventListener("click", () => window.print());
  $("reload").addEventListener("click", refresh);
  $("forget").addEventListener("click", () => {
    localStorage.removeItem(TOKEN_KEY);
    $("calendar").hidden = true;  // don't leave data on screen once the token is gone
    showTokenCard();
  });
  $("token-card").addEventListener("submit", event => {
    event.preventDefault();
    localStorage.setItem(TOKEN_KEY, $("token-input").value.trim());
    $("token-input").value = "";  // never keep the token in the DOM after saving
    refresh();
  });
  refresh();
}


init();
