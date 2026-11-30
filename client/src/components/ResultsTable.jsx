import { useId, useState } from 'react';
import { api } from '../api/client.js';
import { IconCheck, IconPencil, IconSend, IconSortBoth, IconSortDown, IconSortUp, IconTrash, IconUndo } from './icons.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import Sheet from './Sheet.jsx';
import TableFrame from './TableFrame.jsx';
import { chequeClearance, chequePrepared, STALE_CHEQUE_DAYS } from '../services/cheque.js';
import { awaitsAccounts } from '../services/csdSteps.js';
import {
  ageingDays,
  asBpadAgeRow,
  bpadAgeDays,
  bpadDesk,
  chequeAgeDays,
  grnStoreAgeDays,
  notIntegratedAgeDays,
  todayIso,
} from '../services/ageing.js';
import { useConfirm } from './ConfirmDialog.jsx';
import VendorCells, { VENDOR_CELL_COUNT } from './VendorCells.jsx';
import { ACCOUNTS_CHEQUE_VIEW, ACCOUNTS_GRN_VIEW, canHandToCsd, grnKeyOf } from '../services/resultsViews.js';

const currency = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatAmount(value) {
  if (value === null || value === undefined) return '';
  return currency.format(value);
}

export function formatDate(value) {
  if (!value) return '';
  const [y, m, d] = String(value).split('-');
  return d ? `${d}-${m}-${y}` : value;
}

/**
 * An amount cell, or a dash. For the GRN report's own optional figures --
 * Bill.Amount, Transport Amount, Add.Amount, Ded.Amount -- which are
 * genuinely blank on plenty of rows, not zero; a dash says so the same way it
 * does everywhere else in this table.
 */
export function formatAmountOrDash(value) {
  return value === null || value === undefined ? (
    <span className="table__miss">&mdash;</span>
  ) : (
    formatAmount(value)
  );
}

/**
 * The ageing report's amount columns, in the order the source sheet carries
 * them: NetAmt, the three adjustments that reduce it, then what is left to pay.
 */
/** The Total GRNS tab, as Results.jsx and the server both name it. */
const ALL = 'ALL';

const AMOUNT_COLUMNS = [
  { key: 'netAmt', label: 'NetAmt' },
  { key: 'adjPurReturn', label: 'AdjPurReturn' },
  { key: 'adjustedJv', label: 'AdjustedJV' },
  { key: 'tdsJv', label: 'TDSJV' },
  { key: 'payableAmount', label: 'PayableAmount' },
];

/**
 * The Status cell, once a GRN has been handed over: where it has got to at CSD.
 *
 * Queued reads as "Sent to CSD" rather than "Queued". From this table the fact
 * worth stating is that it went; that CSD have not answered yet is what the
 * absence of an answer means. The other three name CSD explicitly, because on
 * this tab every row already has a reconciliation status of its own and
 * "Approved" alone would not say by whom.
 *
 * The tones match the CSD screen's cards and pills exactly, so a row here and
 * the card counting it there are recognisably the same colour.
 */
const CSD_STAGES = {
  QUEUED: { label: 'Sent to CSD', tone: 'queued' },
  RECEIVED: { label: 'CSD received', tone: 'received' },
  APPROVED: { label: 'CSD approved', tone: 'approved' },
  REJECTED: { label: 'CSD rejected', tone: 'rejected' },
};

/**
 * MOVED_TO_ACCOUNTS is the one CSD stage not read straight off CSD_STAGES
 * above: CSD's own ladder ends there, but Accounts still has one step of its
 * own -- acknowledging the hand-back (see `accountsStage` on the row, and the
 * Action column's picker below) -- so the label has to say which side of that
 * step a GRN is on rather than sitting on one word forever.
 *
 * Neither reads "Moved to accounts": that phrase is already this tab's own
 * wording for a different fact (see MOVED_TO_ACCOUNTS below -- being on this
 * tab at all), so a column that repeated it would read as saying the same
 * thing twice about two different things.
 */
const ACCOUNTS_RETURN_STATES = {
  QUEUED: { label: 'Handover by CSD', tone: 'moved_to_accounts' },
  RECEIVED: { label: 'Accounts received', tone: 'approved' },
};

/**
 * Once Accounts has forwarded a received GRN on, the Status cell reads where
 * to rather than "Accounts received" -- that fact is done with by then. Bank
 * and Others need only their own name; Vendor further distinguishes the
 * vendor itself from the purchase department that stands in for it.
 */
const FORWARD_LABELS = {
  BANK: 'Sent to Bank',
  OTHERS: 'Sent to Others',
  COURIER: 'Sent to Courier',
};

function forwardedLabel(forwardedTo, forwardedRoute) {
  if (forwardedTo === 'VENDOR') {
    return forwardedRoute === 'PURCHASE_DEPT' ? 'Sent to Purchase Dept' : 'Sent to Vendor';
  }
  return FORWARD_LABELS[forwardedTo] || null;
}

/**
 * The other destination, in the Status cell.
 *
 * One state, where CSD has four. Records is a filing cabinet, not a queue:
 * nothing comes back from it, there is no screen showing what is in it, and no
 * stage for a row to move to. So "Sent to Records" is the whole of what this
 * column has to say about such a row, from the moment it is sent onwards.
 *
 * The received blue rather than the queued amber. Amber on the CSD side means
 * somebody still owes an answer; nobody owes one here, and colouring it as
 * though they did would put these rows on a chase list they do not belong on.
 */
const RECORDS_STATE = { label: 'Sent to Records', tone: 'received' };

/**
 * The Match cell, on the Total GRNS tab only.
 *
 * That tab is the two reconciliation buckets shown together, so each row has to
 * say which one it is in -- on the Pending and Valid GRNS tabs the tab itself
 * is the answer and the column would repeat it on every row.
 *
 * Two states, not three. The reconciliation still records which matched rows
 * had a differing bill number -- it is stored, and the CSD screen still reads
 * it -- but this table does not report it: a GRN found in the ageing report
 * has moved to accounts either way. So both matched statuses read the same
 * here.
 *
 * "Moved to accounts" is the export's own wording (see STATUS_LABELS in
 * services/exporter.js): the sheet is what gets forwarded and argued over, and
 * a column that reads differently on screen and in the file is a column two
 * people can disagree about while both looking at the right answer. Pending is
 * the one that is shortened -- the export spells it "Pending - not in
 * accounts", which on screen would say twice what the tab beside it says once.
 *
 * The tones are the status cards': warn for pending, the matched green for a
 * GRN that got through.
 */
const MOVED_TO_ACCOUNTS = {
  label: 'Moved to accounts',
  tone: 'valid',
  hint: 'Found in the ageing report',
};

const MATCH_STATES = {
  PENDING: { label: 'Pending', tone: 'pending', hint: 'Not found in the ageing report' },
  MATCHED: MOVED_TO_ACCOUNTS,
  MATCHED_WITH_DIFF: MOVED_TO_ACCOUNTS,
};

function MatchState({ status }) {
  const state = MATCH_STATES[status];
  if (!state) return <span className="table__miss">&mdash;</span>;
  return (
    <span className={`pill pill--${state.tone}`} title={state.hint}>
      {state.label}
    </span>
  );
}

/** How much of a remark shows before the rest goes behind Read more. */
const REMARK_PREVIEW_CHARS = 20;

/**
 * A remark, cut short with the rest one click away.
 *
 * The reason CSD rejected a bill is a sentence somebody wrote for somebody
 * else to act on, so it cannot be reduced to a tooltip -- but at full length on
 * every rejected row it pushes the rows apart and makes the column hard to
 * read down. So twenty characters show, and the rest opens on request.
 *
 * A flat character count, not a line clamp measured against the rendered box.
 * Twenty characters is the rule as asked for: it is the same preview on every
 * row whatever the column happens to be doing, and whether the button appears
 * is decided by the text itself rather than by what the browser made of it.
 *
 * Its own component because the open/closed state is per remark: opening one
 * must not open the rest of the column. A remark inside the limit gets no
 * button -- there is nothing behind it to read.
 */
export function Remark({ text }) {
  const [open, setOpen] = useState(false);
  const long = text.length > REMARK_PREVIEW_CHARS;

  return (
    <div className="table__sub table__wrap">
      {/* trimEnd, so the ellipsis never follows a space. */}
      {open || !long ? text : `${text.slice(0, REMARK_PREVIEW_CHARS).trimEnd()}…`}
      {long && (
        <>
          {' '}
          <button
            type="button"
            className="table__more"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            {open ? 'Read less' : 'Read more'}
          </button>
        </>
      )}
    </div>
  );
}

/** dd-MM-yyyy from a timestamptz, in the browser's own zone. */
function formatStamp(value) {
  const at = new Date(value);
  return Number.isFinite(at.getTime()) ? at.toLocaleDateString('en-GB') : '';
}

/**
 * "CSD rejected this before, and here is why" -- the line under a GRN that has
 * been round once already.
 *
 * A reopened GRN reads as unsent, and a re-sent one as an ordinary handover:
 * in neither case does anything else on the row say it has a history. That
 * history is exactly what somebody about to send it, or about to rule on it,
 * wants to know.
 *
 * Suppressed by the caller while the GRN is rejected RIGHT NOW -- the current
 * reason is already on the row, and two reasons stacked under one pill is a
 * cell nobody reads. Shown with no reason at all where the rejection predates
 * the day reasons were asked for: that it was turned down before is worth
 * saying on its own.
 */
export function PriorRejection({ prior }) {
  return (
    <div className="table__sub table__prior">
      <span className="table__prior-tag">Rejected before</span>{' '}
      {formatStamp(prior.rejectedAt)}
      {/* Remark is a block of its own, so the reason sits on the line under
          the tag rather than being run on after it with a dash. */}
      {prior.remarks && <Remark text={prior.remarks} />}
    </div>
  );
}

/**
 * The three cheque fields a row carries off the ageing report, and which key
 * of a cheque_edits entry holds the value each was changed TO -- the entry's
 * own `chequeNo`, `chqDate` and `paymentDocNo` are the values before that
 * edit. See ChequeHistoryHint and ChequeDetailsDialog, which both read them.
 */
const CHEQUE_EDIT_TO = {
  chequeNo: 'toChequeNo',
  chqDate: 'toChqDate',
  paymentDocNo: 'toPaymentDocNo',
};

/** How the three are headed -- on the table, and in the dialog that edits them. */
const CHEQUE_FIELD_LABELS = {
  chequeNo: 'Cheque No',
  chqDate: 'Cheque Date',
  paymentDocNo: 'PaymentDocNo',
};

/**
 * A cheque field's value with its blanks read alike: the report leaves a
 * column null, the server sends null, a cleared input holds '', and all three
 * mean the same thing here -- no value.
 */
function chequeValue(value) {
  return value === null || value === undefined ? '' : String(value);
}

/**
 * The value as it reads to a person: the word blank for an empty one, since a
 * line that says nothing says nothing; dd-MM-yyyy for a date, as the table
 * shows it.
 */
function chequeText(value, date) {
  return value === '' ? 'blank' : date ? formatDate(value) : value;
}

/**
 * The earlier-values line the Accounts desk asked for: after a change the old
 * details stay visible beneath the new ones -- "Was 004512" under the cheque
 * number somebody typed over it -- rather than being overwritten and gone.
 *
 * `edits` is the row's cheque history off the server (cheque_edits, newest
 * first), each entry carrying the three values before that edit and the three
 * after it; `field` is which of the three this cell shows, and `current` what
 * it shows now. The rule: walk the edits newest first; skip an edit that did
 * not touch this field (its before and after agree, since every save writes a
 * snapshot of all three); skip a before-value that is the cell's current value,
 * or one already listed -- a number changed and changed back is worth saying
 * once, not three times. What is left is every value the field has held and
 * no longer does, most recent first. Who made the change and when is in the
 * tooltip; the line itself is only the value, since that is what gets
 * compared against the report.
 *
 * Nothing at all with no history, which is most rows: the line is for the
 * ones somebody has corrected. The Cheque view's rows and the exports carry
 * no history, so they draw nothing here either.
 */
