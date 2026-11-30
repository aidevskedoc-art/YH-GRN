import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatAmount, formatAmountOrDash, formatDate } from './ResultsTable.jsx';
import SpanPicker from './SpanPicker.jsx';
import {
  AGE_BUCKETS,
  HOSPITAL_CHAIN,
  ageTabSpan,
  chainFor,
  checkpointLabel,
  spanDays,
  spanId,
  spanLabel,
  spansIn,
  stageLabel,
  totalDays,
} from '../services/stages.js';
import { stepsOnIn } from '../services/csdSteps.js';
import { tabTitle } from '../services/resultsViews.js';
import { singlePress } from '../services/press.js';
import PageSizeSelect, { usePageSize } from './PageSize.jsx';
import VendorCells, { VENDOR_CELL_COUNT } from './VendorCells.jsx';
import Loading from './Loading.jsx';
import TableFrame from './TableFrame.jsx';

const int = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-IN'));

/**
 * One checkpoint, as read.
 *
 * Every date in this table used to be click-to-edit. Now only the three CSD
 * stamps are correctable, and only with the table put into edit mode first --
 * so the ordinary state of every cell here, CSD ones included, is this.
 */
function DateText({ value }) {
  return value ? formatDate(value) : <span className="table__miss">&mdash;</span>;
}

/**
 * One correctable CSD stamp, while the table is in edit mode.
 *
 * A plain input rather than the cell that used to turn into one: edit mode is
 * already the answer to "is this editable", so the cell has nothing left to
 * announce and can just be the field. Nothing is written as it is typed -- the
 * value goes to a draft and stays there until Save.
 */
