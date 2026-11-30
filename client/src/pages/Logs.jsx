/**
 * Activity logs: who did what, and when.
 *
 * The administrator's monitoring screen. Every action that changes something
 * -- an upload, a GRN sent to CSD or Records, a CSD stage move, a take-back,
 * Accounts receiving or forwarding a GRN, a date correction, an account or a
 * branch edited -- is written to the log by the server once it has gone
 * through (see services/activityLog.js). This screen reads it back, newest
 * first, with the filters to find one GRN's history or one person's day.
 *
 * Two logs, one screen: the hospitals' and OP Pharmacy's. The Select View
 * dropdown at the top says which of the two this is showing -- see SOURCES
 * below -- and everything under it is the one screen over whichever is chosen.
 *
 * Entries are kept for 90 days.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { exportLogs } from '../services/exporter.js';
import { singlePress } from '../services/press.js';
import PageSizeSelect, { usePageSize } from '../components/PageSize.jsx';
import Loading from '../components/Loading.jsx';
import TableFrame from '../components/TableFrame.jsx';
import ExportMenu, { keyedSheets, pickedItems } from '../components/ExportMenu.jsx';

/** Matches the other screens' search boxes. */
const SEARCH_DELAY_MS = 300;

/**
 * The two logs the Select View dropdown chooses between, and the few places
 * the screen words them differently.
 *
 * Which entries each holds is the server's to say (PHARMACY_ACTIONS in its
 * services/activityLog.js): OP Pharmacy's own actions are its log, and
 * everything else is the hospitals' -- their GRN work, and with it the entries
 * that belong to neither side (accounts, the vendor screens), which is the log
 * as this screen has always shown it. The categories follow: the server sends
 * the ones the chosen log is filed under, so OP Pharmacy's has no Users card.
 *
 *  - `deletedHint`, `deletedTitle`: what the Deleted card gathers. The same
 *    tracked deletions for both, of which OP Pharmacy has only its branches.
 *  - `emptyText`: the table's one line when the log has nothing in it at all.
 *
 * The choice lives in the URL (`?source=pharmacy`), as the CS Department
 * screen's does, so a link can open OP Pharmacy's log and a reload keeps it.
 * Anything unrecognised is the hospitals', which is what the screen has always
 * opened on.
 */
const HOSPITAL = 'hospital';
const PHARMACY = 'pharmacy';

const SOURCES = {
  [HOSPITAL]: {
    key: HOSPITAL,
    label: 'Hospital logs',
    deletedHint: 'uploads, files, vendor recos, users, branches',
    deletedTitle: 'Show only deleted uploads, files, HIS vs FOCUS recos, users and branches',
    emptyText: 'No activity recorded yet',
  },
  [PHARMACY]: {
    key: PHARMACY,
    label: 'Pharmacy logs',
    deletedHint: 'pharmacy branches',
    deletedTitle: 'Show only deleted pharmacy branches',
    emptyText: 'No OP Pharmacy activity recorded yet',
  },
};

/** Both logs, in the order the dropdown lists them. */
const SOURCE_OPTIONS = [SOURCES[HOSPITAL], SOURCES[PHARMACY]];

/** Each category's colour, borrowed from the existing card and pill tones. */
const CATEGORY_TONES = {
  UPLOAD: { stat: 'valid', pill: 'valid' },
  CSD: { stat: 'queued', pill: 'queued' },
  ACCOUNTS: { stat: 'approved', pill: 'approved' },
  RECORDS: { stat: 'received', pill: 'received' },
  DATES: { stat: 'pending', pill: 'pending' },
  USERS: { stat: 'dept', pill: 'admin' },
  CONFIG: { stat: 'missing', pill: 'diff' },
  MSME: { stat: 'bpad', pill: 'diff' },
  VENDOR_MASTER: { stat: 'moved_to_accounts', pill: 'moved_to_accounts' },
};