export function ChequeHistoryHint({ edits, field, current, date = false }) {
  if (!edits || edits.length === 0) return null;
  const toKey = CHEQUE_EDIT_TO[field];
  const seen = new Set([chequeValue(current)]);
  const earlier = [];
  for (const edit of edits) {
    const before = chequeValue(edit[field]);
    if (before === chequeValue(edit[toKey]) || seen.has(before)) continue;
    seen.add(before);
    earlier.push({ value: before, edit });
  }
  if (earlier.length === 0) return null;
  return (
    <>
      {earlier.map(({ value, edit }) => (
        <div
          key={value}
          className="table__sub"
          title={`Changed by ${edit.editedBy || 'someone'} on ${formatStamp(edit.editedAt)}`}
        >
          Was {chequeText(value, date)}
        </div>
      ))}
    </>
  );
}

/**
 * A row's status: whether the cheque cleared, and where it has been sent.
 *
 * Cheque cleared leads when there is a clearance date. A cleared cheque means
 * the vendor has actually been paid, which outranks where the paperwork has got
 * to -- and on the great majority of rows, which were never sent to CSD, it is
 * the only thing this column has to say.
 *
 * Short of that, the two ways a cheque can be in trouble with the bank lead
 * instead (chequeClearance in services/cheque.js): Stale, a cheque more than
 * 90 days past its Cheque Date as of the "Ageing as of" date and still not
 * cleared; and Uncleared, a cheque Accounts have sent on -- to the bank, the
 * vendor, a courier -- that the bank statements do not show paid yet.
 *
 * The CSD stage is not dropped for any of them, though. A GRN can be paid and
 * still be sitting with CSD, so when it is both, the stage follows underneath
 * rather than being replaced by the cheque.
 *
 * `stage` is null for the moment between the send resolving and the reload
 * landing -- the row on screen is still the one the server sent before it knew
 * -- so it falls back to QUEUED, which is where a send has just put it.
 */
/**
 * The Ageing cell: days from the bill being handed to Accounts
 * (BillHandOverToAcc) to the cheque being cut (ChqDate) -- see
 * services/ageing.js. While no cheque has been cut it counts to `asOf`, the
 * "Ageing as of" date in the toolbar. The figure alone is shown; the dates it
 * counts between are in the tooltip, so it can be checked.
 *
 * Negative where the cheque is dated before the handover -- an advance, cut
 * before the bill reached Accounts. A dash only with no handover date to count
 * from.
 *
 * Exported for Pharmacy Results, whose Accounts rows carry the BPAD bill
 * status's Accounts Received Date as billHandoverToAcc (their Vendor Age
 * report has no BillHandOverToAcc) -- `fromName` is what the dash's tooltip
 * calls the date that is missing.
 */
export function AgeingDays({ row, asOf, fromName = 'BillHandOverToAcc' }) {
  const days = ageingDays(row, asOf);
  const handedOver = formatDate(row.billHandoverToAcc);
  if (days === null) {
    return (
      <span className="table__miss" title={`No ${fromName} date to count from`}>
        &mdash;
      </span>
    );
  }
  const title = row.chqDate
    ? `Handed to Accounts ${handedOver}, cheque date ${formatDate(row.chqDate)}` +
      (days < 0 ? ' — cheque before handover' : '')
    : `Handed to Accounts ${handedOver}, no cheque date yet — days to ${
        asOf === todayIso() ? 'today' : formatDate(asOf)
      }`;
  return (
    <span title={title}>
      {days.toLocaleString('en-IN')} day{Math.abs(days) === 1 ? '' : 's'}
    </span>
  );
}

/**
 * The Age from GRN Date cell -- see bpadAgeDays in services/ageing.js. At
 * Stores it counts to `asOf`, the "Age as of" date in the toolbar; at any
 * other desk to the date the bill reached it. The dates it counts between are
 * in the tooltip, so it can be checked.
 *
 * The BPAD tab's and the Pending GRNs at BPAD view's, both: `row` is a BPAD
 * row, or a pending row through asBpadAgeRow, which reads the same.
 */
export function BpadAgeDays({ row, asOf }) {
  const days = bpadAgeDays(row, asOf);
  if (days === null) return <span className="table__miss">&mdash;</span>;
  const desk = bpadDesk(row);
  const to =
    desk === 'STORES'
      ? `still at Stores — days to ${asOf === todayIso() ? 'today' : formatDate(asOf)}`
      : desk === 'ACCOUNTS'
        ? `reached Accounts ${formatDate(row.accountsReceivedDate)}`
        : `reached BPAD ${formatDate(row.bpadReceivedDate)}`;
  return <span title={`GRN dated ${formatDate(row.grnDate)}, ${to}`}>{days.toLocaleString('en-IN')}</span>;
}

/**
 * An ageing column's header that sorts the table by it: a button inside the
 * header cell, pressing which hands `sortKey` to `onSort` -- oldest first,
 * then newest first, then the table's usual order (nextAgeSort in
 * services/ageing.js). The arrows say which way the column runs while it is
 * the sort, and `aria-sort` says so to a screen reader.
 *
 * A plain header without `onSort`, so a table that cannot sort a column draws
 * it as before. `title` is the column's own tooltip, with how to sort added.
 *
 * Exported for the BPAD tab, whose Age from GRN Date sorts the same way.
 */
export function SortableTh({ label, sortKey, sort, onSort, title, className = '' }) {
  // The button's hint, by id -- see below. Before the plain-header return, so
  // the hook runs on every render.
  const hintId = useId();
  if (!onSort) {
    return (
      <th className={className || undefined} title={title}>
        {label}
      </th>
    );
  }
  const dir = sort?.key === sortKey ? sort.dir : '';
  const next = dir === '' ? 'oldest first' : dir === 'desc' ? 'newest first' : 'in the usual order';
  const Arrows = dir === 'desc' ? IconSortDown : dir === 'asc' ? IconSortUp : IconSortBoth;
  return (
    <th
      className={`${className} table__sortable`.trim()}
      aria-sort={dir === 'desc' ? 'descending' : dir === 'asc' ? 'ascending' : undefined}
      title={`${title ? `${title}\n\n` : ''}Click to sort: oldest first, newest first, then the usual order`}
    >
      {/* Named by its words alone, which are also the column's name -- a
          screen reader reads that name with every cell, so what pressing it
          does is a description (a hidden node, left out of the name) rather
          than part of it. The current order is aria-sort, on the cell. */}
      <button
        type="button"
        className={`th-sort${dir ? ' is-sorted' : ''}`}
        onClick={() => onSort(sortKey)}
        aria-describedby={hintId}
      >
        <span>{label}</span>
        <Arrows size={13} />
        <span id={hintId} hidden>{`Press to show ${next}`}</span>
      </button>
    </th>
  );
}

/**
 * The Pending GRNs at BPAD view's Remarks, on the Accounts bills the Vendor
 * Ageing report has no GRN for -- BPAD has handed them to Accounts, the
 * Accounts system has not picked them up. The same bills the Not Integrated
 * in Accounts card counts on the BPAD view, and named the same. The export's
 * Remarks column spells it too (exporter.js cannot import this file).
 */
const NOT_INTEGRATED_REMARK = 'Not Integrated in Accounts';
const NOT_INTEGRATED_TITLE =
  'Not Integrated: the BPAD register has the bill at Accounts, but the Vendor Ageing report has no GRN for it';

/**
 * The Pending GRNs at GRN Store view's Age from GRN Date cell -- see
 * grnStoreAgeDays in services/ageing.js. Every row counts to `asOf`, the "Age
 * as of" date in the toolbar: none of them has reached a desk. The dates it
 * counts between are in the tooltip, as on the BPAD tab's column.
 */
export function GrnStoreAgeDays({ row, asOf }) {
  const days = grnStoreAgeDays(row, asOf);
  if (days === null) {
    return (
      <span className="table__miss" title="No GRN Date to count from">
        &mdash;
      </span>
    );
  }
  const to = asOf === todayIso() ? 'today' : formatDate(asOf);
  return (
    <span title={`GRN dated ${formatDate(row.dprDate)}, still at the GRN store — days to ${to}`}>
      {days.toLocaleString('en-IN')}
    </span>
  );
}

/** That column's header tooltip: what it counts, with the date written out. */
export function grnStoreAgeHeaderTitle(asOf) {
  return `Days from GRN Date to ${formatDate(asOf)} (the Age as of date) — still at the GRN store, with no BPAD desk on record to stop at`;
}

/**
 * What the Age from GRN Date header says it counts, for its tooltip -- the rule
 * per desk, with the "Age as of" date Stores counts to written out.
 */
export function bpadAgeHeaderTitle(asOf) {
  return (
    'Days from GRN Date — Accounts: to Accounts Received Date; ' +
    `Stores: to ${formatDate(asOf)} (the Age as of date); ` +
    'every other department: to BPAD Received Date'
  );
}

/**
 * The Not Integrated in Accounts bills' Ageing cell, on the BPAD view while
 * that card is pressed -- see notIntegratedAgeDays in services/ageing.js.
 * Every row counts from the day Accounts received the bill to `asOf`, the "Age
 * as of" date in the toolbar. The dates it counts between are in the tooltip,
 * as on Age from GRN Date.
 */
export function NotIntegratedAgeDays({ row, asOf }) {
  const days = notIntegratedAgeDays(row, asOf);
  if (days === null) {
    return (
      <span className="table__miss" title="No Accounts Received Date to count from">
        &mdash;
      </span>
    );
  }
  const to = asOf === todayIso() ? 'today' : formatDate(asOf);
  return (
    <span title={`Accounts received it ${formatDate(row.accountsReceivedDate)}, not in the Vendor Ageing report — days to ${to}`}>
      {days.toLocaleString('en-IN')}
    </span>
  );
}

/** That column's header tooltip: what it counts, with the date written out. */
export function notIntegratedAgeHeaderTitle(asOf) {
  return `Days from Accounts Received Date to ${formatDate(asOf)} (the Age as of date) — at Accounts in BPAD, and not yet in the Vendor Ageing report`;
}

