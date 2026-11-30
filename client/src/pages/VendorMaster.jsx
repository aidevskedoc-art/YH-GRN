/**
 * Vendor Master: every vendor the HIS vendor master -- the correct data -- has
 * ever listed, once each, with its latest details.
 *
 * No upload of its own: each vendor master file uploaded on the HIS vs FOCUS
 * Reco screen adds its new vendors here and updates the ones already here
 * (services/vendorMaster.js on the server). Nothing is ever removed, and a
 * reco cannot be deleted. What FOCUS (Accounts) needs changing to match it is
 * the reco screen's to show.
 *
 * Two things only this screen sets: each vendor's Inter (No or Yes) and
 * Supply Type (Regular or Stents), which no file carries -- No and Regular
 * until somebody picks otherwise from the dropdown in its column, which saves
 * at once.
 *
 * The rest can be corrected here too, but VENDOR_CODE, which every file and
 * every GRN finds the vendor by: a row's Edit (in the Action column) opens all
 * its values as boxes, and Save writes what changed in one go. A value typed
 * over the HIS file's own is kept over it -- a later file never overwrites it
 * -- with the file's value shown beneath it ("HIS: ...") until the two agree
 * again. See PATCH in server/src/routes/vendorMaster.js.
 *
 * The cards divide the master by its STATUS column, whatever values the files
 * use, when they use more than one.
 *
 * MSME Status is the server's, worked out from each vendor's ENTERPRISE_TYPE
 * and ENTERPRISE_ACTIVITY (msmeStatusOf in services/vendorMaster.js there) --
 * the status the GRN screens show -- and is never typed: correcting either
 * column and saving moves it. The MSME dropdown narrows the rows, the cards'
 * counts and the export to one status, as it does on the GRN screens.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
// The MSME dropdown is commented out below, on request; put both back to restore it.
// import MsmeFilter from '../components/MsmeFilter.jsx';
import PageSizeSelect, { usePageSize } from '../components/PageSize.jsx';
import Sheet from '../components/Sheet.jsx';
import Loading from '../components/Loading.jsx';
import TableFrame from '../components/TableFrame.jsx';
import ExportMenu, { keyedSheets, pickedItems } from '../components/ExportMenu.jsx';
import {
  VENDOR_PICKED,
  exportVendorMaster,
  pickedValue,
  vendorAddress,
  vendorMasterLayout,
} from '../services/exporter.js';
import { printAddress } from '../services/printAddress.js';
import { singlePress } from '../services/press.js';

/** Matches the other screens' search boxes. */
const SEARCH_DELAY_MS = 300;

/** The card holding every row, and the one for rows with a blank STATUS -- as the API names them. */
const ALL_VIEW = 'ALL';
const NO_STATUS_VIEW = 'NO_STATUS';

/** A STATUS card's colour, borrowed from an existing card tone. */
const STATUS_TONES = {
  ACTIVE: 'valid',
  INACTIVE: 'rejected',
  [NO_STATUS_VIEW]: 'dept',
};

/** A cell longer than this wraps rather than widening its column to fit. */
const LONG_CELL = 40;

/** The longest value a column takes, as the server allows (CELL_MAX in routes/vendorMaster.js). */
const CELL_MAX = 500;

/**
 * A value as the server keeps it (typedValue in routes/vendorMaster.js) --
 * runs of spaces folded to one, trimmed, nothing left as null -- so a box
 * changed only in its spacing is not a change.
 */
const tidyValue = (value) => String(value ?? '').replace(/\s+/g, ' ').trim() || null;

/**
 * Whether two addresses are the same as they would print: line by line, so an
 * address broken onto new lines is a change worth saving even when its words
 * are the HIS file's. Only spaces at the ends of a line are ignored --
 * printing drops those anyway (see printAddress).
 */
const tidyAddress = (s) =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
const sameAddress = (a, b) => tidyAddress(a) === tidyAddress(b);

