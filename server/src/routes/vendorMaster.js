/**
 * Vendor Master: every vendor the HIS vendor master has ever listed, once
 * each, with its latest details -- the correct data the HIS vs FOCUS Reco
 * holds FOCUS to.
 *
 *   GET   /api/vendor-master/rows   the master, filtered and paged
 *   PATCH /api/vendor-master/:id    change a vendor's details
 *
 * The details are the HIS file's, filled by each reco run's vendor master file
 * (see applyVendorMaster in services/vendorMaster.js), and nothing here removes
 * them. A value typed over one of them on the screen (a row's Edit, then Save)
 * is kept beside it, in vendor_master.edits, and read in its place everywhere
 * -- the file's own still shown beneath it, and a later file never overwriting
 * it. Supply Type, Inter and the Address are the screen's own, which no file
 * carries.
 */
import express from 'express';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireScreen } from '../middleware/auth.js';
import { asyncHandler, tablesNotMigrated } from '../middleware/error.js';
import { logActivity } from '../services/activityLog.js';
import { msmeNumberOf, msmeStatusOf, shownDetails } from '../services/vendorMaster.js';
import { MSME_STATUS_LABELS, msmeChoice } from '../services/vendorMsme.js';

export const vendorMasterRouter = express.Router();

vendorMasterRouter.use(requireAuth, requireScreen('vendor-master'));

const MAX_PAGE_SIZE = 200;

/**
 * The views the screen's cards select: every vendor (the default), the ones
 * with no STATUS, or one STATUS value as the files spell it -- which values
 * there are is the files' to say, so any other `view` is taken as one.
 */
const ALL_VIEW = 'ALL';
const NO_STATUS_VIEW = 'NO_STATUS';

/** "Vendor  Code" -> "VENDORCODE": a column name as the parser matches it. */
const token = (label) => String(label ?? '').toUpperCase().replace(/\s+/g, '');

/**
 * File columns kept in the master but not shown as columns of their own, by
 * token. CREATED_DATE is when the vendor was set up in HIS, which nobody
 * reading this screen needs. ADDRESS is shown -- as the Address column's
 * starting value, until one is saved there (see HIS_ADDRESS) -- but not twice.
 * Neither can be typed over: only what is shown is.
 */
const HIDDEN_COLUMNS = ['CREATED_DATE', 'ADDRESS'];

/** The HIS file's own address column, by token -- the Address column's default. */
const HIS_ADDRESS = 'ADDRESS';

/**
 * The column every file and every GRN finds a vendor by, by token: shown, and
 * never typed over -- a vendor with another code would be another vendor.
 */
const CODE_COLUMN = 'VENDOR_CODE';

/** The longest value a column can be typed over with. */
const CELL_MAX = 500;

/** A value as the file's are kept: a blank, or a missing column, as null; anything else as text. */
const fileValue = (value) => (value === undefined || value === null || value === '' ? null : String(value));

/**
 * A value typed on the screen as the file's values are read (cellText in
 * excelParser.js): runs of spaces folded to one, trimmed, and nothing left
 * read as a blank (null).
 */
const typedValue = (raw) => String(raw ?? '').replace(/\s+/g, ' ').trim() || null;

/**
 * The details picked by hand on the screen, each from a dropdown, by the name
 * the API uses: the column it is kept in, what the screen calls it, and the
 * values it can take, as stored, with how each reads. Not the HIS file's, so
 * applying a file never touches them. See vendor_master in schema.sql.
 *
 * Neither can be cleared: a vendor always has one of the values, Regular and
 * No until somebody picks otherwise (the columns' defaults).
 */
const PICKED = {
  supplyType: { column: 'supply_type', label: 'Supply Type', values: { REGULAR: 'Regular', STENTS: 'Stents' } },
  inter: { column: 'inter', label: 'Inter', values: { NO: 'No', YES: 'Yes' } },
};

/**
 * The address typed on the screen for printing -- free text rather than a
 * choice, at most ADDRESS_MAX characters. Empty clears it, which hands the
 * screen back to the HIS file's own ADDRESS. See vendor_master.address.
 */
const ADDRESS = { column: 'address', label: 'Address' };
const ADDRESS_MAX = 1000;

/** The `view` query parameter as one of the views above, or a STATUS key. */
function parseView(value) {
  const text = String(value ?? '').trim();
  if (text === '' || text === ALL_VIEW) return ALL_VIEW;
  if (text === NO_STATUS_VIEW) return NO_STATUS_VIEW;
  return text.toUpperCase();
}