// Exported, with AccountsStagePicker below, for Pharmacy Results: its rows
// carry these same fields off the pharmacies' own queue, and the Status and
// Action cells have to read exactly as they do here.
//
// `stepsOn` is the CSD steps switch the row was answered under (see
// services/csdSteps.js), on unless said.
//
// `chqDate` and `asOf` decide Stale: the cheque's date, and the "Ageing as of"
// date it is counted to -- today unless the page has one picked. `chequeStatus`
// is the bank statement's last word on the cheque (RETURNED when it came back),
// said in the tooltip. `cashPayment` marks a pharmacy cash bill, which has no
// cheque to clear. See chequeClearance in services/cheque.js.
export function RowStatus({ sent, stage, accountsStage, forwardedTo, forwardedRoute, forwardedName, forwardedMobile, forwardedDate, forwardedCourierName, forwardedDocketNo, forwardedRemarks, rejectRemarks, priorRejection, filed, clearedOn, chqDate = null, asOf = todayIso(), chequeStatus = null, cashPayment = false, stepsOn = true }) {
  // Only where there is no current one -- see PriorRejection.
  const prior = !rejectRemarks && priorRejection ? priorRejection : null;
  // With the CSD steps switched off there are no stages of CSD's left to
  // report: a GRN Accounts have not received yet reads "Sent to CSD" wherever
  // CSD had got to with it before the switch was thrown -- which is also what
  // the Accounts queue it is counted in is named for. Short of one they
  // rejected, which still says so: that is not waiting on Accounts.
  const awaiting =
    !stepsOn &&
    sent &&
    !forwardedTo &&
    stage !== 'REJECTED' &&
    !(stage === 'MOVED_TO_ACCOUNTS' && accountsStage === 'RECEIVED');
  // Records has no stages, so there is one thing to say about it and this is
  // it. A GRN cannot be at both destinations -- the dropdown that sends it goes
  // away once it has gone -- so the two never have to be shown together.
  const destination = sent
    ? awaiting
      ? CSD_STAGES.QUEUED
      : stage === 'MOVED_TO_ACCOUNTS'
        ? forwardedTo
          ? { label: forwardedLabel(forwardedTo, forwardedRoute), tone: 'approved' }
          : ACCOUNTS_RETURN_STATES[accountsStage] || ACCOUNTS_RETURN_STATES.QUEUED
        : CSD_STAGES[stage] || CSD_STAGES.QUEUED
    : filed
      ? RECORDS_STATE
      : null;

  // Who it was handed to and when, on hover -- set for VENDOR and OTHERS,
  // both hand-offs to a person, and too much detail for the pill itself.
  // OTHERS adds its own remark, since there is no vendor record or department
  // name behind that door to say what it actually was. Courier gets the same
  // treatment with its own two fields in place of a person's name and mobile
  // number, plus the same day every hand-off but Bank records.
  const forwardHint =
    forwardedTo === 'VENDOR' || forwardedTo === 'OTHERS'
      ? `Handed to ${forwardedName}, ${forwardedMobile}, on ${formatDate(forwardedDate)}` +
        (forwardedTo === 'OTHERS' && forwardedRemarks ? ` — ${forwardedRemarks}` : '')
      : forwardedTo === 'COURIER'
        ? `Handed to ${forwardedCourierName}, docket ${forwardedDocketNo}, on ${formatDate(forwardedDate)}`
        : undefined;

  if (clearedOn) {
    return (
      <>
        <span className="pill pill--approved" title={`Cleared by the bank on ${formatDate(clearedOn)}`}>
          Cheque cleared
        </span>
        {destination && <div className="table__sub">{destination.label}</div>}
        {prior && <PriorRejection prior={prior} />}
      </>
    );
  }

  // Not cleared: Stale or Uncleared, where either applies -- the pill leads,
  // with where the GRN has got to underneath, as under Cheque cleared above.
  // Forwarded is what the destination says it is: Accounts' own send-on, which
  // only follows a hand-back (or, with the CSD steps off, a direct receive).
  const forwarded = Boolean(sent && stage === 'MOVED_TO_ACCOUNTS' && forwardedTo);
  const clearance = chequeClearance({ clearedOn, chqDate, forwarded, cashPayment }, asOf);
  if (clearance === 'STALE' || clearance === 'UNCLEARED') {
    const returned = chequeStatus === 'RETURNED' ? ' The bank statement shows it returned.' : '';
    const days = chequeAgeDays(chqDate, asOf);
    const asOfText = asOf === todayIso() ? 'today' : `${formatDate(asOf)}, the Ageing as of date`;
    const title =
      clearance === 'STALE'
        ? `Cheque dated ${formatDate(chqDate)}: ${days.toLocaleString('en-IN')} days to ${asOfText} — more than ${STALE_CHEQUE_DAYS} — and the bank statements on file do not show it cleared.${returned}`
        : `${destination?.label || 'Sent on'}, and the bank statements on file do not show the cheque cleared yet.${returned}`;
    return (
      <>
        <span className={`pill ${clearance === 'STALE' ? 'pill--rejected' : 'pill--queued'}`} title={title}>
          {clearance === 'STALE' ? 'Stale' : 'Uncleared'}
        </span>
        {destination && (
          <div className="table__sub" title={forwardHint || undefined}>
            {destination.label}
          </div>
        )}
        {rejectRemarks && <Remark text={rejectRemarks} />}
        {prior && <PriorRejection prior={prior} />}
      </>
    );
  }

  if (!destination) {
    return (
      <>
        <span className="pill pill--unsent">Not sent</span>
        {/* The whole point of keeping the history: a GRN reopened by a new
            upload reads as unsent, and this is the only thing on the row that
            says it has been round before. */}
        {prior && <PriorRejection prior={prior} />}
      </>
    );
  }
  return (
    <>
      <span className={`pill pill--${destination.tone}`} title={forwardHint || rejectRemarks || undefined}>
        {destination.label}
      </span>
      {/* Why CSD rejected it. The reason is the whole point of a rejection
          from this side -- it is what Accounts have to act on -- so it reads
          in the cell rather than only on hover, cut to a couple of lines with
          the rest behind Read more. Only a rejected GRN carries one; see
          reject_remarks in schema.sql. */}
      {rejectRemarks && <Remark text={rejectRemarks} />}
      {prior && <PriorRejection prior={prior} />}
    </>
  );
}

/**
 * The Action cell's control: where to send this GRN.
 *
 * A dropdown rather than the single Send to CSD button it replaces, because
 * there are now two places a Valid GRN can go and neither is the obvious
 * default. Choosing acts at once -- the same way the CSD screen's stage picker
 * works -- so it is one gesture, not a choice followed by a confirmation.
 *
 * It rests on a prompt rather than on either destination, so nothing is
 * pre-selected: a box already reading "Send to CSD" invites a click that sends
 * to CSD by accident, and a handover is not something to undo casually.
 *
 * Once the GRN has gone, the dropdown is replaced by a Take back button while
 * it can still be recalled -- from CSD until they act on it, from Records at
 * any time -- and by where it went once it cannot. There is no moving it
 * straight from one destination to the other: take it back, then send it on.
 */
const SEND_CSD = 'CSD';
const SEND_RECORDS = 'RECORDS';

/**
 * The CSD stages a handover can still be taken back from -- kept in step by
 * hand with TAKE_BACK_STAGES in routes/csd.js, which is what actually refuses
 * the ones that cannot.
 *
 * While CSD have only queued or received it, nothing of theirs is undone by
 * recalling it. Once they have approved or rejected it they have answered, and
 * the answer is not this screen's to delete.
 */
const TAKE_BACK_STAGES = ['QUEUED', 'RECEIVED'];

/**
 * Whether the Take back option is offered on a row that has gone to CSD.
 *
 * Needs the dispatch's own id, which is what the endpoint addresses -- a row
 * still showing as sent from the optimistic flag set a moment ago has not been
 * reloaded yet and has no id to send, so it waits for the reload rather than
 * offering a button that cannot work.
 */
function canTakeBack(row, canCsd) {
  return Boolean(
    canCsd && row.csdDispatchId && TAKE_BACK_STAGES.includes(row.csdStage || 'QUEUED'),
  );
}

/**
 * Whether the Take back button is offered on a row filed to Records.
 *
 * No stage to check -- nobody acts on a filed GRN, so it can always be recalled
 * -- and no access check beyond this table's own, the same as sending it. Only
 * the record's id, for the same reason canTakeBack needs the dispatch's: a row
 * marked filed a moment ago by the optimistic flag has not been reloaded yet.
 */
function canTakeBackFiled(row) {
  return Boolean(row.recordsSent && row.recordsId);
}

/**
 * `grouped` is whether the chosen action will carry the rest of the row's
 * cheque with it (see chequeGroup). It changes no behaviour here; it is only
 * so the control can say what it is about to do, since a dropdown sitting on
 * one row that quietly acts on fifteen of them is the kind of surprise this
 * column cannot afford.
 *
 * Whether, not how many. How many is only known once the server has been
 * asked, and asking on every row of every render to fill in a tooltip would
 * be a request per row for a number nobody has looked at yet.
 */
function SendPicker({ row, sent, filed, busy, canCsd, chequeReady, grouped = false, onSend, onTakeBack }) {
  // Sent to CSD and still recallable -- the GRN went by mistake and CSD have
  // not acted on it yet.
  //
  // A plain Take back button. It used to be a dropdown resting on "Sent" with
  // Take back as its second option, which read as a label rather than a
  // control and left people unsure what to do with it. The Status column
  // beside this one already says it was sent, and pressing the button still
  // asks for confirmation before anything is taken back (see takeBack).
  if (sent && canTakeBack(row, canCsd)) {
    return (
      <button
        type="button"
        className="csd csd--take-back csd--recall"
        disabled={busy}
        onClick={() => onTakeBack(row, SEND_CSD)}
        aria-label={`Take GRN ${row.dprNo} back off the CSD queue`}
        title={
          grouped
            ? `GRN ${row.dprNo} is in the CSD queue. Taking it back takes every GRN paid by cheque ${row.chequeNo} back with it.`
            : `GRN ${row.dprNo} is in the CSD queue. Take it back while CSD have not acted on it.`
        }
      >
        <span className="csd__icon">
          <IconUndo size={14} />
        </span>
        {busy ? 'Taking back…' : 'Take back'}
      </button>
    );
  }

  // Filed to Records -- the same button, for the same mistake. Always offered
  // once the reload has brought the record's id: nothing happens to a GRN in
  // Records, so there is never a point after which it is too late.
  if (filed && !sent && canTakeBackFiled(row)) {
    return (
      <button
        type="button"
        className="csd csd--take-back csd--recall"
        disabled={busy}
        onClick={() => onTakeBack(row, SEND_RECORDS)}
        aria-label={`Take GRN ${row.dprNo} back from Records`}
        title={
          grouped
            ? `GRN ${row.dprNo} has been sent to Records. Taking it back takes every GRN paid by cheque ${row.chequeNo} back with it.`
            : `GRN ${row.dprNo} has been sent to Records. Take it back to send it somewhere else.`
        }
      >
        <span className="csd__icon">
          <IconUndo size={14} />
        </span>
        {busy ? 'Taking back…' : 'Take back'}
      </button>
    );
  }

  // Where it has gone, if it has. Both read as an arrival rather than as a
  // disabled control: the row is finished with, and the Status column beside
  // this one carries the detail.
  if (sent || filed) {
    return (
      <button
        type="button"
        className="csd csd--sent"
        disabled
        title={
          sent
            ? `GRN ${row.dprNo} is in the CSD queue`
            : `GRN ${row.dprNo} has been sent to Records`
        }
      >
        <span className="csd__icon">
          <IconCheck size={14} />
        </span>
        Sent
      </button>
    );
  }

  if (busy) {
    return (
      <button type="button" className="csd" disabled>
        <span className="csd__icon">
          <IconSend size={14} />
        </span>
        Sending…
      </button>
    );
  }

  /*
   * The two destinations are not gated alike, and the difference is the cheque.
   *
   * CSD are handed a cheque to take round, so a bill with none drawn up yet has
   * nothing to give them -- that option stays shut until the ageing report
   * fills one of the three cheque columns in. Records is a filing cabinet: a
   * bill reached accounts, accounts are done with it, and it goes on file
   * whether or not anybody ever wrote a cheque for it. Plenty never will --
   * a bill settled some other way, or one closed off -- and those are exactly
   * the rows that were stuck with no action at all while the whole picker was
   * disabled for want of a cheque.
   *
   * So the picker opens on every row that has reached accounts, and offers
   * only the destinations the row can take. `groupNote` is dropped from a
   * no-cheque row's wording because there is no group: chequePrepared is false
   * only when all three cheque columns are empty, the cheque number among
   * them, so chequeGroup has nothing to gather it by and files the one row.
   */
  const groupNote =
    grouped && chequeReady
      ? ` — this sends every GRN paid by cheque ${row.chequeNo}, not just this one`
      : '';
  const where = chequeReady ? 'to CSD or to Records' : 'to Records';

  return (
    <select
      className="stage-select send-select"
      value=""
      onChange={(e) => e.target.value && onSend(row, e.target.value)}
      aria-label={`Send GRN ${row.dprNo} ${where}${groupNote}`}
      title={`Send GRN ${row.dprNo} ${where}${groupNote}`}
    >
      <option value="">Send to…</option>
      {/* Two reasons this one is not offered, handled differently.

          No cheque prepared: the option is left out altogether. There is
          nothing to hand over yet, so the row's only move is Records; the
          ageing report's next upload fills the cheque in and brings it back.

          No access: an account holding none of the CS Department, Results or
          Accounts screens cannot hand a GRN over -- see canHandToCsd, and
          CSD_HANDOVER in routes/csd.js. It is the account that cannot, not the
          row, so the option stays, disabled, and says why. Records needs
          neither -- it is gated on the results screen, which anyone looking at
          this table already has. */}
      {chequeReady && (
        <option value={SEND_CSD} disabled={!canCsd}>
          {canCsd ? 'Send to CSD' : 'Send to CSD — no access'}
        </option>
      )}
      <option value={SEND_RECORDS}>Send to Records</option>
    </select>
  );
}