/**
 * The HIS file's own value for the cell at `index`, when the value shown there
 * was typed over it on this screen -- `{ value }`, null for a blank -- or null
 * when the cell shows the file's value. Off the row's `his` (GET /rows).
 */
function typedOver(row, index) {
  const his = row?.his ?? {};
  return Object.prototype.hasOwnProperty.call(his, index) ? { value: his[index] ?? null } : null;
}

/**
 * What the HIS file says, under a value typed over it -- in the row being
 * edited, a button that puts the file's value back in the box.
 */
function HisHint({ value, onUse, disabled }) {
  const text = value == null || value === '' ? 'blank' : value;
  if (onUse) {
    return (
      <button
        type="button"
        className="table__more vm-his"
        onClick={onUse}
        disabled={disabled}
        title="Put back the HIS vendor master's value"
      >
        HIS:&nbsp;{text}
      </button>
    );
  }
  return (
    <div className="table__sub vm-his" title="Changed on this screen. The HIS vendor master has this.">
      HIS:&nbsp;{text}
    </div>
  );
}

/**
 * Scroll the control just focused in the open row clear of the held columns
 * -- VENDOR_CODE and VENDOR_NAME on the left, Action on the right -- with a
 * little room to spare. Without it Shift+Tab leaves a box under the left
 * ones: the browser counts a box under a sticky cell as in view, and passes
 * over the scroll-margin styles.css asks for. Runs a frame later, after the
 * browser's own scrolling, and only while the control still has the focus. A
 * held cell's own control is left alone, and so is a side that has let go on
 * a narrow window (its `left` or `right` back to auto).
 */
function keepClearOfPins(e) {
  const el = e.target;
  const td = el.closest?.('td');
  const wrap = el.closest?.('.table-wrap');
  if (!td || !wrap || td.classList.contains('table__pin')) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== el) return;
    const held = (cell, side) => Boolean(cell) && getComputedStyle(cell)[side] !== 'auto';
    const start = wrap.getBoundingClientRect().left + wrap.clientLeft;
    const lefts = [...td.parentElement.querySelectorAll('td.vm-pin--code, td.vm-pin--name')].filter((c) =>
      held(c, 'left'),
    );
    const action = td.parentElement.querySelector('td.table__pin--action');
    const edgeLeft = Math.max(start, ...lefts.map((c) => c.getBoundingClientRect().right));
    const edgeRight = held(action, 'right') ? action.getBoundingClientRect().left : start + wrap.clientWidth;
    const r = el.getBoundingClientRect();
    const room = 8;
    if (r.left < edgeLeft + room) wrap.scrollLeft -= edgeLeft + room - r.left;
    else if (r.right > edgeRight - room) wrap.scrollLeft += r.right - (edgeRight - room);
  });
}

