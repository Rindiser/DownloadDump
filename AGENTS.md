# AGENTS.md

Guide for AI coding agents working in this repository. Read this before changing code.

## What this project is

DownloadDump is a Node.js (CommonJS) pipeline that downloads and prepares natural history collection data for the NHM portal web project (https://github.com/gunnhilm/NHM-portaler-2). The source data comes from two collection systems:

- **MUSIT**: the Natural History Museum's collection database dump.
- **COREMA**: a dump in Darwin Core Archive form (multiple CSV files per dataset, with `coreid` linking extension tables such as `multimedia`, `permit`, `preparation`, `resourcerelationship`).

The pipeline downloads the dumps, extracts them, loads them into SQLite, validates and enriches the records, computes statistics, and writes files the portal reads. Comments and some identifiers are in Norwegian; keep that style when editing nearby code.

Package description: "Download av MUSIT & COREMA dumpen til server".

## Repository layout

```
src/
  downloadAndProcessDumps.js  Entry point: fetch all museums, then build SQLite
  fetchApp.js                 Downloads and unzips dumps (node-fetch, adm-zip)
  sqliteCode_functions.js     Creates tables, imports CSVs, builds the main table (sqlite3, csv-parser, papaparse)
  produceStats.js             Builds statistics from the data (uses statObject.json)
  statObject.json             Template for the statistics object
  prodOrTest.js               Chooses the target directory: test vs prod
  utils/
    checkCoords/              Checks coordinates against Norwegian municipality polygons (@turf/turf, geonorge API)
    musitGeo/kommuneRegister.js  Municipality register
    personID/personID.js      Person/collector identification
    compare/compare.js        Comparison of COREMA vs MUSIT names (has a large .xlsx and .txt outputs)
statObject.json               Duplicate of the statistics template at the root (check before editing either)
DownloadDump.docx             Developer documentation of the functions in src/ (Norwegian). Summarised below; it can drift from the code, so check function names in src/ first.
```

## Important: files and data live outside this repo

Much of the runtime state is **not** in git. Do not try to create or commit it.

- `src/prodOrTest.js` returns `../../test/src` relative to `src/` (a sibling project). The other option, `../../portal/src`, is commented out. Switching environments means editing this one function.
- `fetchApp.js` and `sqliteCode_functions.js` also require modules named `utils/fileListNhm`, `utils/fileListTmu`, `utils/fileListUm`, `utils/fileListNbh` from that base path. These define which files to download. **They are not in this repository.** The README refers to `utils/fileList.json`, which also does not exist here.
- Data directories are resolved with `path.join(__dirname, ...)` from `src/`, so they sit outside the repo, up the directory tree (`../../` is the parent of the repo; `../../../` is one level further up for `coremaDumper/` in `fetchApp.js`). Check the `path.join` calls before assuming a location:
  - `coremaDumper/`, `coremaDumper_forPortal/`, `musitDumps/`, `sqliteDatabases/`
  - `<basePath>/data/nhm/` for outfiles (inside the test/prod base path)
- `.gitignore` excludes `data/`, `*.zip`, `*.geojson`, `*.txt`, `*.xlsx`, `*.csv`, `node_modules/`, `utils/BG`, `utils/compare`. Note that `src/utils/checkCoords/testOcc.txt` and `src/utils/compare/*.txt` / `.xlsx` are present in the working tree; treat them as local data, not source.

When a path or module cannot be found, the cause is almost always this external layout. Ask the user where the sibling directories are rather than creating them with guessed contents.

## Pipeline in detail (from DownloadDump.docx)

1. **Download:** `fetchApp.getFilesAllMuseum()` calls `download(fileList)` for each museum, downloads the dump and unzips it.
2. **SQLite:** `sqliteCode.mainSQLiteFunction(update)` imports the dumps into per-collection SQLite databases.
3. **Stitch:** for each collection, the MUSIT record and its COREMA (Darwin Core Archive) data are joined into one output file.
   - `runMusitCoremaStitch(collection, musitFile, coremaFolder, outfile, basedOn, update)`: collections in both MUSIT and COREMA. `basedOn` (`'musit'` or `'corema'`) chooses which side is the starting point.
   - `runCoremaStitch(collection, coremaFile, coremaFolder, outfile, update)`: COREMA-only collections (e.g. birds), no MUSIT main file.
   - Fungi and lichens are special: the MUSIT fungus and lichen dumps are concatenated (`makeNewMycFile`) to stitch against COREMA, where both groups are in the same files.
4. **Incremental updates:** `update` is either `'update'` (only new or changed records, based on last-modified dates) or `'empty_fill'` (clear and reload everything). Only changed rows are re-processed in `update` mode:
   - `makeFileOnlyNew` keeps MUSIT records modified since the latest `modified` value in the table.
   - `makeOtherFileOnlyNew` keeps COREMA extension records whose parent `simpledwc` record has changed.
   - `deleteFromTable` clears a table; it is not used for normal incremental updates.
5. **Helpers:**
   - `changeEncoding`: strips double quotes and header lines containing `:`, converts (possibly UTF-8-BOM) files to UTF-8.
   - `fillTable`: fills a table, deleting rows to be updated first.
   - `createViewMusitRel` / `createViewCoremaFields`: SQLite views that link MUSIT to COREMA through `relatedResourceID`, and combine the COREMA files.
   - `itemToArraysOnSameLine`: puts multiple COREMA items for one object on one line.
   - `removeCoremaDuplicates`: merges duplicate COREMA rows for one MUSIT object. These happen when a MUSIT object was entered twice as accessions instead of items.
   - `mapElementToColumns`: turns records into output text columns.

Note: the docx mentions `findLastModified(db, tableName)`, which I could not find in `src/`. The last-modified lookup may be under another name, so check before relying on it.

## Running

Requirements: Node.js and npm. Install dependencies with `npm install`.

Scripts from `package.json`:

| Script | What it runs | Notes |
|---|---|---|
| `npm run main` | `src/downloadAndProcessDumps.js` | Main pipeline: download all museums, then SQLite processing. Uses `--max-old-space-size=8096`. |
| `npm run sql` | `src/sqliteCode_functions.js` | SQLite step on its own. |
| `npm run st` | `src/produceStats.js` | Statistics. |
| `npm start` | `src/app.js` | **Broken: `src/app.js` does not exist.** The README says to use `npm run start`; that is the same broken script. |
| `npm run fe`, `dc`, `stm`, `sort`, `add`, `id`, `adb`, `GBiF`, `cc`, `nk` | `nodemon` on utilities under `src/utils/` | Dev/one-off utilities. `fe` runs `fetchApp.js`. Several of these need the external data layout. |

Notes on running:

- These scripts download large files, hit the network, and write into the parent directories. Do not run `npm run main` or the download code to "test" a change unless the user asks. Prefer reading and static checks.
- `checkCoords` calls `https://ws.geonorge.no/kommuneinfo/v1/...` (municipality info, neighbours, areas). That is a live external service.
- `fetchApp.js` has a `controller` (AbortController) at module scope and some download calls are commented out (`download(fileListNhm)`, `downloadIPT(...)`). Only `downloadCorema(fileListNhm)` is active in the block I reviewed. Check before assuming what runs.
- **Import side effects:** `src/fetchApp.js` calls `getFilesAllMuseum()` at module load (line ~233), and `src/sqliteCode_functions.js` calls `mainSQLiteFunction(update)` at module load (line ~1494). Simply `require`-ing either file starts real downloads or SQLite processing. `downloadAndProcessDumps.js` requires both, so the pipeline may run more than once. Do not add new top-level calls, and do not require these modules from a test or a utility without understanding this.

## Tests and verification

There is **no test suite** and no lint config. Verify changes by:

1. Reading the code path end to end.
2. `node --check <file>` for syntax.
3. Running a narrow script against a small local sample, only with the user's agreement.

## Known problems (do not "fix" silently)

- `npm start` and the README's "npm run start" point to a missing `src/app.js`.
- README refers to `utils/fileList.json`; the code uses `utils/fileListNhm` / `Tmu` / `Um` / `Nbh` modules.
- `src/prodOrTest.js` has the test path active and prod commented out. Be careful: changing it changes where data is read and written.
- `src/sqliteCode_functions.js` has duplicated `CREATE TABLE` blocks (one with `approvedDate`, one with `approvedDAte`) and both `CREATE TABLE` and `CREATE TABLE IF NOT EXISTS` variants for the main table. Keep column names consistent with the portal's expectations.
- `fetchApp.js`, `produceStats.js`, and others have `console.log` debugging output and commented-out code blocks. Leave unrelated code alone.
- Dependency state: the last commit removed `xlsx` and downgraded `sqlite3` to `5.0.2`. `package.json` and `package-lock.json` had uncommitted changes when this file was written. Check `git status` and `git diff` before touching dependencies.

## Conventions

- CommonJS (`require` / `module.exports`), not ES modules.
- Plain `async`/`await`, `node-fetch` v2, `chalk` v4 for coloured console output.
- Path handling uses `path.join` with `__dirname`. Keep it that way so the test/prod switch keeps working.
- Commit messages in git history are short and imperative or descriptive (e.g. "fixing bugs", "Remove xlsx dependency and downgrade sqlite3 to version 5.0.2."). Match that.
- Keep changes minimal and local. This is a working data pipeline run by a museum, not a library.

## Data safety

- The data is museum collection data, and may contain personal names (collectors, identifiers). Do not copy records into commits, issues, logs you share, or external requests.
- Do not commit anything listed in `.gitignore` or any generated database, CSV, zip, or output.
- Do not send record contents to external services. The only external calls in the code are the geonorge coordinate lookups and the dump downloads.

## When unsure

Ask the user. Specifically ask about: the location of the sibling `test/src` / `portal/src` directories, the missing `fileList*` modules, which environment (test or prod) a change should target, and whether a download or database run is wanted.