/**
 * The Action cell once CSD has handed a GRN back (csdStage reaches
 * MOVED_TO_ACCOUNTS) -- or, with the CSD steps switched off, as soon as it has
 * been sent to CSD, since there is no hand-back to wait for then (see
 * actionPicker): Accounts' own two moves, in the same shape as the CSD
 * screen's own stage picker throughout -- a dropdown resting on the current
 * state, offering what it may still move to, and a disabled button reading
 * the verdict once there is nowhere further to go.
 *
 * Two moves, not one control each: acknowledging receipt and choosing where
 * it goes on to are different questions asked at different times, so the
 * dropdown itself changes shape once Received rather than growing a second
 * control beside it. Send to Vendor and Others both open ForwardDetailsDialog
 * instead of acting on selection, because a hand-off to a person needs who
 * took it, on what number, and on what day before it means anything; Courier
 * opens the same dialog for its own two fields, a courier name and a docket
 * number, since a hand-off to a service needs proof of its own before it
 * means anything either. Bank alone acts at once, having no such record to
 * collect.
 */
export function AccountsStagePicker({ row, busy, grouped = false, onReceive, onForwardSimple, onOpenForwardForm }) {
  const accountsStage = row.csdAccountsStage || 'QUEUED';
  // Same job as SendPicker's own -- say what the move actually moves.
  const groupNote = grouped
    ? ` — this moves every GRN paid by cheque ${row.chequeNo}, not just this one`
    : '';

  if (accountsStage === 'RECEIVED' && row.csdForwardedTo) {
    const label = forwardedLabel(row.csdForwardedTo, row.csdForwardedRoute);
    return (
      <button
        type="button"
        className="stage-select stage-select--done"
        disabled
        title={`GRN ${row.dprNo}: ${label.toLowerCase()}. That is final.`}
      >
        {label}
      </button>
    );
  }

  if (accountsStage === 'RECEIVED') {
    return (
      <select
        className="stage-select"
        value="RECEIVED"
        disabled={busy}
        onChange={(e) => {
          const value = e.target.value;
          if (value === 'VENDOR' || value === 'COURIER') onOpenForwardForm(row, value);
          else if (value === 'BANK') onForwardSimple(row, value);
        }}
        aria-label={`Send GRN ${row.dprNo} on to its next destination${groupNote}`}
        title={`Send GRN ${row.dprNo} on to its next destination${groupNote}`}
      >
        <option value="RECEIVED">Received</option>
        <option value="BANK">Send to Bank</option>
        {/* Others lives inside this dialog now -- see the Where select in
            ForwardDetailsDialog -- rather than as a destination of its own
            here, since it is really a third door alongside Vendor and
            Purchase Department. */}
        <option value="VENDOR">Send to Vendor</option>
        <option value="COURIER">Send to Courier</option>
      </select>
    );
  }

  return (
    <select
      className="stage-select"
      value="QUEUED"
      disabled={busy}
      onChange={(e) => e.target.value === 'RECEIVED' && onReceive(row)}
      aria-label={`Acknowledge GRN ${row.dprNo} as received by Accounts${groupNote}`}
      title={`Acknowledge GRN ${row.dprNo} as received by Accounts${groupNote}`}
    >
      <option value="QUEUED">Queued</option>
      <option value="RECEIVED">Received</option>
    </select>
  );
}

/**
 * Send to Vendor and Send to Courier both open this dialog rather than acting
 * immediately, because a hand-off to a person or a service needs who took it,
 * on what number (or docket), and on what day before it means anything --
 * unlike Bank, which has no such record to collect and so still acts on
 * selection.
 *
 * Vendor carries a further choice on top of that: which of its three doors
 * the GRN went out of -- the vendor itself, the purchase department that
 * stands in for it, or Others, for a destination that is neither. That field
 * is left unchosen at first rather than defaulting to one of the three --
 * picking one is what reveals the fields below it, which is the closest a
 * plain form gets to a nested dropdown. Others is a door alongside the other
 * two rather than a destination of its own for the same reason Purchase
 * Department is: neither is a vendor record, but both are still something
 * accounts hands the GRN off through on the vendor's side of the ledger, and
 * Others additionally carries a remark, since there is no vendor record or
 * department name behind it to say what it actually was.
 *
 * `subject` names what is being sent -- "GRN 100234" for a single row, or
 * "12 GRNs" for a bulk send from the toolbar's own "Select multiple" -- and is
 * the only thing that differs between the two: the same fields, the same
 * validation and the same submit shape apply whether the answer is written to
 * one dispatch or copied across several. Exported so Results.jsx can reuse it
 * for its own bulk dialog rather than keeping a second copy of these fields.
 */
export function ForwardDetailsDialog({ subject, to, busy, error, onSubmit, onClose }) {
  const isVendor = to === 'VENDOR';
  const isCourier = to === 'COURIER';
  const [route, setRoute] = useState('');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [date, setDate] = useState('');
  const [courierName, setCourierName] = useState('');
  const [docketNo, setDocketNo] = useState('');
  const [remarks, setRemarks] = useState('');

  const othersChosen = isVendor && route === 'OTHERS';

  // Vendor's fields wait on the door being chosen -- Vendor, Purchase
  // Department or Others all reveal the same three below. Courier has no
  // door and none of these -- it gets its own pair, plus the shared Date.
  const showFields = isVendor && route;
  const label = isCourier ? 'Courier' : othersChosen ? 'Others' : 'Vendor';

  return (
    <Sheet label={`Send ${subject} to ${label}`} narrow onClose={busy ? () => {} : onClose}>
      <form
        className="sheet__form"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({ route, name, mobile, date, courierName, docketNo, remarks });
        }}
      >
        <div className="sheet__head">
          <h2>Send to {label}</h2>
        </div>

        <div className="sheet__body">
          {error && <div className="alert alert--error">{error}</div>}

          {isVendor && (
            <label className="field">
              <span className="field__label">Where</span>
              <select
                className="field__input"
                value={route}
                onChange={(e) => setRoute(e.target.value)}
                required
              >
                <option value="" disabled>
                  Choose where this goes…
                </option>
                <option value="VENDOR">Vendor</option>
                <option value="PURCHASE_DEPT">Purchase Department</option>
                <option value="OTHERS">Others</option>
              </select>
            </label>
          )}

          {/* Only once a door is chosen -- see the note above the component. */}
          {showFields && (
            <>
              <label className="field">
                <span className="field__label">Name</span>
                <input
                  className="field__input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="off"
                  required
                />
              </label>

              <label className="field">
                <span className="field__label">Mobile number</span>
                <input
                  className="field__input"
                  type="tel"
                  maxLength={12}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  autoComplete="off"
                  required
                />
              </label>

              <label className="field">
                <span className="field__label">Date</span>
                <input
                  className="field__input"
                  type="date"
                  lang="en-GB"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </label>

              {/* Others alone: there is no vendor record or department name
                  behind this door, so a remark is what explains it. */}
              {othersChosen && (
                <label className="field">
                  <span className="field__label">Remarks</span>
                  <textarea
                    className="field__input"
                    rows={3}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    required
                  />
                </label>
              )}
            </>
          )}

          {isCourier && (
            <>
              <label className="field">
                <span className="field__label">Courier name</span>
                <input
                  className="field__input"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  autoComplete="off"
                  required
                />
              </label>

              <label className="field">
                <span className="field__label">Docket number</span>
                <input
                  className="field__input"
                  value={docketNo}
                  onChange={(e) => setDocketNo(e.target.value)}
                  autoComplete="off"
                  required
                />
              </label>

              <label className="field">
                <span className="field__label">Date</span>
                <input
                  className="field__input"
                  type="date"
                  lang="en-GB"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </label>
            </>
          )}
        </div>

        <div className="sheet__foot">
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || (isVendor && !route)}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/**
 * One line per field an edit actually changed -- "Cheque No: 004512 → 004521"
 * -- for the dialog's Earlier values list. A field the edit left alone is not
 * a line: the server writes a snapshot of all three either way, so it is read
 * back here as before-against-after rather than taken as a change.
 */
function chequeEditLines(edit) {
  return Object.keys(CHEQUE_FIELD_LABELS).flatMap((field) => {
    const before = chequeValue(edit[field]);
    const after = chequeValue(edit[CHEQUE_EDIT_TO[field]]);
    if (before === after) return [];
    const date = field === 'chqDate';
    return [
      {
        field,
        text: `${CHEQUE_FIELD_LABELS[field]}: ${chequeText(before, date)} → ${chequeText(after, date)}`,
      },
    ];
  });
}

/**
 * Edit cheque details: Cheque No, Cheque Date and PaymentDocNo, typed over by
 * whoever holds the Edit cheque details tick box (accounts-cheque-edit in
 * config/screens.js on the server, and its Ph- twin), opened from the pencil
 * in the Cheque No cell.
 *
 * A dialog rather than three cells edited in place. The three sit well out to
 * the right of a wide table that is scrolled sideways to reach them, and a
 * cheque is one fact told in three parts -- the number, the day, the payment
 * it belongs to -- which are corrected together more often than apart. One
 * panel holds the three with their earlier values under them, so what the
 * report said is in view while it is being typed over, which a cell being
 * edited in the row could not show.
 *
 * Only the fields that changed are sent. The server records exactly what was
 * changed -- the history row and the activity log both say "Cheque no: a → b"
 * -- so a field left as it was must not travel and be written up as an edit
 * that did nothing. Nothing changed, nothing to save: the button stays off.
 * An emptied field is sent as an empty string, which the server reads as
 * "blank it" -- but not all three at once: the dialog is opened only on a GRN
 * whose cheque is prepared, and one with none of the three is no longer that,
 * so the button stays off for that too (allBlank), as the server refuses it.
 *
 * `save` is the API call -- api.updateChequeDetails for the hospitals,
 * api.phUpdateChequeDetails for the pharmacies, which is the one thing that
 * differs between the two screens. `onSaved` is called once it has resolved;
 * the dialog does not close itself, the parent clears the row and reloads.
 * `row` is the GRN as the table has it, read for its ageingId, its current
 * three values and its history. Its own busy and error, as the forward form
 * has: a refusal has to stay on the dialog where the fields are.
 */