/** dd/MM/yyyy HH:mm from a timestamp, in the browser's own zone. */
function formatStamp(value) {
  if (!value) return '';
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return '';
  return `${at.toLocaleDateString('en-GB')} ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

const count = (n) => (n ?? 0).toLocaleString('en-IN');

/** "INACTIVE" -> "Inactive": a STATUS value as a card names it. */
function statusLabel(key) {
  if (key === NO_STATUS_VIEW) return 'No status';
  return key.charAt(0) + key.slice(1).toLowerCase();
}

/**
 * The cards, in the order they stand: the whole master, then one per STATUS
 * value -- only when there is more than one, since a lone Active card would
 * repeat the first card's number.
 */
function cardsFor(counts) {
  const statuses = counts.statuses ?? [];
  return [
    { key: ALL_VIEW, label: 'All vendors', hint: 'every vendor in the Vendor Master', tone: 'all', n: counts[ALL_VIEW] },
    ...(statuses.length > 1 ? statuses : []).map((s) => ({
      key: s.key,
      label: statusLabel(s.key),
      hint: s.key === NO_STATUS_VIEW ? 'STATUS left blank' : `STATUS is ${s.key}`,
      tone: STATUS_TONES[s.key] ?? 'received',
      n: s.count,
    })),
  ];
}

/**
 * The Address popup: the vendor's address to edit, save and print.
 *
 * Opens on the address the column shows -- the one saved here, or the HIS
 * file's own ADDRESS until one is. Saving the HIS address unchanged (or
 * clearing the box) saves nothing of its own, so the column keeps following
 * the HIS file as later recos update it; anything else is kept as typed.
 *
 * Print prints what is in the box, saved or not.
 */
function AddressDialog({ row, name, code, onClose, onSaved }) {
  const hisAddress = row.hisAddress || '';
  const [text, setText] = useState(() => vendorAddress(row));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const same = sameAddress;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // The HIS address as it stands is not an address of this screen's own.
      const address = !text.trim() || same(text, hisAddress) ? null : text;
      const saved = await api.updateVendor(row.id, { address });
      onSaved(saved.address ?? null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Sheet label={`Address of ${name || code}`} narrow onClose={busy ? () => {} : onClose}>
      <form className="sheet__form" onSubmit={save}>
        <div className="sheet__head">
          <h2>Address</h2>
          <p className="sheet__lead">
            {name}
            {code ? ` · ${code}` : ''}
          </p>
        </div>

        <div className="sheet__body">
          {error && <div className="alert alert--error">{error}</div>}
          <label className="field">
            <span className="field__label">Address, as it should be printed</span>
            <textarea
              className="field__input"
              rows={7}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="House / building, street, area, city, state, PIN"
              autoFocus
            />
          </label>
          {hisAddress && !same(text, hisAddress) && (
            <button type="button" className="ghost ghost--sm" onClick={() => setText(hisAddress)} disabled={busy}>
              Use the HIS address
            </button>
          )}
        </div>

        <div className="sheet__foot">
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => printAddress({ name, address: text })}
            disabled={!text.trim()}
          >
            Print
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

export default function VendorMaster() {
  const { can } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [view, setView] = useState(ALL_VIEW);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  // 'ELIGIBLE', 'NOT_ELIGIBLE', 'NON_MSME', or '' for every vendor -- the MSME
  // dropdown, a scope like the search. See MsmeFilter.jsx.
  const [msme, setMsme] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  // The vendors with a pick on its way to the server, by id.
  const [saving, setSaving] = useState({});
  // The vendor whose address popup is open, or null.
  const [addressFor, setAddressFor] = useState(null);
  // The row open for editing -- its vendor's id, or null -- and what its boxes
  // hold: `{ cells, inter, supplyType, address }`, `cells` in the order of
  // `headers`. One row at a time; nothing is written until Save.
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  // Bumped after a row's Save, to load the page again through the effect
  // below: with the card, search and page on screen by then, and cancelled
  // like any other load if they change again.
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // Page 7 of one view, or of one MSME Status, is rarely a page of the next.
  useEffect(() => {
    setPage(1);
  }, [view, msme]);

  // Anything that brings other rows closes the row being edited, unsaved: its
  // boxes belong to a row about to leave the screen, and carrying them across
  // would save changes their author can no longer see.
  useEffect(() => {
    setEditingId(null);
    setDraft(null);
  }, [view, q, msme, page, pageSize]);

  // And a row the latest answer no longer holds -- taken out of its card or
  // search by a save -- is closed too, rather than left open with nowhere to
  // show its Save and Cancel.
  useEffect(() => {
    if (editingId !== null && data && !data.rows.some((r) => r.id === editingId)) {
      setEditingId(null);
      setDraft(null);
    }
  }, [data, editingId]);

  const load = useCallback(() => {
    // A newer request supersedes an older one still in flight, so a quick run
    // of card clicks cannot end on the rows of a card that is no longer picked.
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .vendorMasterRows({ view, q, msme, page, pageSize })
      .then((result) => {
        if (cancelled) return;
        setData(result);
        // A page past the end -- a save just took its only vendor out of the
        // card or search -- is the last page there is, not an empty table.
        if (result.page > result.totalPages) setPage(result.totalPages);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view, q, msme, page, pageSize]);

  useEffect(load, [load, reloads]);

  function pickView(key) {
    // The active card pressed again goes back to every vendor.
    setView(key === view && key !== ALL_VIEW ? ALL_VIEW : key);
  }

  /** One vendor's row, changed in place. */
  function patchRow(id, change) {
    setData((d) => d && { ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, ...change } : r)) });
  }

  /**
   * Save a vendor's Inter or Supply Type (`field`, as VENDOR_PICKED names it)
   * as soon as it is picked. Shown at once, and put back with the reason if the
   * server refuses it.
   */
  async function changePicked(row, field, value) {
    const next = value;
    const before = pickedValue(row, field);
    if (!next || next === before) return;
    setError('');
    setSaving((s) => ({ ...s, [row.id]: true }));
    patchRow(row.id, { [field]: next });
    try {
      await api.updateVendor(row.id, { [field]: next });
    } catch (err) {
      patchRow(row.id, { [field]: before });
      setError(err.message);
    } finally {
      setSaving(({ [row.id]: _done, ...rest }) => rest);
    }
  }

  /** "10100014 (ASH PHARMA)": a vendor as a message names it. */
  function vendorLabel(row) {
    const code = codeAt >= 0 ? row.cells[codeAt] : '';
    const name = nameAt >= 0 ? row.cells[nameAt] : '';
    return code && name ? `${code} (${name})` : code || name || 'This vendor';
  }

  /** Open a row for editing: every value it shows, in a box. */
  function startEdit(row) {
    setError('');
    setEditingId(row.id);
    setDraft({
      cells: row.cells.map((value) => value ?? ''),
      inter: pickedValue(row, 'inter'),
      supplyType: pickedValue(row, 'supplyType'),
      address: vendorAddress(row),
    });
  }

  /** Close the open row, writing nothing. */
  function cancelEdit() {
    setEditingId(null);
    setDraft(null);
  }

  /** One box of the open row changed: a column of the file's, by its index in `headers`. */
  function editCell(index, value) {
    setDraft((d) => d && { ...d, cells: d.cells.map((v, i) => (i === index ? value : v)) });
  }

  /**
   * Write what changed on the open row -- only that -- in one request, then
   * reload the page: a STATUS changed moves the cards, and a vendor can leave
   * the card or search it was found under. Nothing changed simply closes the
   * row. A refusal is reported above the table, with the row still open to
   * correct.
   */
  async function saveEdit(row) {
    if (!draft || savingEdit) return;
    const body = {};

    const cells = {};
    const revert = [];
    headers.forEach((header, i) => {
      if (i === codeAt) return;
      const value = tidyValue(draft.cells[i]);
      const over = typedOver(row, i);
      // A typed value put back to the HIS file's is sent as a column to put
      // back, not as that value: the file may say something newer by now than
      // when the page loaded, and the column is to follow the file again.
      if (over && value === tidyValue(over.value)) revert.push(header);
      else if (value !== tidyValue(row.cells[i])) cells[header] = value;
    });
    if (Object.keys(cells).length > 0) body.cells = cells;
    if (revert.length > 0) body.revert = revert;

    for (const field of Object.keys(VENDOR_PICKED)) {
      if (draft[field] !== pickedValue(row, field)) body[field] = draft[field];
    }

    // The Address as its popup saves it: the HIS address as it stands, or an
    // empty box, is no address of this screen's own (see AddressDialog).
    if (!sameAddress(draft.address, vendorAddress(row))) {
      body.address = !draft.address.trim() || sameAddress(draft.address, row.hisAddress) ? null : draft.address;
    }

    if (Object.keys(body).length === 0) {
      cancelEdit();
      return;
    }
    setSavingEdit(true);
    setError('');
    try {
      await api.updateVendor(row.id, body);
      cancelEdit();
      setReloads((n) => n + 1);
    } catch (err) {
      setError(`${vendorLabel(row)}: ${err.message}`);
    } finally {
      setSavingEdit(false);
    }
  }

  /** Enter in a box saves the row, as Save does; a new line in the Address box is still a new line. */
  function onEditKey(e, row) {
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
      e.preventDefault();
      saveEdit(row);
    }
  }

  /**
   * The cards ticked in Export Excel's list (`keys`), as one workbook: a sheet
   * per card, with the search and the MSME dropdown applied to each. The whole
   * master's sheet is just "Vendor Master"; a card's says which. See
   * exportOptions below.
   */
  async function handleExport(keys) {
    const chosen = pickedItems(exportOptions, keys);
    if (chosen.length === 0) return;
    setExporting(true);
    setError('');
    try {
      await exportVendorMaster({
        q,
        msme,
        sheets: chosen.map((card) => ({ view: card.key, label: card.key === ALL_VIEW ? '' : card.label })),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  function clearFilters() {
    setSearch('');
    setQ('');
    setMsme('');
    setView(ALL_VIEW);
    setPage(1);
  }

  // Everything below the head waits for the first answer, and for there to be
  // a vendor in it.
  const ready = Boolean(data && data.vendorCount > 0);
  const lastApply = data?.lastApply ?? null;
  const cards = ready ? cardsFor(data.counts) : [];
  // Export Excel's list (components/ExportMenu.jsx): the cards as sheets, each
  // with its vendor count; the card on screen is ticked when the list opens.
  const exportOptions = keyedSheets(
    cards,
    (card) => card.label,
    (card) => `${count(card.n)} vendor${card.n === 1 ? '' : 's'}`,
  );
  const shownCard = exportOptions.find((option) => option.item.key === view);
  const headers = data?.headers ?? [];
  const codeAt = data?.codeIndex ?? -1;
  const nameAt = data?.nameIndex ?? -1;
  // The same columns, in the same order, as the export writes.
  const layout = vendorMasterLayout(data ?? {});
  const anyFilter = Boolean(q || msme || view !== ALL_VIEW);

  /** The pin classes for the column at source index `i`, if it is one of the two held. */
  const pinClass = (i) => {
    if (i < 0) return '';
    if (i === codeAt) return ' table__pin vm-pin--code';
    if (i === nameAt) return ' table__pin vm-pin--name';
    return '';
  };

  // No reco has brought a vendor in yet.
  if (data && data.vendorCount === 0) {
    return (
      <div className="empty empty--page">
        <h2>No vendors yet</h2>
        <p>
          The Vendor Master is filled from the HIS vendor master uploaded with each reco on the HIS vs FOCUS Reco
          screen.
        </p>
        {can('msme-reco') && (
          <button className="primary" type="button" onClick={() => navigate('/msme-reco')}>
            Go to HIS vs FOCUS Reco
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="page__head page__head--row">
        <div>
          <h2 className="page__title">Vendor Master</h2>
          <p className="page__lead">
            Every vendor from the HIS vendor master, which is the correct data, once each. Each HIS vendor master
            uploaded on the HIS vs FOCUS Reco screen adds its new vendors and updates the rest with the latest values. What needs changing in the FOCUS (Accounts)
            vendor list to match is on the HIS vs FOCUS Reco screen.
          </p>
        </div>
        <div className="page__actions">
          {can('msme-reco') && (
            <button className="ghost" type="button" onClick={() => navigate('/msme-reco')}>
              Open HIS vs FOCUS Reco
            </button>
          )}
          {/* The cards' sheets to tick, and a workbook of the ticked ones, with
              every column; the search and MSME apply to each. See handleExport. */}
          <ExportMenu
            sheets={exportOptions}
            defaultKeys={shownCard ? [shownCard.key] : []}
            onExport={handleExport}
            busy={exporting}
            disabled={!ready}
            title="Choose which cards to download as Excel — a sheet per card, every column, with the search and MSME filter applied"
          />
        </div>
      </div>

      {ready && (
        <div className="msme-runbar">
          <span className="msme-runbar__meta">
            {count(data.vendorCount)} vendors · {count(headers.length)} columns
            {lastApply &&
              ` · Last updated by the HIS file uploaded ${formatStamp(lastApply.uploadedAt)} (${lastApply.fileName}` +
                `${lastApply.sheetName ? `, sheet “${lastApply.sheetName}”` : ''}` +
                `${lastApply.uploadedBy ? `, by ${lastApply.uploadedBy}` : ''}): ` +
                `${count(lastApply.added)} new, ${count(lastApply.updated)} updated, ` +
                `${count(lastApply.unchanged)} unchanged` +
                `${lastApply.skipped > 0 ? `, ${count(lastApply.skipped)} already newer` : ''}`}
          </span>
        </div>
      )}

      {/* No file read whole has reached the master yet, only recos run before
          it existed: their files were not kept, so they could only bring the
          columns the reco reads. */}
      {ready && lastApply?.rebuiltOnly && (
        <p className="table__note">
          These details were rebuilt from recos run before the Vendor Master existed, so only the columns the reco
          reads are here. The next HIS vs FOCUS Reco fills in every column of the file.
        </p>
      )}

      {ready && (
        <div className={`cards${cards.length <= 2 ? ' cards--few' : ''}`}>
          {cards.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`card stat stat--${c.tone} ${view === c.key ? 'is-active' : ''}`}
              onClick={singlePress(() => pickView(c.key))}
              aria-pressed={view === c.key}
              title={view === c.key && c.key !== ALL_VIEW ? 'Press again to show every vendor' : `Show ${c.label}`}
            >
              <div className="stat__label">{c.label}</div>
              <div className="stat__value">{count(c.n)}</div>
              <div className="stat__hint">{c.hint}</div>
            </button>
          ))}
        </div>
      )}

      {ready && (
        <div className="toolbar">
          <p className="msme-legend">
            Columns are headed with the vendor master&rsquo;s own names. <strong>VENDOR_CODE</strong> and{' '}
            <strong>VENDOR_NAME</strong> stay put while the table scrolls sideways. Pick each vendor&rsquo;s{' '}
            <strong>Inter</strong> (No unless changed to Yes) and <strong>Supply Type</strong> (Regular unless
            changed to Stents) and it is saved at once (in a row opened with <strong>Edit</strong>, with{' '}
            <strong>Save</strong>); a later reco leaves both as they are. To change anything else, press{' '}
            <strong>Edit</strong> at the end of the row, change the boxes and press <strong>Save</strong>;{' '}
            <strong>Cancel</strong>, searching, turning the page or pressing a card drops what is not saved. A value
            changed here stays when later HIS files arrive, with the file&rsquo;s own shown beneath it.{' '}
            <strong>MSME Status</strong> is worked out from <strong>ENTERPRISE_TYPE</strong> and{' '}
            <strong>ENTERPRISE_ACTIVITY</strong> &mdash; Non-MSME when either is blank &mdash; and changes when
            either is saved.
          </p>
          <div className="toolbar__actions">
            {/* One MSME Status, or every vendor -- first, as on the GRN screens.
                Narrows the rows, the cards' counts and the export. Commented
                out on request; `msme` stays '' (every vendor) meanwhile. */}
            {/* <MsmeFilter value={msme} onChange={setMsme} /> */}
            <input
              className="field__input search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search any column: code, name, PAN, GST, IFSC…"
              aria-label="Search the vendor master"
            />
            {anyFilter && (
              <button type="button" className="ghost" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        </div>
      )}

      {error && <div className="alert alert--error">{error}</div>}

      {loading && !data && <Loading />}

      {ready && (
        <>
          {/* With the loader over it while the next rows are on their way --
              a card, a search or a page. See TableFrame. */}
          <TableFrame loading={loading}>
            <table className="table vm-table">
              <thead>
                <tr>
                  {layout.map((c) => (
                    <th key={c.key} className={pinClass(c.index).trim() || undefined} title={c.hint}>
                      {c.label}
                    </th>
                  ))}
                  {/* Last, and pinned to the right edge, so Edit and Save stay
                      in reach however far the row is scrolled -- see
                      .table__pin--action in styles.css. */}
                  <th className="table__pin table__pin--action">Action</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr>
                    <td className="table__empty" colSpan={layout.length + 1}>
                      {anyFilter ? 'No vendors match these filters' : 'No vendors in the Vendor Master'}
                    </td>
                  </tr>
                )}
                {data.rows.map((row) => {
                  const editing = editingId === row.id && draft !== null;
                  const code = codeAt >= 0 ? row.cells[codeAt] : '';
                  return (
                    <tr
                      key={row.id}
                      className={editing ? 'is-editing' : undefined}
                      onFocus={editing ? keepClearOfPins : undefined}
                    >
                      {layout.map((c) => {
                        if (c.msmeStatus) {
                          // The server's, never typed -- the same in the row
                          // being edited, until its Save works it out again.
                          return (
                            <td
                              key={c.key}
                              title={editing ? 'Worked out again from ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY on Save' : undefined}
                            >
                              {row.msmeStatus || <span className="table__miss">&mdash;</span>}
                            </td>
                          );
                        }
                        if (c.picked) {
                          // In the row being edited the pick waits for Save with
                          // the rest; anywhere else it is saved the moment it is
                          // made -- but not while the rows are reloading, whose
                          // answer could still carry the value from before it.
                          return (
                            <td key={c.key}>
                              <select
                                className="stage-select"
                                value={editing ? draft[c.picked] : pickedValue(row, c.picked)}
                                onChange={(e) =>
                                  editing
                                    ? setDraft((d) => d && { ...d, [c.picked]: e.target.value })
                                    : changePicked(row, c.picked, e.target.value)
                                }
                                disabled={editing ? savingEdit : Boolean(saving[row.id]) || savingEdit || loading}
                                aria-label={`${c.label} of ${code || 'this vendor'}`}
                              >
                                {Object.entries(VENDOR_PICKED[c.picked].options).map(([key, label]) => (
                                  <option key={key} value={key}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                            </td>
                          );
                        }
                        if (c.address && editing) {
                          // The address in a box, saved as its popup saves it --
                          // see saveEdit -- with the HIS file's a press away.
                          return (
                            <td key={c.key} className="vm-address">
                              <textarea
                                className="vm-input"
                                rows={3}
                                maxLength={1000}
                                value={draft.address}
                                onChange={(e) => setDraft((d) => d && { ...d, address: e.target.value })}
                                disabled={savingEdit}
                                placeholder="House / building, street, area, city, state, PIN"
                                aria-label={`Address of ${code || 'this vendor'}`}
                              />
                              {row.hisAddress && !sameAddress(draft.address, row.hisAddress) && (
                                <button
                                  type="button"
                                  className="table__more vm-his"
                                  onClick={() => setDraft((d) => d && { ...d, address: row.hisAddress })}
                                  disabled={savingEdit}
                                >
                                  Use the HIS address
                                </button>
                              )}
                            </td>
                          );
                        }
                        if (c.address) {
                          // The address -- the one saved here, or the HIS file's
                          // until one is (see vendorAddress) -- with Edit, which
                          // opens it in the popup, and Print, which prints it.
                          const address = vendorAddress(row);
                          const name = nameAt >= 0 ? row.cells[nameAt] : '';
                          return (
                            <td key={c.key} className="vm-address">
                              <div
                                className="vm-address__text"
                                title={row.address ? 'Saved on this screen' : 'From the HIS vendor master'}
                              >
                                {address || <span className="table__miss">&mdash;</span>}
                              </div>
                              <div className="vm-address__actions">
                                <button
                                  type="button"
                                  className="ghost ghost--sm"
                                  onClick={() => setAddressFor(row)}
                                  // Not on rows about to be replaced by a reload:
                                  // the popup would open on what they held before it.
                                  disabled={savingEdit || loading}
                                  title={`Edit ${name || 'this vendor'}'s address`}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="ghost ghost--sm"
                                  onClick={() => printAddress({ name, address })}
                                  disabled={!address}
                                  title={address ? `Print: ${address}` : 'No address to print yet'}
                                >
                                  Print
                                </button>
                              </div>
                            </td>
                          );
                        }
                        const value = c.index >= 0 ? row.cells[c.index] : null;
                        const over = typedOver(row, c.index);
                        // Long when either value is: the HIS file's under a
                        // typed one wraps in the same bounded column.
                        const long = [value, over?.value].some((v) => v && v.length > LONG_CELL);
                        const className = `${pinClass(c.index)}${c.index >= 0 && c.index === codeAt ? ' table__mono' : ''}${
                          long ? ' vm-cell--long' : ''
                        }`.trim();
                        if (editing && c.index >= 0 && c.index !== codeAt) {
                          // The value in a box. Under it, once the box differs
                          // from the HIS file's own value, that value -- pressing
                          // it puts it back in the box.
                          const his = over ? over.value : value;
                          const typed = draft.cells[c.index];
                          return (
                            <td key={c.key} className={className || undefined}>
                              <input
                                className="vm-input"
                                value={typed}
                                maxLength={CELL_MAX}
                                onChange={(e) => editCell(c.index, e.target.value)}
                                onKeyDown={(e) => onEditKey(e, row)}
                                disabled={savingEdit}
                                autoFocus={c.index === nameAt}
                                aria-label={`${c.label} of ${code || 'this vendor'}`}
                              />
                              {tidyValue(typed) !== tidyValue(his) && (
                                <HisHint value={his} onUse={() => editCell(c.index, his ?? '')} disabled={savingEdit} />
                              )}
                            </td>
                          );
                        }
                        return (
                          <td key={c.key} className={className || undefined}>
                            {value || <span className="table__miss">&mdash;</span>}
                            {over && <HisHint value={over.value} />}
                          </td>
                        );
                      })}
                      <td className="table__pin table__pin--action">
                        {editing ? (
                          <div className="vm-actions">
                            <button
                              type="button"
                              className="primary ghost--sm"
                              onClick={() => saveEdit(row)}
                              disabled={savingEdit}
                              title={`Save the changes to ${vendorLabel(row)}`}
                            >
                              {savingEdit ? 'Saving…' : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="ghost ghost--sm"
                              onClick={cancelEdit}
                              disabled={savingEdit}
                              title="Close the row without saving"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="ghost ghost--sm"
                            onClick={() => startEdit(row)}
                            // One row at a time: opening a second would throw
                            // away the first one's unsaved changes. And not
                            // while the rows reload -- after a save they still
                            // hold what it replaced, and the boxes would open on
                            // that, for the next Save to write back.
                            disabled={editingId !== null || savingEdit || loading}
                            title={
                              editingId !== null
                                ? 'Save or cancel the row being edited first'
                                : `Edit the details of ${vendorLabel(row)}`
                            }
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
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
                  )} of ${count(data.total)}`}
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
      )}

      {addressFor && (
        <AddressDialog
          row={addressFor}
          name={nameAt >= 0 ? addressFor.cells[nameAt] : ''}
          code={codeAt >= 0 ? addressFor.cells[codeAt] : ''}
          onClose={() => setAddressFor(null)}
          onSaved={(address) => {
            patchRow(addressFor.id, { address });
            setAddressFor(null);
          }}
        />
      )}
    </>
  );
}