/**
 * Push the search parameters and return their SQL, or null when nothing was
 * typed.
 *
 * Every column shown is searched, not a chosen few: the point of keeping the
 * whole master is that a vendor can be found by whatever is known about it --
 * an IFSC, a city, a drug licence -- and so is its supply type. A hidden column
 * is not, or a vendor could match on a value the screen does not show; for the
 * same reason a value typed over the file's is searched in its place. Each
 * value is matched on its own, so a term cannot match across the edge of two.
 */
function searchFilter(term, params, hidden, hisAddressColumn) {
  const trimmed = String(term || '').trim();
  if (!trimmed) return null;
  params.push(`%${trimmed.replace(/[\\%_]/g, '\\$&')}%`);
  const like = `$${params.length}`;
  params.push(hidden);
  const hiddenParam = `$${params.length}`;
  // The Address column as it reads: the saved address, else the HIS one --
  // hidden as a column of its own, but still what the screen shows.
  let address = 'address';
  if (hisAddressColumn) {
    params.push(hisAddressColumn);
    address = `COALESCE(address, data->>$${params.length})`;
  }
  return `(EXISTS (SELECT 1 FROM jsonb_each_text(data || edits) AS kv
                    WHERE kv.value ILIKE ${like} AND NOT (kv.key = ANY(${hiddenParam}::text[])))
           OR supply_type ILIKE ${like}
           OR ${address} ILIKE ${like})`;
}

/**
 * The last file applied to the master, for the screen's "last updated" line,
 * or null before any has been. Read from vendor_master_applies, which records
 * each file the master took in.
 *
 * `rebuiltOnly` is true while no file read whole has ever been applied -- only
 * runs from before the master existed, rebuilt from the columns the reco
 * keeps -- so the screen can say why columns are missing.
 */
async function lastApply() {
  const { rows } = await query(
    `SELECT a.run_id, a.file_name, a.sheet_name, a.run_uploaded_at, a.added, a.updated, a.unchanged,
            a.skipped, u.full_name AS uploader_name, u.username AS uploader_username,
            NOT EXISTS (SELECT 1 FROM vendor_master_applies f WHERE f.full_file) AS rebuilt_only
       FROM vendor_master_applies a
       LEFT JOIN users u ON u.id = a.uploaded_by
      ORDER BY a.applied_at DESC, a.id DESC
      LIMIT 1`,
  );
  const apply = rows[0];
  if (!apply) return null;
  return {
    runId: apply.run_id,
    fileName: apply.file_name,
    sheetName: apply.sheet_name,
    uploadedAt: apply.run_uploaded_at,
    uploadedBy: apply.uploader_name || apply.uploader_username || null,
    added: apply.added,
    updated: apply.updated,
    unchanged: apply.unchanged,
    skipped: apply.skipped,
    rebuiltOnly: apply.rebuilt_only,
  };
}

/**
 * GET /api/vendor-master/rows?view=&q=&msme=&page=&pageSize=&all=
 *
 * `view` is one of the cards (ALL by default); `q` is the search box; `msme`
 * is the MSME dropdown, as on the GRN screens -- ELIGIBLE, NOT_ELIGIBLE or
 * NON_MSME, anything else every vendor (msmeChoice in services/vendorMsme.js).
 * `all=1` drops the paging, for the export. Rows come in vendor code order,
 * each as its `cells` in the order of `headers`.
 *
 * `statuses` are the cards past the first: one per STATUS value the master
 * holds, each with its count under the search and the MSME dropdown. The set
 * comes from the whole master, so a card does not vanish when they leave it
 * empty.
 *
 * `headers` leaves out HIDDEN_COLUMNS. Each row carries its `supplyType`
 * (REGULAR or STENTS), `inter` (NO or YES), `address` (the one saved on the
 * screen for printing, or null), `hisAddress` (the HIS file's own ADDRESS,
 * which the Address column shows until one is saved) and `msmeStatus` (as the
 * GRN screens' MSME Status reads it -- "MSME - Eligible", "MSME - Not
 * Eligible" or "Non-MSME" -- or null before a migration has worked it out)
 * beside its cells.
 *
 * `cells` are the details as shown: a value typed over the file's on the
 * screen in its place. `his` has the file's own value for each of those, by
 * its index in `cells` -- `{ "5": "ABCDE1234F" }`, null for a blank -- and is
 * empty for a vendor with none. The cards, the search and the export all go by
 * `cells`.
 */