export function ChequeDetailsDialog({ row, save, onSaved, onClose, keepChequeNo = false }) {
  const [chequeNo, setChequeNo] = useState(chequeValue(row.chequeNo));
  const [chqDate, setChqDate] = useState(chequeValue(row.chqDate));
  const [paymentDocNo, setPaymentDocNo] = useState(chequeValue(row.paymentDocNo));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The fields that differ from the row's, trimmed, with the row's blanks read
  // as the empty string -- what Save sends, and whether it is offered at all.
  const draft = { chequeNo, chqDate, paymentDocNo };
  const changed = {};
  for (const field of Object.keys(CHEQUE_FIELD_LABELS)) {
    const next = draft[field].trim();
    if (next !== chequeValue(row[field])) changed[field] = next;
  }
  const dirty = Object.keys(changed).length > 0;
  // All three cleared: not offered. The dialog is for a cheque that is
  // prepared, and a GRN with none of the three is no longer that -- the
  // server refuses such a save too (isChequePrepared in
  // services/chequeEdits.js).
  const allBlank = !chequeNo.trim() && !chqDate.trim() && !paymentDocNo.trim();
  // A pharmacy cash purchase keeps its Cheque No (`keepChequeNo`, which the
  // pharmacy page passes): without one the bill is a Cash Payment rather than
  // Cheque Prepared, and the server refuses that save as well
  // (routes/phAgeing.js).
  const chequeNoNeeded = keepChequeNo && !chequeNo.trim();
  const blocked = allBlank || chequeNoNeeded;

  async function submit(e) {
    e.preventDefault();
    if (!dirty || busy || blocked) return;
    setBusy(true);
    setError('');
    try {
      await save(row.ageingId, changed);
      // Not un-busied on success: the parent takes the dialog down in onSaved,
      // and a Save that lit up again for a frame first would invite a second
      // press.
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const history = row.chequeEdits || [];

  return (
    <Sheet label={`Edit cheque details for GRN ${row.dprNo}`} narrow onClose={busy ? () => {} : onClose}>
      <form className="sheet__form" onSubmit={submit}>
        <div className="sheet__head">
          <h2>Edit cheque details</h2>
          <p className="sheet__lead">
            GRN {row.dprNo}
            {row.vendorName ? ` · ${row.vendorName}` : ''}
          </p>
        </div>

        <div className="sheet__body">
          {error && <div className="alert alert--error">{error}</div>}

          <label className="field">
            <span className="field__label">Cheque No</span>
            <input
              className="field__input"
              value={chequeNo}
              onChange={(e) => setChequeNo(e.target.value)}
              maxLength={50}
              autoComplete="off"
            />
          </label>

          <label className="field">
            <span className="field__label">Cheque Date</span>
            <input
              className="field__input"
              type="date"
              lang="en-GB"
              value={chqDate}
              onChange={(e) => setChqDate(e.target.value)}
            />
          </label>

          <label className="field">
            <span className="field__label">PaymentDocNo</span>
            <input
              className="field__input"
              value={paymentDocNo}
              onChange={(e) => setPaymentDocNo(e.target.value)}
              maxLength={120}
              autoComplete="off"
            />
            {/* Blanking one field is a real answer -- a payment reference
                keyed against the wrong cheque comes off by clearing it -- so it
                is said, since an empty field usually reads as "not filled in
                yet". Blanking all three is not: see allBlank. */}
            <span className="field__hint">
              Clear a field to blank it, but leave at least one of the three filled in.
              {keepChequeNo && ' This is a cash purchase: keep the Cheque No filled in.'} The values you
              replace stay shown beneath the new ones as &ldquo;Was &hellip;&rdquo;.
            </span>
          </label>

          {/* What the three have been changed from before, newest first -- the
              same history the table's "Was …" lines are read from, laid out in
              full here with who made each change and when, since this is where
              somebody deciding whether to change it again will look. */}
          {history.length > 0 && (
            <div className="field">
              <span className="field__label">Earlier values</span>
              <ul className="cheque-history">
                {history.map((edit, i) => (
                  <li key={`${edit.editedAt}:${i}`}>
                    <div className="table__sub">
                      {formatStamp(edit.editedAt)} &middot; {edit.editedBy || 'someone'}
                    </div>
                    {chequeEditLines(edit).map((line) => (
                      <div key={line.field}>{line.text}</div>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="sheet__foot">
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !dirty || blocked}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/**
 * The results grid, in one of two layouts.
 *
 * Pending rows have no ageing entry, so every ageing column would be blank:
 * that layout is the GRN report's own columns -- plus, as Pending GRNs at BPAD
 * (`showBpad`), the register's Department, BPAD Received Date, Accounts
 * Received Date and Age from GRN Date, as the BPAD tab shows them, and a
 * Remarks column marking the Accounts bills that are Not Integrated.
 *
 * Valid GRNs is the accounts-side view, and it is the ageing report's own
 * figures throughout -- NetAmt through PayableAmount in place of the GRN
 * report's Total Amount, so no money column on that tab is the stores' number
 * -- bar one: the GRN report's Warehouse leads every layout, the store the
 * goods came into being how Accounts tell one desk's bills from another's. On
 * the Cheque view it is every warehouse the cheque's bills came from (see
 * chequeRows in routes/results.js). The handover date comes across
 * once, as BillHandOverToAcc right before the Ageing that counts from it, so
 * the figure can be checked on its own row -- the export carries it in the
 * same place (AGEING_COLUMNS in services/exporter.js).
 *
 * Cheque No comes off the ageing report too, at the end of the money columns:
 * it is the answer to "has this actually been paid, and by which cheque", which
 * is the next question after PayableAmount. It is blank on a bill not yet paid.
 * On the Accounts GRN view it, Cheque Date and PaymentDocNo can be typed over
 * on a GRN whose cheque is prepared, by whoever holds Edit cheque details
 * (`chequeEdit`, and ChequeDetailsDialog), and the values replaced stay beneath
 * the new ones as "Was …" -- see ChequeHistoryHint. The Cheque Not Prepared
 * section leaves the three off (`chequeColumns`).
 *
 * The rows that reached accounts with a differing bill number are counted
 * here like any other, and are not marked out.
 */
export default function ResultsTable({
  rows,
  status,
  batchId,
  onSent,
  multiMode,
  selected,
  onToggleRow,
  // The Accounts Department's GRN / Cheque view (see ACCOUNTS_GRN_VIEW in
  // services/resultsViews.js), or undefined for every column at once, which is
  // how the results screen shows the Accounts view.
  accountsView,
  // The date a bill with no cheque yet counts its Ageing to -- the page's
  // "Ageing as of" input, today until it is changed. See AgeingDays. On the
  // Pending GRNs at BPAD view, the day a bill still at Stores counts its Age
  // from GRN Date to -- the same input, reading "Age as of" there. And on the
  // Pending GRNs at GRN Store rows (showGrnStoreAge), the day every row counts
  // its Age from GRN Date to -- see GrnStoreAgeDays.
  ageingAsOf = todayIso(),
  // Whether these are the Pending GRNs at BPAD rows -- pending, with a BPAD
  // register on file -- which carry the register's desk and received dates
  // (see mapRow on the server). Adds Department, BPAD Received Date, Accounts
  // Received Date and Age from GRN Date, as the BPAD tab shows them, and
  // Remarks -- Not Integrated on the Accounts bills the Vendor Ageing report
  // has no GRN for.
  showBpad = false,
  // Whether these are the Pending GRNs at GRN Store rows -- Total GRNS
  // narrowed by that card. Adds Age from GRN Date, counted to the "Age as of"
  // date: the register has no entry for these, so no desk date to stop at.
  showGrnStoreAge = false,
  // The table's sort by an ageing column -- `{ key, dir }`, or null for its
  // usual order -- and what pressing an ageing header calls with that
  // column's key ('ageing', 'bpadAge', 'storeAge'). The page owns both: it
  // asks the server for the rows in that order, every page of them. Without
  // `onAgeSort` the headers are plain. See SortableTh.
  ageSort = null,
  onAgeSort,
  // The hospitals' CSD steps switch, as these rows were answered under it --
  // the page reads it off the rows' own answer (stepsOnIn in
  // services/csdSteps.js). On unless said, and then this table is exactly what
  // it has always been. Off, a GRN sent to CSD offers Received straight away
  // (see awaitsAccounts), with its Take back beneath while it can still be
  // recalled, and an administrator's Delete where it cannot.
  csdSteps = true,
  // Whether this account may type over Cheque No, Cheque Date and PaymentDocNo
  // -- the page passes can('accounts-cheque-edit') -- which draws the pencil in
  // the Cheque No cell that opens ChequeDetailsDialog, on the rows whose cheque
  // is prepared (the Cheque Prepared card's rows) and no others. Off, the three
  // columns still show, "Was …" lines and all: it is the account that cannot
  // edit, not the row.
  chequeEdit = false,
  // Whether the GRN layout carries the cheque's three own columns -- Cheque
  // No, Cheque Date, PaymentDocNo. Off on the Cheque Not Prepared section,
  // where they would be blank on every row and nothing is edited.
  chequeColumns = true,
  // Called after a save, so the page reloads its rows and cards: the Ageing
  // column, the cheque groups and the Cheque Prepared / Not Prepared counts
  // all read the values that were just changed.
  onChequeEdited,
  // Whether the page is asking for these rows again -- a filter, card, page or
  // sort changed -- with these still on screen until the answer lands. The
  // table says so over itself; see TableFrame.
  loading = false,
}) {
  const { can, isAdmin } = useAuth();

  // Three layouts out of two questions: which report's columns does this tab
  // carry?
  //
  // `showGrnSide` is the stores' side -- the GRN report's five amounts, Total
  // Amount among them. Pending has nothing else (bar the BPAD register's four
  // columns, where `showBpad` adds them), and Valid GRNS deliberately drops
  // them, so that no money column on the accounts tab is the stores' number.
  // Total GRNS keeps them, because on a mixed list they are the only money
  // figure a pending row has. Warehouse is on every layout, the Accounts ones
  // included: which store a bill came through is how it is told apart there.
  //
  // `showAgeing` is the accounts side -- the ageing amounts and the CSD
  // controls, which only a GRN that reached accounts can use at all. Division
  // is neither: it is on every tab, since a Pending row's is resolved from
  // configuration rather than read off an ageing entry.
  //
  // Total GRNS shows both, which is what makes it the widest tab; it is also
  // the only one whose rows are not all of a kind, so it alone leads with a
  // Match column saying which bucket each row is in.
  const isAll = status === ALL;
  const isPending = status === 'PENDING';
  const showGrnSide = isPending || isAll;
  const showAgeing = !isPending;
  // Cheque view: a row per cheque, so the per-GRN columns -- GRN No and Date,
  // Bill No and Date, Focus doc_no and the ageing amounts -- give way to the
  // cheque's own summed Cheque Amount. GRN view keeps every per-GRN column and
  // leaves off only Account No (showChequeDetail); the cheque's own three
  // columns stay on it, see showChequeFields below.
  const byCheque = showAgeing && accountsView === ACCOUNTS_CHEQUE_VIEW;
  const showGrnDetail = !byCheque;
  const showChequeDetail = showAgeing && accountsView !== ACCOUNTS_GRN_VIEW;
  // The Accounts GRN view now shows the cheque's three own columns -- Cheque
  // No, Cheque Date, PaymentDocNo -- because a prepared cheque's can be typed
  // over there (see chequeEdit and ChequeDetailsDialog). Not on the Cheque Not
  // Prepared section (chequeColumns), where all three are blank by definition.
  // Account No stays off the GRN view (showChequeDetail): it is the
  // configuration screen's, not the report's, and nobody edits it here.
  const showChequeFields = showAgeing && !byCheque && chequeColumns;
  // The Ageing column -- days from BillHandOverToAcc to ChqDate -- on the
  // Accounts layout only (Accounts, and its Cheque Not Prepared section): the
  // question of how long Accounts took to cut a cheque is theirs.
  const showAccountsAgeing = showAgeing && !isAll;
  // Which GRNs are in flight, and which have landed since this table was drawn.
  //
  // A set rather than one GRN number: every action in this column now acts on
  // the whole cheque group the row belongs to (see chequeGroup below), so the
  // pickers on all of those rows have to read as busy at once rather than only
  // the one that was used.
  //
  // Whether a GRN is queued is the server's answer -- it arrives on the row as
  // csdSent -- so `justSent` is only there to bridge the gap between the POST
  // resolving and the reload finishing, which would otherwise show the button
  // springing back to "Send to CSD" for a moment.
  const [busy, setBusy] = useState(() => new Set());
  const [justSent, setJustSent] = useState(() => new Set());
  // Taking a GRN back off the CSD queue or out of Records is the one
  // destructive thing this table does, so it asks first -- the same dialog
  // the CSD screen's own version of this action uses.
  const [confirm, confirmDialog] = useConfirm();
  const [justFiled, setJustFiled] = useState(() => new Set());
  // Whether the action in flight is a take-back -- see takeBack.
  const [recalling, setRecalling] = useState(false);
  const [error, setError] = useState('');
  // The row ForwardDetailsDialog is open for, or null, and which of its two
  // destinations (VENDOR or COURIER) it was opened for -- Others is a door
  // inside the Vendor dialog rather than a destination of its own, see the
  // note on ForwardDetailsDialog. Its own error is kept apart from the
  // table's: a rejected submit has to stay on the dialog where the fields
  // are, not flash below a table the dialog is covering.
  const [forwardFormRow, setForwardFormRow] = useState(null);
  const [forwardFormTo, setForwardFormTo] = useState(null);
  const [forwardFormError, setForwardFormError] = useState('');
  // The row the Edit cheque details dialog is open for, or null. The dialog
  // keeps its own busy and error, for the same reason the forward form does.
  const [chequeFormRow, setChequeFormRow] = useState(null);

  // The header row below, counted. Seven columns every layout shares --
  // Division through Vendor Code -- and the rest by the flags above. Kept
  // in step by hand; it is only read to span the "nothing found" row across
  // the full width.
  const columnCount =
    (multiMode && showAgeing ? 1 : 0) + // bulk-select checkbox
    (isAll ? 1 : 0) + // Match
    1 + // Warehouse, on every layout
    4 + // Division, GRN No (Cheque No on Cheque view), Vendor, Vendor Code
    VENDOR_CELL_COUNT + // MSME No, MSME Status, Inter, Supply Type
    (showGrnDetail ? 3 : 0) + // GRN Date, Bill No, Bill Date
    // Bill.Amount, Transport Amount, Total Amount, Add.Amount, Ded.Amount
    (showGrnSide ? 5 : 0) +
    // Department, BPAD Received Date, Accounts Received Date, Age from GRN
    // Date, Remarks
    (showBpad ? 5 : 0) +
    (showGrnStoreAge ? 1 : 0) + // Age from GRN Date, at the GRN store
    // Focus doc_no and the amounts, or the Cheque Amount in their place
    (showAgeing ? (showGrnDetail ? 1 + AMOUNT_COLUMNS.length : 1) : 0) +
    // Cheque No, Cheque Date and PaymentDocNo on the GRN layouts; Cheque Date
    // and PaymentDocNo beside the pinned Cheque No on the Cheque view (its
    // Cheque Amount is counted with the amounts above); Account No wherever
    // showChequeDetail. So Total GRNS 4, the Cheque view 3, the Accounts GRN
    // view 3.
    (showChequeFields ? 3 : 0) +
    (byCheque ? 2 : 0) +
    (showChequeDetail ? 1 : 0) +
    (showAccountsAgeing ? 2 : 0) + // BillHandOverToAcc, Ageing
    (showAgeing ? 2 : 0); // Status, Action

  // justSent, justFiled and busy hold grnKeyOf keys -- a GRN's number and
  // Location -- since two branches can each have a GRN of one number.
  const isSent = (row) => row.csdSent || justSent.has(grnKeyOf(row));
  const isFiled = (row) => row.recordsSent || justFiled.has(grnKeyOf(row));

  /**
   * Where a row has got to in its own journey, as the three questions this
   * table asks of it: could it still be sent anywhere, is it a hand-back
   * Accounts has not acknowledged yet, or is it one Accounts has received and
   * not forwarded on. Only one is ever true at a time -- they are consecutive
   * steps -- even though nothing here enforces that.
   *
   * They do two jobs now. They decide whether a row may show the bulk-select
   * checkbox at all (see canBulkSelect, and Results.jsx's own copies of the
   * same three checks, which decide what ticking one is then allowed to do);
   * and they are what chequeGroup below reads to work out which same-cheque
   * rows a per-row picker should carry with it.
   *
   * `canSend` is kept apart from `canBulkCsd` because `canHandToCsd(can)` is a fact
   * about the account, not about the row: Send to Records is open to anyone
   * looking at this table, and which rows travel together is decided by what
   * the rows are, not by which of the two destinations was picked.
   *
   * There are two of the first question, because the two destinations do not
   * ask the same thing of a row. `canFile` is the part both agree on -- the row
   * reached accounts, CSD have not had it, and it has not already gone
   * somewhere -- and `canSend` is that plus a cheque, which only CSD need. See
   * the note in SendPicker for why Records does not.
   */
  const canFile = (row) =>
    row.status !== 'PENDING' &&
    row.csdStage !== 'MOVED_TO_ACCOUNTS' &&
    !isSent(row) &&
    !isFiled(row);
  const canSend = (row) =>
    canFile(row) &&
    // No cheque drawn up yet, so there is nothing to hand over -- the same bar
    // the Send picker puts on its CSD option.
    chequePrepared(row) === true;
  const canBulkCsd = (row) => canHandToCsd(can) && canSend(row);
  // A hand-back Accounts have not acknowledged -- or, with the CSD steps off,
  // any GRN sent to CSD that they have not: see awaitsAccounts.
  const canBulkReceive = (row) => awaitsAccounts(row, csdSteps);
  const canBulkForward = (row) =>
    row.csdStage === 'MOVED_TO_ACCOUNTS' && row.csdAccountsStage === 'RECEIVED' && !row.csdForwardedTo;
  const canBulkSelect = (row) => canBulkCsd(row) || canBulkReceive(row) || canBulkForward(row);

  /** A cheque this big would be a data problem, not a payment run. */
  const GROUP_PAGE_SIZE = 200;
  const GROUP_MAX_PAGES = 10;

  /**
   * The rows an action chosen on one row actually applies to: that row, plus
   * every other GRN the same cheque pays that is at the same point in its own
   * journey.
   *
   * A cheque pays a group of bills and moves as one thing -- it is handed to
   * CSD once, comes back once, and goes on to the bank or the vendor once --
   * so acting on one of its bills and leaving the rest behind was never the
   * intent.
   *
   * Asked of the SERVER rather than filtered out of `rows`, which is the one
   * thing this could not be done locally. The table is ordered by the GRN
   * report's serial number, so a cheque's bills are scattered the whole length
   * of it -- one real cheque here pays fifteen GRNs spread from row 155 to row
   * 2,382 of 6,621 -- and at any page size all but one of them are off screen.
   * Filtering the page found a group of one and sent a group of one, which is
   * exactly what it looked like from the outside.
   *
   * The fetch carries no other filter, so it finds the cheque's bills wherever
   * the table happens to be narrowed to at the time. Branch scope still
   * applies -- the server puts it on every query regardless of what is asked
   * for -- so this can never reach a row the account may not see.
   *
   * `eligible` is what keeps the group honest: a same-cheque bill that has
   * already been sent, or that CSD has already ruled on, is not dragged into
   * an action that would be refused for it. It is the same check the
   * bulk-select checkbox uses, so a picker and a tick build the same group.
   *
   * A row with no cheque number is its own group of one -- there is nothing to
   * group it by, and gathering every blank together would be a coincidence of
   * missing data rather than a cheque.
   */
  async function chequeGroup(row, eligible) {
    if (!row.chequeNo) return [row];

    const found = [];
    for (let page = 1; page <= GROUP_MAX_PAGES; page += 1) {
      const data = await api.results(batchId, {
        status: ALL,
        chequeNo: row.chequeNo,
        page,
        pageSize: GROUP_PAGE_SIZE,
      });
      found.push(...data.rows);
      if (page >= data.totalPages) break;
    }

    const group = found.filter(eligible);
    // The row the action was chosen on always belongs to its own group, even
    // if the fetch or the predicate disagrees -- it is what the person
    // pressed, and it is the one row whose action must not silently do
    // nothing.
    return group.some((r) => grnKeyOf(r) === grnKeyOf(row)) ? group : [row, ...group];
  }

  /** Mark a group in flight, and hand back its GRNs' keys (grnKeyOf). */
  function beginBusy(group) {
    const keys = group.map(grnKeyOf);
    setBusy(new Set(keys));
    return keys;
  }

  /**
   * Send a GRN to its destination -- and with it every other GRN the same
   * cheque pays, wherever in the table it falls, since the cheque is what is
   * actually being handed over.
   *
   * Each still goes over as its own POST; the server has no bulk endpoint.
   * Firing them together and reloading once is what makes it one action.
   *
   * The whole row goes to the server either way, which is what lets the two
   * calls read alike here. CSD keeps its own snapshot of the fields its queue
   * holds -- a handover has to still read correctly once this upload has been
   * deleted or replaced by next month's -- while Records keeps only the GRN
   * number, having no screen to read anything back on.
   */
  async function send(row, destination) {
    // Busy on the one row first, so the control it was chosen on stops
    // responding while the group is being worked out, then on the whole group
    // once it is known.
    beginBusy([row]);
    setError('');
    try {
      // Which rows travel with it depends on where it is going: a cheque is
      // handed to CSD as one thing, and filing is the same action over the same
      // group. The predicates differ only on the cheque, and only ever for a
      // row that has none -- which is a group of one anyway, having no cheque
      // number to be grouped by.
      const group = await chequeGroup(row, destination === SEND_RECORDS ? canFile : canSend);
      const keys = beginBusy(group);
      await Promise.all(
        group.map((r) => {
          const payload = { ...r, batchId: typeof batchId === 'number' ? batchId : null };
          return destination === SEND_RECORDS ? api.sendToRecords(payload) : api.sendToCsd(payload);
        }),
      );
      const land = destination === SEND_RECORDS ? setJustFiled : setJustSent;
      land((prev) => new Set([...prev, ...keys]));
      // Let the page reload, so the rows carry the server's own answer from
      // here on and the CSD screen's count is not stale behind this one.
      onSent?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(new Set());
    }
  }

  /**
   * Take a GRN back from where it was sent -- the undo for one sent by mistake,
   * from the CSD queue or from Records.
   *
   * The dispatch or record row is deleted, which is what taking it back means
   * here: `csdSent` and `recordsSent` are read from those tables rather than
   * stored on the result, so the GRN comes back to Accounts as one that has
   * not been sent anywhere, Send picker and all. For CSD the CSD screen loses
   * the row at the same time, being a view of the same table.
   *
   * Confirmed, because it is destructive and silent -- nothing on either
   * screen afterwards says the GRN was ever sent. From CSD it is refused by the
   * server once CSD have acted (see TAKE_BACK_STAGES in routes/csd.js); the
   * button is not offered then either, and the two disagree only in the
   * seconds between CSD approving it and this page reloading, which is what
   * the error is for. From Records it is never refused -- nothing happens to a
   * GRN there to make it too late.
   *
   * `recalling` is up for as long as this runs. With the CSD steps switched off
   * a row carries its Take back under Accounts' own picker, and both go busy
   * together -- so that button has to know whether the action in flight is its
   * own before it says "Taking back…" (see the Action cell).
   */
  async function takeBack(row, from = SEND_CSD) {
    setRecalling(true);
    try {
      await recall(row, from);
    } finally {
      setRecalling(false);
    }
  }

  async function recall(row, from) {
    const fromRecords = from === SEND_RECORDS;
    const place = fromRecords ? 'Records' : 'the CSD queue';
    // The whole cheque went over together, so the whole cheque comes back
    // together -- undoing a grouped send one row at a time would be the one
    // gesture on this column that still had to be repeated.
    beginBusy([row]);
    setError('');

    let group;
    try {
      group = await chequeGroup(
        row,
        fromRecords ? canTakeBackFiled : (r) => canTakeBack(r, canHandToCsd(can)),
      );
    } catch (err) {
      setError(err.message);
      setBusy(new Set());
      return;
    }

    const many = group.length > 1;
    const ok = await confirm({
      title: many ? `Take these ${group.length} GRNs back?` : 'Take this GRN back?',
      message: many
        ? `Cheque ${row.chequeNo} pays ${group.length} GRNs that are in ${place}. All of them will come out of it and go back to Accounts as ones that have not been sent. They can be sent again afterwards.`
        : `GRN ${row.dprNo} will come out of ${place} and go back to Accounts as one that has not been sent. It can be sent again afterwards.`,
      confirmLabel: 'Take back',
    });
    if (!ok) {
      setBusy(new Set());
      return;
    }

    const keys = beginBusy(group);
    try {
      await Promise.all(
        group.map((r) =>
          fromRecords ? api.removeFromRecords(r.recordsId) : api.removeFromCsd(r.csdDispatchId),
        ),
      );
      // The optimistic flags from a send made earlier in this page's life would
      // otherwise go on claiming the rows are sent after the reload disagrees.
      (fromRecords ? setJustFiled : setJustSent)((prev) => {
        const next = new Set(prev);
        for (const key of keys) next.delete(key);
        return next;
      });
      onSent?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(new Set());
    }
  }

  /**
   * Whether the administrator's Delete is offered on a row: a handover that can
   * no longer be taken back -- the rule the CS Department screen offers its own
   * Delete by -- on the GRN view only, since Delete removes one handover and a
   * Cheque view row stands for several.
   *
   * Only read with the CSD steps switched off, which is when that screen is
   * not there to do it from.
   */
  const canDeleteHandover = (row) =>
    Boolean(isAdmin && !byCheque && row.csdDispatchId && !TAKE_BACK_STAGES.includes(row.csdStage || 'QUEUED'));

  /**
   * Delete a handover that can no longer be taken back -- handleDeleteRecord
   * on the CS Department screen, offered here once the CSD steps are switched
   * off and that screen is hidden with them. With Received now one click after
   * Send, a cheque received by mistake would otherwise have no way back short
   * of switching the whole side's steps on again.
   *
   * One row, as there, not the cheque group every other control in this column
   * acts on: those are moves in the process, and a cheque moves whole; this is
   * a correction to one row somebody got wrong.
   *
   * Administrator-only, and the server says so too (requireAdmin on the route).
   */
  async function deleteHandover(row) {
    const ok = await confirm({
      title: 'Delete this handover?',
      message: [
        `GRN ${row.dprNo} and its CSD record — everything recorded on it since it was sent — will be deleted. This cannot be undone.`,
        'It goes back to Accounts as a GRN that was never handed over.',
      ],
      confirmLabel: 'Delete handover',
    });
    if (!ok) return;

    beginBusy([row]);
    setError('');
    try {
      await api.deleteCsdRecord(row.csdDispatchId);
      // An optimistic flag from a send made earlier in this page's life would
      // otherwise go on claiming the row is sent after the reload disagrees.
      setJustSent((prev) => {
        const next = new Set(prev);
        next.delete(grnKeyOf(row));
        return next;
      });
      onSent?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(new Set());
    }
  }

  /**
   * Accounts' one move on a GRN CSD has handed back: acknowledge it. With the
   * CSD steps switched off it is their move on any GRN sent to CSD, taken
   * straight from there (canBulkReceive). Keyed on the CSD dispatch id, not
   * the GRN number -- that is what the endpoint addresses, and it is the same
   * id whichever tab this table is showing.
   */
  async function receiveAccounts(row) {
    beginBusy([row]);
    setError('');
    try {
      const group = await chequeGroup(row, canBulkReceive);
      beginBusy(group);
      await Promise.all(group.map((r) => api.receiveAccountsReturn(r.csdDispatchId)));
      onSent?.();
    } catch (err) {
      setError(err.message);
      // Drawn with the steps off, a refusal may mean they have been switched
      // back on since: the rows are read again, which brings the switch they
      // are now answered under, and the table stops offering what the server
      // has just turned away.
      if (!csdSteps) onSent?.();
    } finally {
      setBusy(new Set());
    }
  }

  /** Bank: nothing further to say, so this acts the moment it is picked. */
  async function forwardSimple(row, to) {
    beginBusy([row]);
    setError('');
    try {
      const group = await chequeGroup(row, canBulkForward);
      beginBusy(group);
      await Promise.all(group.map((r) => api.forwardAccountsReturn(r.csdDispatchId, { to })));
      onSent?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(new Set());
    }
  }

  /**
   * Vendor or Courier: the dialog's own submit, once its fields are in.
   *
   * The dialog only ever opens for VENDOR or COURIER (see AccountsStagePicker
   * and forwardFormTo), but its "Where" select folds a third door in under
   * Vendor -- Others. That is a form-level choice, not the server's: the API
   * still knows Others as its own destination (`to: 'OTHERS'`), the same as
   * before this was nested here, so a route of OTHERS is translated back into
   * a plain destination on the way out rather than sent as `route`, which the
   * server would reject as neither VENDOR nor PURCHASE_DEPT.
   */
  async function submitForwardForm({ route, name, mobile, date, courierName, docketNo, remarks }) {
    const to = forwardFormTo === 'VENDOR' && route === 'OTHERS' ? 'OTHERS' : forwardFormTo;
    // One form, filled in once, copied onto every dispatch the same cheque
    // pays -- the bills went out of the door in one envelope, so they were
    // handed to one person on one day.
    beginBusy([forwardFormRow]);
    setForwardFormError('');
    try {
      const group = await chequeGroup(forwardFormRow, canBulkForward);
      beginBusy(group);
      await Promise.all(
        group.map((r) =>
          api.forwardAccountsReturn(r.csdDispatchId, {
            to,
            ...(to === 'VENDOR' ? { route } : {}),
            ...(to === 'OTHERS' ? { remarks } : {}),
            ...(to === 'COURIER' ? { courierName, docketNo, date } : {}),
            ...(to === 'VENDOR' || to === 'OTHERS' ? { name, mobile, date } : {}),
          }),
        ),
      );
      setForwardFormRow(null);
      onSent?.();
    } catch (err) {
      setForwardFormError(err.message);
    } finally {
      setBusy(new Set());
    }
  }

  /**
   * The Action cell's control for a row that has reached accounts: Accounts'
   * own picker once a GRN is theirs to receive or send on, the Send picker
   * until then.
   *
   * "Theirs to receive" is a GRN CSD have handed back -- and, with the CSD
   * steps switched off, any GRN sent to CSD (awaitsAccounts). With the steps
   * on that second test adds nothing: it is true only of a handed-back row,
   * which the first already is.
   */
  const actionPicker = (row) =>
    row.csdStage === 'MOVED_TO_ACCOUNTS' || awaitsAccounts(row, csdSteps) ? (
      <AccountsStagePicker
        row={row}
        busy={busy.has(grnKeyOf(row))}
        grouped={Boolean(row.chequeNo)}
        onReceive={receiveAccounts}
        onForwardSimple={forwardSimple}
        onOpenForwardForm={(r, to) => {
          setForwardFormError('');
          setForwardFormRow(r);
          setForwardFormTo(to);
        }}
      />
    ) : (
      <SendPicker
        row={row}
        sent={isSent(row)}
        filed={isFiled(row)}
        busy={busy.has(grnKeyOf(row))}
        canCsd={canHandToCsd(can)}
        chequeReady={chequePrepared(row) === true}
        grouped={Boolean(row.chequeNo)}
        onSend={send}
        onTakeBack={takeBack}
      />
    );

  return (
    <>
      {error && <div className="alert alert--error">{error}</div>}
      <TableFrame loading={loading}>
      <table className={multiMode && showAgeing ? 'table table--pinned-select' : 'table'}>
        <thead>
          <tr>
            {multiMode && showAgeing && (
              <th
                className="table__select table__pin table__pin--select"
                aria-label="Select for bulk send"
              />
            )}
            {isAll && <th>Match</th>}
            {/* The GRN report's Warehouse, on every layout. On the Cheque view
                every warehouse the cheque's bills came from, comma-separated:
                one cheque can pay bills from several stores. */}
            <th>Warehouse</th>
            {/* One column on every tab: the ageing report's own DivisionCode
                where the row has one, and the configuration screen's resolved
                branch code where it does not -- a Pending row has no ageing
                entry to read a DivisionCode off. See branchDivisionCode on
                the server. Pinned alongside GRN No -- see .table__pin in
                styles.css -- since the two together are what a row is looked
                up by once the table is scrolled sideways. */}
            <th className="table__pin table__pin--division">Division</th>
            {/* On Cheque view the cheque is what a row is looked up by, so it
                takes GRN No's pinned place. */}
            <th className="table__pin table__pin--grn">{byCheque ? 'Cheque No' : 'GRN No'}</th>
            {showGrnDetail && <th>GRN Date</th>}
            {showGrnDetail && <th>Bill No</th>}
            {showGrnDetail && <th>Bill Date</th>}
            <th>Vendor</th>
            {/* The code used to sit under the name and was not shown at all.
                Both are columns now: a code tucked under a name cannot be read
                down the column or lined up against the row above it, which is
                the whole reason for having it beside the name. */}
            <th>Vendor Code</th>
            {/* The vendor's details off the Vendor Master -- its MSME
                registration, and the Inter and Supply Type picked there -- see
                VendorCells. On every layout, the Cheque view's included: they
                are about the vendor, and every layout has one. */}
            <th>MSME No</th>
            <th>MSME Status</th>
            <th>Inter</th>
            <th>Supply Type</th>
            {/* The GRN report's own amount breakdown, in its source order --
                Bill.Amount and Transport Amount make up Total Amount, and
                Add.Amount / Ded.Amount adjust it further. A Pending row is
                read straight off this report, so all five are worth showing
                rather than only the total they arrive at. */}
            {showGrnSide && <th className="table__num">Bill.Amount</th>}
            {showGrnSide && <th className="table__num">Transport Amount</th>}
            {showGrnSide && <th className="table__num">Total Amount</th>}
            {showGrnSide && <th className="table__num">Add.Amount</th>}
            {showGrnSide && <th className="table__num">Ded.Amount</th>}
            {/* Where the BPAD register says each pending bill is, straight
                after the GRN report's own columns: its Pending With Dept. and
                the two dates the register reports, as the BPAD tab shows them
                -- then Age from GRN Date, by the BPAD tab's own rule. See
                BpadAgeDays. */}
            {showBpad && <th title="Pending With Dept. in the BPAD register">Department</th>}
            {showBpad && <th>BPAD Received Date</th>}
            {showBpad && <th>Accounts Received Date</th>}
            {showBpad && (
              <SortableTh
                label="Age from GRN Date"
                sortKey="bpadAge"
                sort={ageSort}
                onSort={onAgeSort}
                className="table__num"
                title={bpadAgeHeaderTitle(ageingAsOf)}
              />
            )}
            {/* Not Integrated on the Accounts bills the Vendor Ageing report
                has no GRN for -- the Not Integrated in Accounts card's bills,
                by the card's own test (bpadNotIntegrated on the server). */}
            {showBpad && <th title={NOT_INTEGRATED_TITLE}>Remarks</th>}
            {/* The same place on the Pending GRNs at GRN Store rows, where the
                one rule is GRN Date to the "Age as of" date. See
                GrnStoreAgeDays. */}
            {showGrnStoreAge && (
              <SortableTh
                label="Age from GRN Date"
                sortKey="storeAge"
                sort={ageSort}
                onSort={onAgeSort}
                className="table__num"
                title={grnStoreAgeHeaderTitle(ageingAsOf)}
              />
            )}
            {showAgeing && showGrnDetail && <th>Focus doc_no</th>}
            {showAgeing &&
              showGrnDetail &&
              AMOUNT_COLUMNS.map((c) => (
                <th key={c.key} className="table__num">
                  {c.label}
                </th>
              ))}
            {showChequeFields && <th>Cheque No</th>}
            {/* The day the cheque was cut, off the ageing report -- beside the
                cheque it belongs to, and not to be read as the day it cleared.
                That is the bank's answer, and it is in Status. */}
            {(byCheque || showChequeFields) && <th>Cheque Date</th>}
            {/* Every PayableAmount the cheque pays, added up on the server --
                see chequeRows in routes/results.js. */}
            {byCheque && <th className="table__num">Cheque Amount</th>}
            {/* The ageing report's own reference for the payment -- "Pmt:SE1/
                26-27/RTG/929", "ADVP:..." for an advance. After the cheque
                rather than beside Focus doc_no, because it identifies the
                payment that cheque belongs to and is read with it. Off the
                report, so it is blank on a row the report has not paid yet,
                which is most of them.

                Headed as the report spells it, which is how NetAmt through
                PayableAmount beside it are headed and how every sheet of the
                export spells it -- one name for the column wherever it is
                read. */}
            {(byCheque || showChequeFields) && <th>PaymentDocNo</th>}
            {/* The account the branch banks through, off the configuration
                screen rather than off any of the three reports -- so it sits
                after the cheque, as the account that cheque was drawn on. */}
            {showChequeDetail && <th>Account No</th>}
            {/* The day the bill reached Accounts, off the ageing report --
                headed as the report and the export spell it. Right before the
                Ageing, which counts from it. */}
            {showAccountsAgeing && (
              <th title="BillHandOverToAcc in the Vendor Ageing report: the day the bill was handed to Accounts. Ageing counts from this date.">
                BillHandOverToAcc
              </th>
            )}
            {/* Days from the bill being handed to Accounts to the cheque being
                cut -- or to the "Ageing as of" date, marked so, while no cheque
                has been. See AgeingDays above. */}
            {showAccountsAgeing && (
              <SortableTh
                label="Ageing"
                sortKey="ageing"
                sort={ageSort}
                onSort={onAgeSort}
                className="table__num"
                title={`Days from BillHandOverToAcc to ChqDate — to ${formatDate(ageingAsOf)} (the Ageing as of date) while there is no ChqDate`}
              />
            )}
            {showAgeing && <th>Status</th>}
            {/* Last, and pinned to the right edge -- see .table__pin--action in
                styles.css -- so the row's controls stay in reach however far
                the table has been scrolled sideways. */}
            {showAgeing && <th className="table__pin table__pin--action">Action</th>}
          </tr>
        </thead>
        <tbody>
          {/* The header stays: which columns a tab has is worth seeing even when
              nothing matches, and the table not vanishing keeps the page from
              jumping as a search is typed. */}
          {rows.length === 0 && (
            <tr>
              <td className="table__empty" colSpan={columnCount}>
                Matches not found
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={byCheque ? `${row.chequeNo}:${grnKeyOf(row)}` : grnKeyOf(row)}>
              {multiMode && showAgeing && (
                <td className="table__select table__pin table__pin--select">
                  {canBulkSelect(row) && (
                    <input
                      type="checkbox"
                      checked={selected.has(grnKeyOf(row))}
                      onChange={() => onToggleRow(row)}
                      aria-label={
                        byCheque
                          ? `Select cheque ${row.chequeNo} for a bulk action`
                          : `Select GRN ${row.dprNo} for a bulk action`
                      }
                    />
                  )}
                </td>
              )}
              {isAll && (
                <td>
                  <MatchState status={row.status} />
                </td>
              )}
              <td>{row.warehouse || <span className="table__miss">&mdash;</span>}</td>
              <td className="table__mono table__pin table__pin--division">
                {row.divisionCode || row.branchDivisionCode || (
                  <span className="table__miss">&mdash;</span>
                )}
              </td>
              {byCheque ? (
                <td className="table__mono table__pin table__pin--grn">
                  {row.chequeNo || <span className="table__miss">&mdash;</span>}
                  {row.chequeGrnCount != null && (
                    <div className="table__sub">
                      {`${row.chequeGrnCount} GRN${row.chequeGrnCount === 1 ? '' : 's'}`}
                    </div>
                  )}
                </td>
              ) : (
                <td className="table__mono table__pin table__pin--grn">{row.dprNo}</td>
              )}
              {showGrnDetail && <td>{formatDate(row.dprDate)}</td>}
              {showGrnDetail && <td className="table__mono">{row.billNo}</td>}
              {showGrnDetail && <td>{formatDate(row.billDate)}</td>}
              <td>{row.vendorName}</td>
              <td className="table__mono">
                {row.vendorCode || <span className="table__miss">&mdash;</span>}
              </td>
              <VendorCells row={row} />
              {showGrnSide && <td className="table__num">{formatAmountOrDash(row.billAmount)}</td>}
              {showGrnSide && (
                <td className="table__num">{formatAmountOrDash(row.transportAmount)}</td>
              )}
              {showGrnSide && <td className="table__num">{formatAmount(row.totalAmount)}</td>}
              {showGrnSide && <td className="table__num">{formatAmountOrDash(row.addAmount)}</td>}
              {showGrnSide && <td className="table__num">{formatAmountOrDash(row.dedAmount)}</td>}
              {showBpad && (
                <td>{row.pendingWithDept || <span className="table__miss">&mdash;</span>}</td>
              )}
              {showBpad && (
                <td>{formatDate(row.bpadReceivedDate) || <span className="table__miss">&mdash;</span>}</td>
              )}
              {showBpad && (
                <td>
                  {formatDate(row.accountsReceivedDate) || <span className="table__miss">&mdash;</span>}
                </td>
              )}
              {showBpad && (
                <td className="table__num">
                  <BpadAgeDays row={asBpadAgeRow(row)} asOf={ageingAsOf} />
                </td>
              )}
              {showBpad && (
                <td>
                  {row.bpadNotIntegrated ? (
                    <span className="pill pill--gap" title={NOT_INTEGRATED_TITLE}>
                      {NOT_INTEGRATED_REMARK}
                    </span>
                  ) : (
                    <span className="table__miss">&mdash;</span>
                  )}
                </td>
              )}
              {showGrnStoreAge && (
                <td className="table__num">
                  <GrnStoreAgeDays row={row} asOf={ageingAsOf} />
                </td>
              )}
              {showAgeing && showGrnDetail && (
                <td className="table__mono">
                  {row.ageingGrnNo || <span className="table__miss">&mdash;</span>}
                </td>
              )}
              {showAgeing &&
                showGrnDetail &&
                AMOUNT_COLUMNS.map((c) => (
                  <td key={c.key} className="table__num">
                    {/* A pending row has no ageing entry, so these are not
                        zero -- there is no figure. A dash says that; 0.00 would
                        claim the vendor is owed nothing. */}
                    {row[c.key] === null || row[c.key] === undefined ? (
                      <span className="table__miss">&mdash;</span>
                    ) : (
                      formatAmount(row[c.key])
                    )}
                  </td>
                ))}
              {showChequeFields && (
                <td className="table__mono">
                  <div className="cheque-cell">
                    {row.chequeNo || <span className="table__miss">&mdash;</span>}
                    {/* The pencil opens ChequeDetailsDialog for all three
                        cheque fields -- see chequeEdit. Only on a GRN whose
                        cheque is prepared, by the Cheque Prepared card's own
                        rule (chequePrepared, which is null on a Pending row),
                        and with an ageing entry to write to: ageingId is null
                        wherever the server found no entry to pair the row with.
                        The server refuses any other row as well. */}
                    {chequeEdit && row.ageingId && chequePrepared(row) === true && (
                      <button
                        type="button"
                        className="icon-btn ghost icon-btn--row"
                        title={`Edit cheque details for GRN ${row.dprNo}`}
                        aria-label={`Edit cheque details for GRN ${row.dprNo}`}
                        onClick={() => setChequeFormRow(row)}
                      >
                        <IconPencil size={14} />
                      </button>
                    )}
                  </div>
                  <ChequeHistoryHint edits={row.chequeEdits} field="chequeNo" current={row.chequeNo} />
                </td>
              )}
              {(byCheque || showChequeFields) && (
                <td>
                  {formatDate(row.chqDate) || <span className="table__miss">&mdash;</span>}
                  <ChequeHistoryHint edits={row.chequeEdits} field="chqDate" current={row.chqDate} date />
                </td>
              )}
              {byCheque && <td className="table__num">{formatAmountOrDash(row.chequeAmount)}</td>}
              {(byCheque || showChequeFields) && (
                /* Mono, like every other identifier in this table: it is a
                   reference to be read character by character and compared,
                   not a phrase. A dash where the report carries none, which is
                   how every other unanswered cell here reads. */
                <td className="table__mono">
                  {row.paymentDocNo || <span className="table__miss">&mdash;</span>}
                  <ChequeHistoryHint
                    edits={row.chequeEdits}
                    field="paymentDocNo"
                    current={row.paymentDocNo}
                  />
                </td>
              )}
              {showChequeDetail && (
                <td className="table__mono">
                  {/* Blank when the row's branch has no account recorded, or
                      no configured branch claims it -- there is nothing to
                      show, and a dash says so as it does everywhere else.
                      Also blank while no cheque has been drawn up: the
                      account is the one that cheque is drawn on, so with no
                      cheque there is no account to name yet. */}
                  {(chequePrepared(row) !== false && row.accountNo) || (
                    <span className="table__miss">&mdash;</span>
                  )}
                </td>
              )}
              {showAccountsAgeing && (
                <td>{formatDate(row.billHandoverToAcc) || <span className="table__miss">&mdash;</span>}</td>
              )}
              {showAccountsAgeing && (
                <td className="table__num">
                  <AgeingDays row={row} asOf={ageingAsOf} />
                </td>
              )}
              {showAgeing && (
                <td>
                  {row.status === 'PENDING' ? (
                    <span className="table__miss">&mdash;</span>
                  ) : (
                    <RowStatus
                      sent={isSent(row)}
                      stage={row.csdStage}
                      accountsStage={row.csdAccountsStage}
                      forwardedTo={row.csdForwardedTo}
                      forwardedRoute={row.csdForwardedRoute}
                      forwardedName={row.csdForwardedName}
                      forwardedMobile={row.csdForwardedMobile}
                      forwardedDate={row.csdForwardedDate}
                      forwardedCourierName={row.csdForwardedCourierName}
                      forwardedDocketNo={row.csdForwardedDocketNo}
                      forwardedRemarks={row.csdForwardedRemarks}
                      rejectRemarks={row.csdRejectRemarks}
                      priorRejection={row.priorRejection}
                      filed={isFiled(row)}
                      clearedOn={row.chequeClearedOn}
                      chqDate={row.chqDate}
                      asOf={ageingAsOf}
                      chequeStatus={row.chequeStatus}
                      stepsOn={csdSteps}
                    />
                  )}
                </td>
              )}
              {/* A pending GRN has no ageing entry, so there is nothing to
                  hand over and nothing for CSD to have done with it. On Total
                  GRNS those two cells are dashes rather than a disabled button
                  and a "Not sent" pill, which would both read as a step not yet
                  taken when it is one that cannot be. */}
              {showAgeing && (
                <td className="table__pin table__pin--action">
                  {row.status === 'PENDING' ? (
                    <span className="table__miss" title="Not in the ageing report yet — nothing to hand over">
                      &mdash;
                    </span>
                  ) : csdSteps ? (
                    actionPicker(row)
                  ) : (
                    /* The CSD steps are switched off: the same picker, with the
                       two things the CS Department screen used to be the place
                       for stacked under it. Take back, while the GRN is still
                       CSD's to give back -- the picker above is Accounts' own
                       by then, and has no room for it. And an administrator's
                       Delete, where it no longer is.

                       Take back steps aside while the row is busy with
                       something else: Received being recorded would otherwise
                       have it read "Taking back…" underneath. */
                    <div className="row-actions">
                      {actionPicker(row)}
                      {awaitsAccounts(row, false) &&
                        canTakeBack(row, canHandToCsd(can)) &&
                        (!busy.has(grnKeyOf(row)) || recalling) && (
                        <SendPicker
                          row={row}
                          sent
                          filed={false}
                          busy={busy.has(grnKeyOf(row))}
                          canCsd={canHandToCsd(can)}
                          chequeReady={chequePrepared(row) === true}
                          grouped={Boolean(row.chequeNo)}
                          onSend={send}
                          onTakeBack={takeBack}
                        />
                      )}
                      {canDeleteHandover(row) && (
                        <button
                          type="button"
                          className="csd csd--delete"
                          disabled={busy.has(grnKeyOf(row))}
                          onClick={() => deleteHandover(row)}
                          title={`Delete the CSD record for GRN ${row.dprNo} — it goes back to Accounts as never handed over`}
                        >
                          <span className="csd__icon">
                            <IconTrash size={14} />
                          </span>
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      </TableFrame>
      {confirmDialog}
      {forwardFormRow && (
        <ForwardDetailsDialog
          /* Named for the whole cheque the submit will act on, not for the row
             the picker was used on -- a dialog headed "Send GRN 1234 to
             Vendor" that then forwards fifteen of them would be lying about
             what pressing Send does. No count: the group is only counted once
             the server has been asked, which is after this is submitted. */
          subject={
            forwardFormRow.chequeNo
              ? `every GRN on cheque ${forwardFormRow.chequeNo}`
              : `GRN ${forwardFormRow.dprNo}`
          }
          to={forwardFormTo}
          busy={busy.has(grnKeyOf(forwardFormRow))}
          error={forwardFormError}
          onSubmit={submitForwardForm}
          onClose={() => setForwardFormRow(null)}
        />
      )}
      {chequeFormRow && (
        <ChequeDetailsDialog
          row={chequeFormRow}
          /* The hospitals' route. Pharmacy Results draws its own copy of this
             dialog with the pharmacies' (api.phUpdateChequeDetails), which is
             the one thing that differs between the two. */
          save={api.updateChequeDetails}
          onSaved={() => {
            setChequeFormRow(null);
            onChequeEdited?.();
          }}
          onClose={() => setChequeFormRow(null)}
        />
      )}
    </>
  );
}
