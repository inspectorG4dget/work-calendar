# Work calendar

A printable, year-at-a-glance calendar of work days and time off: one dot per day, one row per month, starting with the
current month. It's a static page (HTML, CSS and JS, with no build step and no third-party code) that reads its data from
a **private** GitHub repo using a fine-grained token you paste into the page once per browser.

This repo holds only code. The data lives in the private repo `work-calendar-data`.

## Setup

### 1. The data repo

Create a **private** repo named `work-calendar-data` containing `pattern.csv` and `exceptions.csv` at its root (formats below).

### 2. A fine-grained token

GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token:

- Repository access: **Only select repositories** → `work-calendar-data`
- Permissions → Repository permissions → **Contents: Read-only** (Metadata: read-only is added automatically)
- Expiration: e.g. 1 year

Paste it into the page when asked. It's kept in that browser's `localStorage` only. **Forget token** removes it.

### 3. GitHub Pages

This repo must be **public** for Pages on the free plan (it contains no personal data).

Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: `main`, folder `/ (root)` → Save.
The site appears at `https://<user>.github.io/work-calendar/`.

Serve it as a project page like this, not from a shared `<user>.github.io` root with other projects: the token in
`localStorage` is readable by any script on the same origin.

## Data format

Both files: UTF-8 CSV with a header row. Columns are matched by header name (any order, any case). Blank lines and lines
starting with `#` are ignored. Quote fields containing commas (`"like, this"`). Dates are `YYYY-MM-DD`.

### `pattern.csv`: the weekly pattern

| Column | Required | Meaning |
|---|---|---|
| `day` | yes | One weekday: `mon`…`sun` or the full name |
| `type` | yes | A category key (below) |
| `from` | no | First date this row applies (blank = no start) |
| `to` | no | Last date this row applies (blank = no end) |

If several rows match a day, the **last one wins**, so add a dated row at the bottom to change the pattern from some date.

```csv
day,type,from,to
mon,office,2027-01-01,
fri,wfh,2027-01-01,
sat,weekend,,
sun,weekend,,
```

### `exceptions.csv`: specific days

| Column | Required | Meaning |
|---|---|---|
| `date` | yes | One day per row |
| `type` | yes | A category key (below) |
| `note` | no | Shown in the hover tooltip only, never printed |

Exceptions override the pattern. If a date appears twice, the later row wins and a warning is shown.

```csv
date,type,note
2027-01-01,holiday,New Year's Day
2027-03-01,pto,
```

### How a day's category is chosen

Default (`weekend` on Sat/Sun, `none` on weekdays) → last matching `pattern.csv` row → `exceptions.csv` row.

### Categories

| Key | Shown as | Counted in legend |
|---|---|---|
| `office` | teal | |
| `weekend` | gray | |
| `holiday` | gray, white center | yes |
| `wfh` | blue | |
| `prenatal` | pink | yes |
| `wfh-prenatal` | blue, pink center | adds to the prenatal count |
| `pto` | green | yes |
| `parental` | green, pink center | yes |
| `none` | red: a weekday nothing covers | |

Counts run from today to the end of the window. Colors and labels are in `CATEGORIES` at the top of `app.js`.

Bad rows are skipped and listed under **Data problems** below the calendar (hidden when printing).

## Config

`CONFIG` at the top of `app.js` sets `owner`, `repo`, `dir` (the folder in the data repo, blank = root) and `ref`. Each can be
overridden with a URL parameter, e.g. `?ref=planning`.

## Local development

```sh
ln -s ../work-calendar-data local   # gitignored; or copy the CSVs into local/
python3 -m http.server
```

Open `http://localhost:8000/?local=local/` to load the CSVs from `local/` without a token. `?local=` needs a server:
browsers block `fetch` from `file://`. Opening `index.html` directly from disk works for the normal token flow.

## Printing

Use **Print**. Printing is always light, even when the toolbar's theme selector is on Dark. The page is set to landscape and fits one sheet (Letter or A4, following the browser's paper setting).
Enable "Background graphics" if your browser doesn't print the colors.