vendorMasterRouter.get(
  '/rows',
  asyncHandler(async (req, res) => {
    const { rows: columnRows } = await query('SELECT name FROM vendor_master_columns ORDER BY position, name');
    const hidden = columnRows.map((c) => c.name).filter((name) => HIDDEN_COLUMNS.includes(token(name)));
    const headers = columnRows.map((c) => c.name).filter((name) => !hidden.includes(name));
    const hisAddressColumn = columnRows.map((c) => c.name).find((name) => token(name) === HIS_ADDRESS) ?? null;

    // The cards read the STATUS column, wherever the files put it -- as shown,
    // a value typed over the file's in its place: trimmed and upper-cased, or
    // NULL. Pushes the column name only where the SQL uses it -- a parameter
    // the statement never names is an error.
    const statusColumn = headers.find((name) => token(name) === 'STATUS');
    const statusOf = (params) => {
      if (!statusColumn) return 'NULL::text';
      params.push(statusColumn);
      return `NULLIF(upper(btrim((data || edits)->>$${params.length})), '')`;
    };

    const view = parseView(req.query.view);
    const wantsAll = req.query.all === '1';

    // The MSME dropdown: one MSME Status, or every vendor. msme_status is
    // worked out from the details as shown (`data || edits`), as `cells` are.
    const msme = msmeChoice(req.query.msme);
    const msmeOf = (params) => {
      params.push(msme);
      return `msme_status = $${params.length}`;
    };

    // --- The cards: per status, under the search and the MSME dropdown.
    const countParams = [];
    const countStatus = statusOf(countParams);
    const countScope = [
      searchFilter(req.query.q, countParams, hidden, hisAddressColumn),
      msme && msmeOf(countParams),
    ].filter(Boolean);
    const { rows: statusRows } = await query(
      `SELECT ${countStatus} AS status, COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE ${countScope.length > 0 ? countScope.join(' AND ') : 'TRUE'})::int AS n
         FROM vendor_master
        GROUP BY 1
        ORDER BY 1 NULLS LAST`,
      countParams,
    );
    const statuses = statusRows.map((r) => ({ key: r.status ?? NO_STATUS_VIEW, count: r.n }));
    const vendorCount = statusRows.reduce((sum, r) => sum + r.total, 0);

    // --- The rows: view, search and MSME.
    const params = [];
    const where = [];
    if (view === NO_STATUS_VIEW) {
      where.push(`${statusOf(params)} IS NULL`);
    } else if (view !== ALL_VIEW) {
      const status = statusOf(params);
      params.push(view);
      where.push(`${status} = $${params.length}`);
    }
    const search = searchFilter(req.query.q, params, hidden, hisAddressColumn);
    if (search) where.push(search);
    if (msme) where.push(msmeOf(params));
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const { rows: totalRows } = await query(`SELECT COUNT(*)::int AS n FROM vendor_master ${whereSql}`, params);
    const total = totalRows[0].n;

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize) || 20));

    const { rows } = await query(
      `SELECT id, data, edits, supply_type, inter, address, msme_status FROM vendor_master ${whereSql} ORDER BY code_key
       ${wantsAll ? '' : `LIMIT $${params.length + 1} OFFSET $${params.length + 2}`}`,
      wantsAll ? params : [...params, pageSize, (page - 1) * pageSize],
    );

    return res.json({
      lastApply: await lastApply(),
      vendorCount,
      headers,
      // Where the two columns every row is read by stand, so the screen can
      // hold them at the left edge; -1 when no file has had such a column.
      codeIndex: headers.findIndex((h) => token(h) === 'VENDOR_CODE'),
      nameIndex: headers.findIndex((h) => token(h) === 'VENDOR_NAME'),
      view,
      counts: { [ALL_VIEW]: statuses.reduce((sum, s) => sum + s.count, 0), statuses },
      rows: rows.map((r) => {
        const shown = shownDetails(r.data, r.edits);
        const typed = r.edits ?? {};
        return {
          id: r.id,
          supplyType: r.supply_type,
          inter: r.inter,
          address: r.address,
          hisAddress: hisAddressColumn ? r.data?.[hisAddressColumn] ?? null : null,
          msmeStatus: MSME_STATUS_LABELS[r.msme_status] ?? null,
          cells: headers.map((h) => shown[h] ?? null),
          his: Object.fromEntries(
            headers.flatMap((h, i) => (Object.hasOwn(typed, h) ? [[i, r.data?.[h] ?? null]] : [])),
          ),
        };
      }),
      total,
      ...(wantsAll ? {} : { page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }),
    });
  }),
);

/**
 * The log's line for one save: a single change in the words the dropdowns and
 * the address have always been logged in, several by name -- or by count, past
 * three. `changes` are `{ label, to }`.
 */