function DateField({ value, onChange, disabled }) {
  return (
    <input
      className="cell-date__input cell-date__input--bulk"
      type="date"
      lang="en-GB"
      value={value || ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** A day count: negative means the stage ended before it began. */
function Days({ value }) {
  if (value === null || value === undefined) return <span className="table__miss">&mdash;</span>;
  return <span className={value < 0 ? 'table__neg' : undefined}>{value}</span>;
}

/**
 * `load` and `updateDates` are where the rows come from and where a corrected
 * CSD date goes: the hospitals' by default. Pharmacy Results passes its own of
 * each -- the same answers over the pharmacy tables. With `updateDates` null
 * the table is read only, as it is for anyone who is not an administrator.
 *
 * `chain` is the run the report covers: which checkpoints it draws and offers
 * to the span picker, and where the row total is measured from. The hospitals'
 * unless said -- PR to the bank; Pharmacy Results passes PHARMACY_CHAIN, which
 * starts at the GRN. The day columns need no telling: they are drawn in the
 * order the server sends its stages, and it sends that chain's.
 *
 * With that side's CSD steps switched off the server measures a shorter run,
 * and says so on its answer (`csdStepsOff`). The checkpoints drawn then are
 * that run's -- see chainFor -- read off the answer itself, so the dates under
 * Reached are always the ones the day counts beside them run between.
 *
 * `section` and `dept` are which GRNs are measured, sent as they are: the card
 * pressed over the view on Results -- ALL, BPAD, VALID or PENDING, with `dept`
 * IN_BPAD for the Pending GRNs at BPAD -- or nothing, for the Accounts GRNs the
 * report has always measured. A GRN the ageing report does not have yet comes
 * back with its dates empty, and its day counts with them.
 *
 * `sourceDated` is whether every row is expected to carry the stage dates. The
 * hospitals' Accounts GRNs are -- the ageing report behind them has the dates
 * -- so rows with no stage measured at all are an upload made before those
 * dates were captured, and the view says so. Results passes it only while the
 * Accounts card is pressed: the other cards hold GRNs the ageing report does
 * not have yet, which have no dates by rights. The pharmacies' dates come from
 * three files, any of which may not be on file yet, so Pharmacy Results passes
 * false and the table is drawn with whatever stages can be measured.
 *
 * `ageBucket` and `onAgeBucketChange` are the day-range tabs: while exactly one
 * span is picked, tabs over the table split its rows by how many days that span
 * took -- 0–30, 31–60, 61–90, 91–180, 181–365, above 365 (AGE_BUCKETS in
 * services/stages.js) -- and `ageBucket` is the one pressed, '' for every row.
 * Held by the page, as the spans are, so Export Excel can offer each range as a
 * sheet. Without `onAgeBucketChange` there are no tabs.
 */
export default function TurnaroundView({
  batchId,
  q,
  location,
  msme,
  section,
  dept,
  spans = [],
  onSpansChange,
  ageBucket = '',
  onAgeBucketChange,
  load: loadRows,
  updateDates = api.updateCsdDates,
  sourceDated = true,
  chain = HOSPITAL_CHAIN,
  // Whose report this is -- 'hospital' unless said, 'pharmacy' from Pharmacy
  // Results -- which is to say whose CSD steps switch it is measured under.
  side = 'hospital',
}) {
  const { isAdmin: administrator, csdOn, noteCsdSteps } = useAuth();
  const isAdmin = administrator && Boolean(updateDates);
  // The session's view of that switch. Not sent with the request -- the server
  // reads its own -- but listed with what the rows are loaded by, so the report
  // is read again when the session learns the switch was thrown.
  const sessionStepsOn = csdOn[side];
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // The span the day-range tabs are asked for: the one span picked, while
  // exactly one is that the run can measure -- as the session knows the run,
  // the request going out before the answer says which run it was measured
  // over. With none or several there are no tabs, and so no range to narrow
  // by. As a key (spanId), so the request is made again only when it changes.
  const askedSpan = onAgeBucketChange ? ageTabSpan(chainFor(chain, sessionStepsOn), spans) : null;
  const askedSpanKey = askedSpan ? spanId(askedSpan) : '';
  const askedBucket = askedSpan ? ageBucket : '';

  // Which transaction is open for correction -- its dispatch id, or null -- and
  // what has been typed into it but not yet written: { csdReceived: '2026-04-11' }.
  //
  // One row at a time, and its Edit button lives in the row itself. Nothing is
  // sent as it is typed: a date goes into the draft and stays there until Save,
  // which is the difference between this and what the table did before -- every
  // blur used to be a write, and a mistyped year was saved before it could be
  // looked at.
  const [editingRow, setEditingRow] = useState(null);
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);

  // Page 7 of the old result set is rarely a page of the new one, so changing
  // the upload, the search, the GRNs measured or the day range starts again
  // from the first page.
  useEffect(() => {
    setPage(1);
  }, [batchId, q, location, msme, section, dept, askedSpanKey, askedBucket]);

  // Anything that fetches a different set of rows closes the editor. The draft
  // is held against a row that is about to leave the screen, and carrying it
  // silently across a page turn would save an edit its author can no longer see.
  useEffect(() => {
    setEditingRow(null);
    setDraft({});
  }, [batchId, q, location, msme, section, dept, page, askedSpanKey, askedBucket]);

  // Only the latest request may answer. Changing the scope from a later page
  // asks twice -- for that page of the new scope, then for its first -- and
  // the first of the two to be asked must not be the one that is kept.
  const request = useRef(0);

  const load = useCallback(() => {
    if (!batchId) return;
    const mine = ++request.current;
    const latest = () => mine === request.current;
    setLoading(true);
    // The tabs' span, while there is one, and the range pressed: the answer
    // then carries the tabs' figures, and the rows are that range's alone.
    const [spanFrom, spanTo] = askedSpanKey ? askedSpanKey.split('>') : [];
    const filters = {
      page,
      pageSize,
      q,
      location,
      msme,
      section,
      dept,
      ...(askedSpanKey ? { spanFrom, spanTo, ageBucket: askedBucket || undefined } : {}),
    };
    (loadRows ? loadRows(filters) : api.turnaround(batchId, filters))
      .then((answer) => latest() && setData(answer))
      .catch((err) => latest() && setError(err.message))
      .finally(() => latest() && setLoading(false));
  }, [batchId, page, pageSize, q, location, msme, section, dept, loadRows, sessionStepsOn, askedSpanKey, askedBucket]);

  useEffect(load, [load]);

  // What this answer says of the switch, passed on to the session -- see
  // noteCsdSteps in context/AuthContext.jsx. The table goes by its own answer
  // either way (chainFor, below); this is how the sidebar hears of a switch
  // thrown while somebody was paging through the report.
  useEffect(() => {
    if (data) noteCsdSteps(side, stepsOnIn(data));
  }, [data, side, noteCsdSteps]);

  /** Open one transaction for correction. Only one is open at a time. */
  function startEdit(row) {
    setEditingRow(row.csdId);
    setDraft({});
  }

  /** Close the open row without writing. Reached from Save with nothing changed. */
  function closeEdit() {
    setEditingRow(null);
    setDraft({});
  }

  /**
   * Note one changed CSD stamp, without writing it.
   *
   * A box put back to the value it started at, or emptied, leaves no draft:
   * emptying is not a way to clear a stamp -- the server refuses that, because
   * a stage the GRN reached happened on some day -- so it can only mean the
   * edit is being taken back.
   */
  function editField(row, field, value) {
    setDraft((prev) => {
      const next = { ...prev };
      if (!value || value === row[field]) delete next[field];
      else next[field] = value;
      return next;
    });
  }

  const fieldValue = (row, field) => draft[field] ?? row[field] ?? '';

  /**
   * Write this transaction's changed stamps, then reload the page.
   *
   * Reloading rather than patching the row in place is deliberate: the stage
   * medians, the p90s and the data-quality counts are all computed over the
   * whole population on the server, and a date that moves changes them too.
   * Editing the one row on screen would leave the statistics above it stale.
   */
  async function saveEdit(row) {
    if (!isAdmin) return;
    if (Object.keys(draft).length === 0) {
      closeEdit();
      return;
    }

    setSaving(true);
    setError('');
    try {
      await updateDates(row.csdId, draft);
      setEditingRow(null);
      setDraft({});
      load();
    } catch (err) {
      setError(`GRN ${row.dprNo}: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  // Only a load failure replaces the table; a save failure is reported above it,
  // with the row and its unsaved draft still on screen to correct.
  if (error && !data) return <div className="alert alert--error">{error}</div>;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const { stages, overall, quality, rows } = data;
  const isEmpty = overall.rows === 0;

  /**
   * What the two halves of the table are made of.
   *
   * With nothing picked, the report as it has always been: a day column per
   * stage the server measured, the row total, and every checkpoint under
   * Reached.
   *
   * Pick a span and both halves narrow to it together. The day columns become
   * the spans themselves -- "PR - PO", measured here from the row's own dates
   * rather than from the server's `gaps`, because a span is any pair and the
   * server only ever measures consecutive ones. Under Reached only the dates
   * those spans run between are left, in process order rather than in the order
   * they were picked, so the row still reads left to right as the bill moved.
   *
   * The Total column steps out with them: it is measured to the furthest
   * checkpoint the row reached, which is generally not one of the two on
   * screen, and a total that no visible pair of dates accounts for is a number
   * a reader cannot check.
   */
  // The run this answer was measured over: `chain`, or its shorter form with
  // the CSD steps off. And the spans that run can still measure -- one picked
  // before the switch was thrown may end at a checkpoint it no longer has.
  const shown = chainFor(chain, stepsOnIn(data));
  const picked = spansIn(shown, spans);
  const custom = picked.length > 0;
  // The day-range tabs' figures: the answer's, for the one span picked -- and
  // only while the answer is for that span, so a span just changed does not
  // show the last one's counts until its own arrive.
  const tabSpan = onAgeBucketChange && picked.length === 1 ? picked[0] : null;
  const tabs =
    tabSpan && data.ageSpan && spanId(data.ageSpan) === spanId(tabSpan) ? data.ageBuckets ?? null : null;
  const dayColumns = custom
    ? picked.map((span) => ({ key: spanId(span), label: spanLabel(span), span }))
    : stages.map((s) => ({ key: s.key, label: stageLabel(s.key) }));
  const dateColumns = custom
    ? shown.checkpoints.filter((c) => picked.some((s) => s.from === c.key || s.to === c.key))
    : shown.checkpoints;

  // Thirteen fixed columns, a day count per stage or span, the row total where
  // there is one, then the dates -- the same width the two header rows span
  // between them.
  // The Particulars: the thirteen identifiers and amounts, and the Vendor
  // Master's four beside the vendor (MSME No, MSME Status, Inter, Supply Type).
  const particulars = 13 + VENDOR_CELL_COUNT;
  const columnCount =
    particulars + dayColumns.length + (custom ? 0 : 1) + dateColumns.length + (isAdmin ? 1 : 0);

  // An upload made before the stage dates were captured has rows but no dates.
  // Guarded on isEmpty: with nothing in scope every stage is empty too, and
  // that is a search with no matches rather than an upload with no dates.
  // Only where the source carries those dates at all -- see sourceDated -- and
  // only of an answer for the GRNs now asked for: just after Accounts is
  // pressed, the Pending answer still on screen has no dates by rights.
  const answerForSection = !section || !data.section || data.section === section;
  if (sourceDated && answerForSection && !isEmpty && overall.n === 0 && stages.every((s) => s.n === 0)) {
    return (
      <div className="alert alert--info">
        <strong>This upload predates the turnaround report.</strong> The stage dates are read at
        upload time, so re-upload this month&rsquo;s two reports to measure it.
      </div>
    );
  }

  return (
    <>
      {/* {(quality.impossible > 0 || quality.backwards > 0) && (
        <div className="alert alert--info">
          <strong>Worth correcting at source.</strong>{' '}
          {quality.impossible > 0 && (
            <>
              {int(quality.impossible)} row{quality.impossible === 1 ? '' : 's'} carry a date outside{' '}
              {quality.era} altogether ({quality.impossibleGrns.join(', ')}) — almost certainly a
              mistyped year.{' '}
            </>
          )}
          {quality.backwards > 0 && (
            <>
              {int(quality.backwards)} more have a step that finishes before it starts. Those days
              are shown below exactly as they compute, in red.
            </>
          )}
        </div>
      )} */}

      {/* <p className="table__note">
        Click any date under <strong>Reached</strong> to correct it. The day counts, the stage
        figures and the exports are all worked out from these dates, so they follow the change.
        {saving && <span className="table__note-busy"> Saving…</span>}
      </p> */}

      {/* Reported here rather than in place of the table: a save that failed
          leaves the row and its unsaved draft on screen to be corrected. */}
      {error && <div className="alert alert--error">{error}</div>}

      {/* Above the table rather than up in the page toolbar: it configures this
          one report, and the toolbar's filters change which ROWS are shown,
          which is a different question from which columns measure them. */}
      {/* Keyed on the run, so a picker left resting on a checkpoint the
          shorter run does not have starts again on ones it does. */}
      {onSpansChange && (
        <SpanPicker
          key={shown.checkpoints.length}
          spans={picked}
          onChange={onSpansChange}
          checkpoints={shown.checkpoints}
        />
      )}

      {/* The day-range tabs: the rows split by how many days the one span
          picked took, counted by the server over every row in scope rather
          than over this page. Pressing one lists that range alone; pressing
          it again, or All, lists every row. Only while exactly one span is
          picked: with none there is nothing to measure, and with two a row
          would sit in two ranges at once. A row whose span is missing a date,
          or runs backwards, is in no range -- only under All. */}
      {tabs && (
        <div className="cards cards--tabs" role="group" aria-label={`GRNs by ${spanLabel(tabSpan)} days`}>
          <button
            type="button"
            className={`card stat stat--all ${ageBucket ? '' : 'is-active'}`}
            onClick={singlePress(() => onAgeBucketChange(''))}
            aria-pressed={!ageBucket}
            title={tabTitle(
              `Every GRN in scope, whatever its ${spanLabel(tabSpan)} days`,
              ageBucket ? 'Show every GRN' : undefined,
            )}
          >
            <div className="stat__label">All</div>
            <div className="stat__value">{int(tabs.all.count)}</div>
            <div className="stat__amount">₹ {formatAmount(tabs.all.amount)}</div>
            <div className="stat__hint">{spanLabel(tabSpan)}</div>
          </button>
          {AGE_BUCKETS.map((bucket) => {
            const figure = tabs.buckets.find((b) => b.key === bucket.key) ?? { count: 0, amount: 0 };
            const on = ageBucket === bucket.key;
            return (
              <button
                key={bucket.key}
                type="button"
                className={`card stat stat--${bucket.tone} ${on ? 'is-active' : ''}`}
                onClick={singlePress(() => onAgeBucketChange(on ? '' : bucket.key))}
                aria-pressed={on}
                title={tabTitle(
                  `${spanLabel(tabSpan)}: ${bucket.label}`,
                  on ? 'Showing these only — press again for every GRN' : 'Show only these GRNs',
                )}
              >
                <div className="stat__label">{bucket.label}</div>
                <div className="stat__value">{int(figure.count)}</div>
                <div className="stat__amount">₹ {formatAmount(figure.amount)}</div>
                <div className="stat__hint">{spanLabel(tabSpan)}</div>
              </button>
            );
          })}
        </div>
      )}

      {/* With the loader over it while a newer answer is on its way -- a card
          just pressed, a page turned -- as every table has, since the rows on
          screen until it lands are the last answer's. See TableFrame. */}
      <TableFrame loading={loading}>
        <table className="table">
          <thead>
            <tr>
              <th className="table__group" colSpan={particulars}>Particulars</th>
              <th className="table__group" colSpan={dayColumns.length + (custom ? 0 : 1)}>
                Days taken
              </th>
              <th className="table__group" colSpan={dateColumns.length}>
                Reached
              </th>
              {/* Action belongs to no group: it is not a fact about the GRN,
                  it is the control that corrects three of them. */}
              {isAdmin && <th className="table__group" />}
            </tr>
            <tr>
              {/* Division and Bill No stand as columns of their own rather
                  than as sub-lines under the GRN and the vendor. They are what
                  a row is looked up by when a query comes in about one branch
                  or one bill, and a value tucked under another is neither
                  sortable by eye down the column nor findable at a glance. The
                  order matches the results table: division, then GRN, then the
                  bill and its date, then who it is from. */}
              <th className="table__pin table__pin--division">Division</th>
              <th className="table__pin table__pin--grn">GRN No</th>
              <th>Bill No</th>
              <th>Bill Date</th>
              <th>Vendor</th>
              {/* The code beside the name rather than nowhere, matching the
                  results and CSD tables column for column so the three
                  screens read the same way. */}
              <th>Vendor Code</th>
              {/* The vendor's details off the Vendor Master -- its MSME
                  registration, and the Inter and Supply Type picked there -- as
                  on every GRN table. See VendorCells. */}
              <th>MSME No</th>
              <th>MSME Status</th>
              <th>Inter</th>
              <th>Supply Type</th>
              {/* The ageing report's own amount breakdown, ahead of
                  PayableAmount -- the same four columns and the same order as
                  the CSD and Valid GRNs tabs. */}
              <th className="table__num">NetAmt</th>
              <th className="table__num">AdjPurReturn</th>
              <th className="table__num">AdjustedJV</th>
              <th className="table__num">TDSJV</th>
              <th className="table__num">PayableAmount</th>
              {/* The cheque the bill was paid by. It sits with the identifiers
                  rather than in the Reached group: it is not a checkpoint, it
                  is what the clearance date over there was matched on. */}
              <th>Cheque No</th>
              {/* The ageing report's payment document number, right after the
                  cheque it belongs to. */}
              <th>PaymentDocNo</th>
                {dayColumns.map((c) => (
                <th key={c.key} className="table__num">
                  {c.label}
                </th>
              ))}
              {!custom && (
                <th
                  className="table__num"
                  title={`${checkpointLabel(shown.start)} to the furthest checkpoint this GRN has reached — including the CSD handover, not just the cheque.`}
                >
                  Total
                </th>
              )}

              {/* The first date column carries the divider down from the
                  "Days taken" / "Reached" split above it. */}
              {dateColumns.map((c, i) => (
                <th key={c.key} className={i === 0 ? 'table__edge' : undefined}>
                  {c.label}
                </th>
              ))}
              {/* Last, so it sits beside the three dates it opens rather than
                  at the far end of the identifiers, where a reader would have
                  to scroll back to reach the fields they had just opened. */}
              {isAdmin && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {/* Off the rows shown rather than the whole population: a day range
                pressed can hold none of the GRNs in scope. */}
            {rows.length === 0 && (
              <tr>
                <td className="table__empty" colSpan={columnCount}>
                  Matches not found
                </td>
              </tr>
            )}
            {rows.map((row) => {
              const isEditing = row.csdId != null && editingRow === row.csdId;
              return (
              // `rowKey` where the rows carry one: a pharmacy GRN number is not
              // unique on its own. The hospitals' rows do not, and key by it.
              <tr key={row.rowKey ?? row.dprNo} className={isEditing ? 'is-editing' : undefined}>
                {/* The ageing report's DivisionCode, or -- on a GRN it does
                    not have yet -- the branch code the configuration screen
                    resolves, as the results table shows it. */}
                <td className="table__pin table__pin--division">
                  {row.divisionCode || row.branchDivisionCode || <span className="table__miss">&mdash;</span>}
                </td>
                <td className="table__mono table__pin table__pin--grn">{row.dprNo}</td>
                <td className="table__mono">
                  {row.billNo || <span className="table__miss">&mdash;</span>}
                </td>
                <td><DateText value={row.billDate} /></td>
                <td>{row.vendorName}</td>
                <td className="table__mono">
                  {row.vendorCode || <span className="table__miss">&mdash;</span>}
                </td>
                <VendorCells row={row} />
                <td className="table__num">{formatAmountOrDash(row.netAmt)}</td>
                <td className="table__num">{formatAmountOrDash(row.adjPurReturn)}</td>
                <td className="table__num">{formatAmountOrDash(row.adjustedJv)}</td>
                <td className="table__num">{formatAmountOrDash(row.tdsJv)}</td>
                {/* A dash, not a blank, on a GRN the ageing report does not
                    have yet, as the four before it. */}
                <td className="table__num">{formatAmountOrDash(row.payableAmount)}</td>
                <td className="table__mono">
                  {row.chequeNo || <span className="table__miss">&mdash;</span>}
                </td>
                <td className="table__mono">
                  {row.paymentDocNo || <span className="table__miss">&mdash;</span>}
                </td>

                {dayColumns.map((c) => (
                  <td key={c.key} className="table__num">
                    {/* A stage comes measured from the server; a span is
                        measured here, off the same two dates the row shows two
                        columns along, so the count and the dates behind it
                        cannot disagree. */}
                    <Days value={c.span ? spanDays(row, c.span) : row.gaps[c.key]} />
                  </td>
                ))}
                {!custom && (
                  <td className="table__num">
                    <Days value={totalDays(row, shown.start, shown.end)} />
                  </td>
                )}
                {dateColumns.map((c) => {
                  // The checkpoints off the ageing report itself are read here
                  // and corrected at source; only the seven stamps this
                  // application writes itself (the three CSD ones and the
                  // three Accounts hand-back ones) are editable, and only in
                  // the one row whose Edit button has been pressed.
                  //
                  // Even then, a stamp is editable only where there is one to
                  // edit: a stage not yet reached has no date to correct. Those
                  // stay a dash, and the status dropdown or the Accounts
                  // buttons are what move a GRN far enough for the stamp to
                  // exist.
                  const editable = isEditing && c.editable && row[c.key];
                  return (
                    <td key={c.key}>
                      {editable ? (
                        <DateField
                          value={fieldValue(row, c.key)}
                          disabled={saving}
                          onChange={(v) => editField(row, c.key, v)}
                        />
                      ) : (
                        <DateText value={row[c.key]} />
                      )}
                    </td>
                  );
                })}
                {isAdmin && (
                  <td>
                    {/* A GRN never sent to CSD has no handover to write to, so
                        there is nothing on this row to correct. */}
                    {!row.csdId ? (
                      <span className="table__miss" title="Not sent to CSD — no stamps to correct">
                        &mdash;
                      </span>
                    ) : isEditing ? (
                      /* Save, and only Save. The cell holds one button at a
                         time: Edit opens the row, Save closes it, and the row
                         is back to Edit once it is written. Saving with nothing
                         changed simply closes the row, which is what a Cancel
                         beside it would have done anyway. */
                      <button
                        type="button"
                        className="primary ghost--sm"
                        onClick={() => saveEdit(row)}
                        disabled={saving}
                        title={`Save the CSD dates on GRN ${row.dprNo}`}
                      >
                        {saving ? 'Saving…' : 'Save'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ghost ghost--sm"
                        onClick={() => startEdit(row)}
                        // One row at a time: opening a second while the first
                        // has unsaved changes would throw them away silently.
                        disabled={editingRow !== null || saving}
                        title={`Correct the CSD dates on GRN ${row.dprNo}`}
                      >
                        Edit
                      </button>
                    )}
                  </td>
                )}
              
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
              )} of ${int(data.total)}`}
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
  );
}