/** dd/MM/yyyy HH:mm from a timestamp, in the browser's own zone. */
function formatStamp(value) {
  if (!value) return '';
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return '';
  return `${at.toLocaleDateString('en-GB')} ${at.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

/**
 * "chequeNo" -> "Cheque no". A key that is a name already -- a Vendor Master
 * column such as "PAN_NO", or a label such as "Supply Type" -- stays as written.
 */
function fieldLabel(key) {
  const text = String(key);
  if (/[\s_]/.test(text) || text === text.toUpperCase()) return text;
  const words = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One detail value as text: timestamps as a day and time, lists joined, blanks as a dash. */
function valueText(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatStamp(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * An entry's details as readable lines. `changes` (on the "updated" and date
 * corrections) reads as "Field: before → after"; everything else as
 * "Field: value". Ids are left out -- they mean nothing to a reader.
 */
export function describeDetails(details) {
  if (!details || typeof details !== 'object') return [];
  const lines = [];
  for (const [key, value] of Object.entries(details)) {
    if (key === 'changes' && value && typeof value === 'object') {
      for (const [field, change] of Object.entries(value)) {
        lines.push(`${fieldLabel(field)}: ${valueText(change?.from)} → ${valueText(change?.to)}`);
      }
      continue;
    }
    if (/Id$/.test(key)) continue;
    if (value === null || value === undefined || value === '') continue;
    lines.push(`${fieldLabel(key)}: ${valueText(value)}`);
  }
  return lines;
}

/** The Details cell: the summary, with the rest one click away. */
function LogDetails({ entry }) {
  const [open, setOpen] = useState(false);
  const lines = describeDetails(entry.details);
  return (
    <div className="table__wrap">
      {entry.summary}
      {lines.length > 0 && (
        <>
          {' '}
          <button
            type="button"
            className="table__more"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            {open ? 'Hide details' : 'Details'}
          </button>
          {open && (
            <ul className="log-details">
              {lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function Logs() {
  const [params, setParams] = useSearchParams();
  const source = SOURCES[String(params.get('source') || '').toLowerCase() === PHARMACY ? PHARMACY : HOSPITAL];

  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [userId, setUserId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // Only the tracked deletions -- uploads and files, users, branches -- each
  // with a full record of what was removed in its details.
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // Page 7 of one filter is rarely a page of the next -- nor of the other log.
  useEffect(() => {
    setPage(1);
  }, [category, userId, from, to, deleted, source]);

  const filters = { q, source: source.key, category, userId, from, to, deleted };

  // Only the latest request may answer: the log and its filters can change
  // faster than the server replies, and an answer for one log must never land
  // under the other's name.
  const request = useRef(0);

  const load = useCallback(() => {
    const mine = ++request.current;
    setLoading(true);
    setError('');
    api
      .listLogs({ page, pageSize, q, source: source.key, category, userId, from, to, deleted })
      .then((answer) => mine === request.current && setData(answer))
      .catch((err) => mine === request.current && setError(err.message))
      .finally(() => mine === request.current && setLoading(false));
  }, [page, pageSize, q, source, category, userId, from, to, deleted]);

  useEffect(load, [load]);

  /**
   * Switch between the hospitals' log and OP Pharmacy's.
   *
   * The category goes with it: the two are not filed under the same set -- OP
   * Pharmacy has nothing under Users or the vendor screens -- so one chosen
   * here may not exist there. The rows go too, rather than stand under the
   * other log's name until the reload lands. The person, the dates and the
   * search stay: "what did this account do today" is asked of both logs.
   */
  function selectSource(next) {
    if (next === source.key) return;
    setCategory('');
    setData(null);
    setLoading(true);
    setParams(next === HOSPITAL ? {} : { source: next }, { replace: true });
  }

  /** A category card toggles its filter; pressing the chosen one again clears it. */
  function toggleCategory(key) {
    setCategory((current) => (current === key ? '' : key));
  }

  /** Today shows everything again: no category, not only deletions. */
  function showEverything() {
    setCategory('');
    setDeleted(false);
  }

  function clearFilters() {
    setSearch('');
    setQ('');
    setCategory('');
    setDeleted(false);
    setUserId('');
    setFrom('');
    setTo('');
    setPage(1);
  }

  const categories = data?.categories ?? [];
  const categoryLabel = Object.fromEntries(categories.map((c) => [c.key, c.label]));
  const anyFilter = Boolean(q || category || userId || from || to || deleted);

  /**
   * Export Excel's list (components/ExportMenu.jsx): the log's cards as
   * sheets -- every entry, the deletions, each category -- with the counts
   * the cards carry, which are taken over the same filters a sheet is: the
   * search, the person and the dates, and not the category or Deleted. The
   * card or cards pressed on screen are ticked when the list opens (every
   * entry, when none is), so Download alone hands back what is showing.
   *
   * Deleted pressed together with a category shows the two at once -- that
   * category's deletions -- which neither card's own sheet is: Deleted is every
   * category's, the category every entry of it. So that pair gets a sheet of
   * its own at the head of the list, counted as the table is, and it alone is
   * ticked.
   */
  const entriesHint = (n) => (data ? `${(n ?? 0).toLocaleString('en-IN')} entr${n === 1 ? 'y' : 'ies'}` : undefined);
  const both = Boolean(category && deleted);
  const exportOptions = keyedSheets(
    [
      ...(both
        ? [{ label: `Deleted ${categoryLabel[category] ?? category}`, category, deleted: true, n: data?.total, shown: true }]
        : []),
      { label: 'All entries', category: '', deleted: false, n: data?.counts?.all },
      { label: 'Deleted', category: '', deleted: true, n: data?.counts?.deleted },
      ...categories.map((c) => ({ label: c.label, category: c.key, deleted: false, n: data?.counts?.categories?.[c.key] })),
    ],
    (sheet) => sheet.label,
    (sheet) => entriesHint(sheet.n),
  );
  const shownKeys = exportOptions
    .filter(({ item }) => {
      if (both) return item.shown;
      if (category || deleted) return (deleted && item.deleted) || (category && item.category === category);
      return !item.category && !item.deleted;
    })
    .map((option) => option.key);

  /**
   * The sheets ticked in Export Excel's list, as one workbook. Says which
   * sheets stopped at the server's cap, if any did.
   */
  async function handleExport(keys) {
    const chosen = pickedItems(exportOptions, keys);
    if (chosen.length === 0) return;
    setExporting(true);
    setError('');
    setNotice('');
    try {
      const result = await exportLogs(filters, describeDetails, {
        pharmacy: source.key === PHARMACY,
        sheets: chosen.map(({ label, category: key, deleted: onlyDeleted }) => ({ label, category: key, deleted: onlyDeleted })),
      });
      const short = result.sheets.filter((s) => s.truncated);
      if (short.length > 0) {
        setNotice(
          `${short
            .map(
              (s) =>
                `${s.label} holds the newest ${s.count.toLocaleString('en-IN')} of ${s.total.toLocaleString('en-IN')} matching entries`,
            )
            .join('; ')}. Narrow the dates to export the rest.`,
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="page__head page__head--row">
        <div>
          <h2 className="page__title">Activity logs</h2>
          <p className="page__lead">
            {data
              ? `${data.counts.all.toLocaleString('en-IN')} entr${data.counts.all === 1 ? 'y' : 'ies'}`
              : 'Every change made in the app'}{' '}
            — who did what and when. Entries are kept for {data?.retentionDays ?? 90} days.
          </p>
        </div>
        <div className="page__actions">
          {/* Which of the two logs this is. Up here rather than in the toolbar
              with the filters: it is not a narrowing of the log below but the
              choice of which log that is, as on the CS Department screen. */}
          <label className="picker">
            <span className="picker__label">Select View</span>
            <select
              className="field__input picker__input"
              value={source.key}
              onChange={(e) => selectSource(e.target.value)}
              title="Show the hospitals' activity log or OP Pharmacy's"
            >
              {SOURCE_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <button className="ghost" type="button" onClick={load} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          {/* The log's sheets to tick -- every entry, the deletions, each
              category -- and a workbook of the ticked ones; see handleExport. */}
          <ExportMenu
            sheets={exportOptions}
            defaultKeys={shownKeys}
            onExport={handleExport}
            busy={exporting}
            disabled={!data?.counts?.all}
            title="Choose which of the log's sheets to download as Excel — every entry, the deletions, and a sheet per category"
          />
        </div>
      </div>

      {data && (
        <div className="cards">
          {/* Today and the last seven days count with every filter but the
              category applied -- they describe what the rest of the page is
              narrowed to. Pressing either clears the category. */}
          <button
            type="button"
            className={`card stat stat--all ${category || deleted ? '' : 'is-active'}`}
            onClick={showEverything}
            aria-pressed={!category && !deleted}
            title="Show every entry"
          >
            <div className="stat__label">Today</div>
            <div className="stat__value">{data.counts.today.toLocaleString('en-IN')}</div>
            <div className="stat__hint">
              {`${data.counts.week.toLocaleString('en-IN')} in the last 7 days`}
            </div>
          </button>
          {/* The tracked deletions of the log being shown: uploads and files,
              vendor recos, users and branches in the hospitals', branches in
              OP Pharmacy's. Combines with a category card -- Uploads + Deleted
              is just the deleted uploads. */}
          <button
            type="button"
            className={`card stat stat--rejected ${deleted ? 'is-active' : ''}`}
            onClick={singlePress(() => setDeleted((v) => !v))}
            aria-pressed={deleted}
            title={deleted ? 'Showing deletions only — press again for every entry' : source.deletedTitle}
          >
            <div className="stat__label">Deleted</div>
            <div className="stat__value">{(data.counts.deleted ?? 0).toLocaleString('en-IN')}</div>
            <div className="stat__hint">{source.deletedHint}</div>
          </button>
          {categories.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`card stat stat--${CATEGORY_TONES[c.key]?.stat ?? 'dept'} ${
                category === c.key ? 'is-active' : ''
              }`}
              onClick={singlePress(() => toggleCategory(c.key))}
              aria-pressed={category === c.key}
              title={
                category === c.key ? `Showing ${c.label} only — press again for everything` : `Show only ${c.label}`
              }
            >
              <div className="stat__label">{c.label}</div>
              <div className="stat__value">{(data.counts.categories[c.key] ?? 0).toLocaleString('en-IN')}</div>
              <div className="stat__hint">entries</div>
            </button>
          ))}
        </div>
      )}

      <div className="toolbar">
        <div className="toolbar__actions">
          <select
            className="field__input stage-filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            className="field__input stage-filter"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            aria-label="Filter by user"
          >
            <option value="">All users</option>
            {(data?.users ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.userName ? `${u.userName} (${u.username})` : u.username}
              </option>
            ))}
          </select>
          <label className="log-date">
            <span>From</span>
            <input
              className="field__input stage-filter"
              type="date"
              lang="en-GB"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="log-date">
            <span>To</span>
            <input
              className="field__input stage-filter"
              type="date"
              lang="en-GB"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <input
            className="field__input search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search GRN, cheque, user or text"
            aria-label="Search the activity log"
          />
          {/* <label className="log-date">
            <input type="checkbox" checked={deleted} onChange={(e) => setDeleted(e.target.checked)} />
            <span>Deleted only</span>
          </label> */}
          {anyFilter && (
            <button type="button" className="ghost" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert--error">{error}</div>}
      {notice && <div className="alert alert--info">{notice}</div>}

      {loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            {/* With the loader over it while the next entries are on their
                way -- a card, a filter, a page or Refresh. See TableFrame. */}
            <TableFrame loading={loading}>
              <table className="table log-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>User</th>
                    <th>Category</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr>
                      <td className="table__empty" colSpan={6}>
                        {anyFilter ? 'No activity matches these filters' : source.emptyText}
                      </td>
                    </tr>
                  )}
                  {data.rows.map((entry) => (
                    <tr key={entry.id}>
                      <td className="table__mono">{formatStamp(entry.createdAt)}</td>
                      <td>
                        {entry.userName || entry.username || <span className="table__miss">&mdash;</span>}
                        {entry.userName && entry.username && (
                          <div className="table__sub">{entry.username}</div>
                        )}
                      </td>
                      <td>
                        <span className={`pill pill--${CATEGORY_TONES[entry.category]?.pill ?? 'user'}`}>
                          {categoryLabel[entry.category] || entry.category}
                        </span>
                      </td>
                      <td>{entry.actionLabel}</td>
                      <td className="table__mono">
                        <div className="table__wrap log-target">
                          {entry.target || <span className="table__miss">&mdash;</span>}
                        </div>
                      </td>
                      <td>
                        <LogDetails entry={entry} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFrame>

            <div className="pager">
              <span className="pager__info">
                {data.total === 0
                  ? 'No rows'
                  : `Showing ${(data.page - 1) * data.pageSize + 1}–${Math.min(
                      data.page * data.pageSize,
                      data.total,
                    )} of ${data.total.toLocaleString('en-IN')}`}
              </span>
              <div className="pager__controls">
                <PageSizeSelect
                  value={pageSize}
                  onChange={(n) => {
                    setPageSize(n);
                    setPage(1);
                  }}
                />
                <button
                  className="ghost"
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={data.page <= 1}
                >
                  Previous
                </button>
                <span className="pager__page">
                  Page {data.page} of {data.totalPages}
                </span>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  disabled={data.page >= data.totalPages}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )
      )}
    </>
  );
}