function changeSummary(changes, code, name) {
  const vendor = `${code}${name ? ` (${name})` : ''}`;
  if (changes.length === 1) {
    const [{ label, to }] = changes;
    if (to == null) return `Cleared ${label} of ${vendor}`;
    const picked = Object.values(PICKED).some((spec) => spec.label === label);
    return picked ? `Set ${label} of ${vendor} to ${to}` : `Updated ${label} of ${vendor}`;
  }
  const labels = changes.map((c) => c.label);
  const named =
    labels.length <= 3 ? `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}` : `${labels.length} details`;
  return `Updated ${named} of ${vendor}`;
}

/**
 * PATCH /api/vendor-master/:id
 *   { supplyType?: 'REGULAR' | 'STENTS', inter?: 'NO' | 'YES', address?: string | null,
 *     cells?: { [column]: string | null }, revert?: [column] }
 *
 * Change a vendor's details -- whichever the body names, all in one go: a
 * dropdown sends its one value the moment it is picked, and a row's Save sends
 * everything changed on the row.
 *
 * Supply Type and Inter cannot be cleared: a vendor always has one of the
 * values. Address can: empty or null goes back to the HIS file's own ADDRESS.
 * All three are kept in columns of their own, which applying a HIS file never
 * touches, so a later reco cannot undo them.
 *
 * `cells` types over the HIS file's own values, by the names the screen heads
 * its columns with (`headers` from GET /rows): any column shown but
 * VENDOR_CODE. A value is read as the file's are (typedValue), so empty is a
 * blank. One equal to the file's own is not kept -- the column follows the file
 * again -- and any other, of at most CELL_MAX characters, is kept in
 * vendor_master.edits, which no file overwrites.
 *
 * `revert` names columns to put back to the HIS file: their typed values go,
 * whatever the file holds by now. The screen sends it for a box put back to
 * the file value it showed -- which a newer file may have replaced since the
 * page loaded, so sending that value in `cells` would keep the older one as a
 * typed value. A column is in one of the two, not both.
 *
 * The vendor's MSME number and MSME Status (msme_no and msme_status, which the
 * GRN screens read) are worked out again from what is now shown -- the status
 * from ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY, so correcting either here moves
 * the vendor between the MSME dropdown's choices.
 *
 * Open to anyone given this screen, like the rest of it. Each save that
 * changes something is one log entry, with every change and what it was.
 */
vendorMasterRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Unknown vendor.' });
    }
    const body = req.body ?? {};

    // The fields the body names, each checked against its own list.
    const picks = [];
    for (const [field, spec] of Object.entries(PICKED)) {
      if (!(field in body)) continue;
      const raw = body[field];
      const value = raw == null || raw === '' ? null : String(raw).trim().toUpperCase();
      if (value === null || !(value in spec.values)) {
        return res.status(400).json({ error: `${spec.label} must be ${Object.values(spec.values).join(' or ')}.` });
      }
      picks.push({ spec, value });
    }
    // The address: free text, its line breaks kept as typed. Empty clears it.
    let address = null;
    if ('address' in body) {
      const raw = body.address;
      if (raw != null && typeof raw !== 'string') {
        return res.status(400).json({ error: 'Address must be text.' });
      }
      const value = (raw ?? '').replace(/\r\n?/g, '\n').trim();
      if (value.length > ADDRESS_MAX) {
        return res.status(400).json({ error: `Address can be at most ${ADDRESS_MAX} characters.` });
      }
      address = { spec: ADDRESS, value: value || null };
    }
    // The file's columns, by name -- typed over (cells) or put back (revert):
    // only those the screen shows, and never the code. Each is
    // `{ column, value }` or `{ column, revert: true }`.
    const cells = [];
    if ('cells' in body || 'revert' in body) {
      const given = 'cells' in body ? body.cells : {};
      if (!given || typeof given !== 'object' || Array.isArray(given)) {
        return res.status(400).json({ error: 'cells must name each column to change, with its new value.' });
      }
      const putBack = 'revert' in body ? body.revert : [];
      if (!Array.isArray(putBack) || putBack.some((column) => typeof column !== 'string')) {
        return res.status(400).json({ error: 'revert must list the columns to put back to the HIS file.' });
      }
      const { rows: columnRows } = await query('SELECT name FROM vendor_master_columns');
      const shownColumns = new Set(
        columnRows.map((c) => c.name).filter((name) => !HIDDEN_COLUMNS.includes(token(name))),
      );
      // Why `column` cannot be named here, or null when it can.
      const refusal = (column) => {
        if (token(column) === CODE_COLUMN) {
          return `${column} cannot be changed: every file and every GRN finds the vendor by it.`;
        }
        if (!shownColumns.has(column)) return `The Vendor Master has no column ${column} to change.`;
        return null;
      };
      for (const [column, raw] of Object.entries(given)) {
        const refused = refusal(column);
        if (refused) return res.status(400).json({ error: refused });
        if (raw != null && typeof raw !== 'string' && typeof raw !== 'number') {
          return res.status(400).json({ error: `${column} must be text.` });
        }
        cells.push({ column, value: typedValue(raw) });
      }
      for (const column of new Set(putBack)) {
        const refused = refusal(column);
        if (refused) return res.status(400).json({ error: refused });
        if (Object.hasOwn(given, column)) {
          return res.status(400).json({ error: `${column} cannot be both changed and put back.` });
        }
        cells.push({ column, revert: true });
      }
    }
    if (picks.length === 0 && !address && cells.length === 0) {
      return res.status(400).json({
        error: `Nothing to change: send ${[...Object.keys(PICKED), 'address', 'cells', 'revert'].join(', ')}.`,
      });
    }

    const outcome = await withTransaction(async (client) => {
      // The table lock the UPDATE below takes anyway, taken before the row's.
      // A reco applying a file holds the master in SHARE ROW EXCLUSIVE (see
      // lockMaster in services/vendorMaster.js); with the row locked first, this
      // and a reco arriving in between would each wait for the other.
      await client.query('LOCK TABLE vendor_master IN ROW EXCLUSIVE MODE');
      const { rows } = await client.query(
        'SELECT id, vendor_code, data, edits, supply_type, inter, address FROM vendor_master WHERE id = $1 FOR UPDATE',
        [id],
      );
      const before = rows[0];
      if (!before) return null;

      const data = before.data ?? {};
      const shownBefore = shownDetails(data, before.edits);
      const edits = { ...(before.edits ?? {}) };
      // Each change as the log reads it: what the screen showed, and shows now.
      const changes = [];
      for (const { column, value, revert } of cells) {
        const file = fileValue(data[column]);
        // Put back, or typed back: the file's own value is no typed value of
        // the screen's, and is let through at any length -- CELL_MAX is for
        // what is typed.
        const to = revert ? file : value;
        if (to === file) delete edits[column];
        else if (to !== null && to.length > CELL_MAX) return { tooLong: column };
        else edits[column] = to;
        const was = fileValue(shownBefore[column]);
        if (was !== to) changes.push({ label: column, from: was, to });
      }
      for (const { spec, value } of picks) {
        const was = before[spec.column];
        if (was !== value) changes.push({ label: spec.label, from: spec.values[was] ?? was, to: spec.values[value] });
      }
      if (address && (before.address ?? null) !== address.value) {
        changes.push({ label: ADDRESS.label, from: before.address ?? null, to: address.value });
      }

      const params = [id];
      const sets = [];
      for (const { spec, value } of address ? [...picks, address] : picks) {
        params.push(value);
        sets.push(`${spec.column} = $${params.length}`);
      }
      if (cells.length > 0) {
        const shownAfter = shownDetails(data, edits);
        params.push(JSON.stringify(edits));
        sets.push(`edits = $${params.length}::jsonb`);
        params.push(msmeNumberOf(shownAfter));
        sets.push(`msme_no = $${params.length}`);
        params.push(msmeStatusOf(shownAfter));
        sets.push(`msme_status = $${params.length}`);
      }
      const { rows: saved } = await client.query(
        `UPDATE vendor_master SET ${sets.join(', ')} WHERE id = $1
         RETURNING id, vendor_code, data, edits, supply_type, inter, address`,
        params,
      );
      return { row: saved[0], changes };
    });
    if (!outcome) return res.status(404).json({ error: 'That vendor is not in the Vendor Master.' });
    // Refused before anything was written; the transaction committed nothing.
    if (outcome.tooLong) {
      return res.status(400).json({ error: `${outcome.tooLong} can be at most ${CELL_MAX} characters.` });
    }

    const { row, changes } = outcome;
    if (changes.length > 0) {
      const name = fileValue(shownDetails(row.data, row.edits).VENDOR_NAME);
      logActivity(req, {
        action: 'VENDOR_UPDATE',
        target: row.vendor_code,
        summary: changeSummary(changes, row.vendor_code, name),
        details: {
          vendorCode: row.vendor_code,
          changes: Object.fromEntries(changes.map((c) => [c.label, { from: c.from, to: c.to }])),
        },
      });
    }

    return res.json({ id: row.id, supplyType: row.supply_type, inter: row.inter, address: row.address });
  }),
);

// Before `npm run migrate` has added vendor_master.edits, the screen says so
// rather than "Something went wrong".
vendorMasterRouter.use(tablesNotMigrated('The Vendor Master tables'));
