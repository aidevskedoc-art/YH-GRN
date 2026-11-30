/**
 * Builds the Excel downloads, in the browser.
 *
 * The server hands over the rows as JSON and nothing else; the workbook itself
 * is assembled here with ExcelJS. That keeps the API to one job -- answering
 * with data -- and means a 1,200-row export costs the server a query rather
 * than a query plus a few hundred kilobytes of workbook held in memory.
 *
 * Only the columns marked numeric carry numbers. Everything else stays a
 * string, so a bill number like 3610006395 or 26-27/HT/001 is not reinterpreted
 * by Excel as a number or a date when the file is reopened.
 *
 * Two layouts exist. The default reconciliation layout carries both sides of
 * the match, because "Moved to accounts" and "Needs review" only mean anything
 * next to the ageing row they matched. The Pending layout is the GRN report's
 * own column set, in the source file's order and with its exact header
 * spelling -- a pending row has no ageing counterpart, so the ageing columns
 * would all be blank, and the file is meant to be handed back to the stores as
 * the same sheet they sent, annotated.
 */
import { api } from '../api/client.js';
import {
  HOSPITAL_CHAIN,
  ageBucketOf,
  chainFor,
  spanDays,
  spanId,
  spanLabel,
  spansIn,
  stageLabel,
  totalDays,
} from './stages.js';
import { awaitsAccounts, stepsOnIn } from './csdSteps.js';
import { chequeNotRequired, chequePrepared, paymentNotRequired, rowChequeClearance } from './cheque.js';
import { ageingDays, asBpadAgeRow, bpadAgeDays, grnStoreAgeDays, notIntegratedAgeDays, todayIso } from './ageing.js';

/*
 * The GRNs / Cheques switch's two values. Spelled here rather than imported
 * from resultsViews.js, which imports this file -- and must match it, since
 * they are the same values the server's `view` parameter takes.
 */
const ACCOUNTS_GRN_VIEW = 'grn';
const ACCOUNTS_CHEQUE_VIEW = 'cheque';

/**
 * The Accounts Status values a row per cheque can never show: each is a bill
 * with no cheque drawn up, and the Cheques view lists cheques. A sheet of one
 * of them is read by GRN whatever the switch says, rather than written empty
 * -- as the table on screen is (PharmacyResults.jsx reads this too). CASH_PAYMENT
 * is the pharmacies' cash bill, which has no cheque either.
 */
export const NO_CHEQUE_PROGRESS = new Set([
  'CHEQUE_NOT_PREPARED',
  'CHEQUE_NOT_REQUIRED',
  'PAYMENT_NOT_REQUIRED',
  'CASH_PAYMENT',
]);

/**
 * Whether an Accounts sheet is read a row per cheque under the GRNs / Cheques
 * switch's `view`: an Accounts sheet, not a Supply Type one (those are the
 * Cheque Not Prepared section's), and not one of the no-cheque Status values.
 */
export function sheetByCheque(sheet, view) {
  return (
    view === ACCOUNTS_CHEQUE_VIEW &&
    sheet.status === 'VALID' &&
    !sheet.supplyType &&
    !NO_CHEQUE_PROGRESS.has(sheet.progress)
  );
}

/**
 * The vendor's details off the Vendor Master, beside the vendor on every GRN
 * sheet as on every GRN table -- see services/vendorMsme.js on the server: its
 * MSME registration and MSME Status, and the Inter and Supply Type picked on
 * the Vendor Master screen. Text: an Udyam number is an identifier. A blank is
 * a vendor the Vendor Master has no row for, which is not the same as
 * Non-MSME, No or Regular.
 *
 * `group` is for the ageing sheet, whose header carries a band over its
 * columns; every other sheet ignores it.
 */
const VENDOR_COLUMNS = (group) => [
  { key: 'msmeNo', label: 'MSME No', ...(group ? { group } : {}) },
  { key: 'msmeStatus', label: 'MSME Status', ...(group ? { group } : {}) },
  { key: 'inter', label: 'Inter', ...(group ? { group } : {}) },
  { key: 'supplyType', label: 'Supply Type', ...(group ? { group } : {}) },
];

const COLUMNS = [
  { key: 'status', label: 'Status' },
  { key: 'warehouse', label: 'Warehouse' },
  { key: 'divisionCode', label: 'Division' },
  { key: 'dprNo', label: 'GRN No (DPR.No)' },
  { key: 'poNo', label: 'PO No' },
  { key: 'dprDate', label: 'GRN Date', date: true },
  { key: 'billNo', label: 'Bill No' },
  { key: 'billDate', label: 'Bill Date', date: true },
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorName', label: 'Vendor Name' },
  ...VENDOR_COLUMNS(),
  // The GRN report's own amount breakdown, in its source order -- see the
  // same four columns on GRN_COLUMNS below.
  { key: 'billAmount', label: 'Bill.Amount', numeric: true },
  { key: 'transportAmount', label: 'Transport Amount', numeric: true },
  { key: 'totalAmount', label: 'Total Amount', numeric: true },
  { key: 'addAmount', label: 'Add.Amount', numeric: true },
  { key: 'dedAmount', label: 'Ded.Amount', numeric: true },
  { key: 'ageingGrnNo', label: 'Focus doc_no' },
  { key: 'ageingBranchCode', label: 'Branch Code' },
  { key: 'ageingBillNo', label: 'Ageing Bill No' },
  { key: 'ageingVendorName', label: 'Ageing Vendor Name' },
  { key: 'billHandoverToAcc', label: 'Handed To Accounts', date: true },
];

/**
 * The Accounts sheets' Ageing: the handover date it counts from, and the days
 * from it to the cheque date -- or to the "as of" date picked on screen while
 * there is none, which the third column says, since a sheet has no room for
 * the table's "till" line. Negative where the cheque predates the handover (an
 * advance), which Ageing To says. Worked out in sheetRows, by the table's own
 * rule (services/ageing.js).
 */
const AGEING_COLUMNS = [
  { key: 'billHandoverToAcc', label: 'BillHandOverToAcc', date: true },
  { key: 'ageingDays', label: 'Ageing (days)', integer: true },
  { key: 'ageingTo', label: 'Ageing To' },
];

/**
 * Valid GRNs -- both matched statuses, the ones that agree on the bill number
 * and the ones that do not. Every row here has an ageing entry, so the
 * accounts side leads throughout: Division carries the ageing report's
 * DivisionCode, and the amount columns come across with their source
 * spelling. The GRN report's Warehouse leads it all, as on the table.
 *
 * Four columns the reconciliation layout carries are dropped here, all for the
 * same reason -- on this tab they say nothing a reader needs. Total Amount is
 * the stores' figure, and NetAmt through PayableAmount are the accounts one;
 * Branch Code, Ageing Bill No and Ageing Vendor Name are the ageing side of a
 * comparison this report no longer draws. The handover date does come across,
 * but as BillHandOverToAcc beside the Ageing it is counted from (see
 * AGEING_COLUMNS) rather than among the reconciliation's columns.
 */
const MATCHED_COLUMNS = [
  { key: 'status', label: 'Status' },
  { key: 'warehouse', label: 'Warehouse' },
  { key: 'divisionCode', label: 'Division' },
  { key: 'dprNo', label: 'GRN No (DPR.No)' },
  { key: 'poNo', label: 'PO No' },
  { key: 'dprDate', label: 'GRN Date', date: true },
  { key: 'billNo', label: 'Bill No' },
  { key: 'billDate', label: 'Bill Date', date: true },
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorName', label: 'Vendor Name' },
  ...VENDOR_COLUMNS(),
  { key: 'ageingGrnNo', label: 'Focus doc_no' },
  { key: 'netAmt', label: 'NetAmt', numeric: true },
  { key: 'adjPurReturn', label: 'AdjPurReturn', numeric: true },
  { key: 'adjustedJv', label: 'AdjustedJV', numeric: true },
  { key: 'tdsJv', label: 'TDSJV', numeric: true },
  { key: 'payableAmount', label: 'PayableAmount', numeric: true },
  // Text, not numeric: a cheque number is an identifier, and 063851 read as a
  // number reopens in Excel as 63851.
  { key: 'chequeNo', label: 'Cheque No' },
  // The day the cheque was cut, from the ageing report -- not the day it
  // cleared, which is the bank's answer in Cheque Status beside it.
  { key: 'chqDate', label: 'Cheque Date', date: true },
  // The report's own reference for the payment the cheque belongs to
  // ("Pmt:SE1/26-27/RTG/929"). Here rather than beside Focus doc_no so the
  // sheet runs in the same order as the table it is taken off.
  //
  // Text, for the reason Cheque No is: it is an identifier, and one that
  // carries colons and slashes Excel would otherwise try to read as something
  // else. PaymentDocNo, the ageing report's own spelling and the one the CSD
  // and register sheets already use -- one name for it across the workbook and
  // the screen, rather than a friendlier one on the sheet that happens to
  // mirror the table.
  { key: 'paymentDocNo', label: 'PaymentDocNo' },
  // Whether a cheque has been drawn up at all, which is the three columns
  // above read as one answer -- or, with none drawn up and nothing left to
  // pay, that none is needed. The same three answers the cheque cards count
  // by (see CHEQUE_PREPARED in routes/results.js). Derived rather than stored,
  // so it lives in toCell below.
  //
  // Right after the three it is read off, and before Cheque Status, which is
  // the next thing that happens to a cheque once one exists.
  { key: 'chequePrepared', label: 'Cheque Prepared' },
  // Days from BillHandOverToAcc to ChqDate -- to today while there is no
  // ChqDate -- as the table's Ageing column (ageing_days in routes/results.js).
  ...AGEING_COLUMNS,
  // The bank statement's answer on that cheque. Blank when no statement carries
  // the number, which is not the same as "not cleared".
  { key: 'chequeStatus', label: 'Cheque Status' },
  { key: 'csdStage', label: 'CSD Status' },
];

/**
 * The cheque's own columns. The CSD queue's GRN view leaves them off; the
 * Accounts table on GRN view keeps the first three and leaves off Account No,
 * which it shows on Cheque view (ResultsTable's showChequeFields and
 * showChequeDetail) -- see the two Accounts sets below.
 */
const CHEQUE_DETAIL_KEYS = new Set(['chequeNo', 'chqDate', 'paymentDocNo', 'accountNo']);

/**
 * The Accounts sheet on GRN view: a row per GRN, with the cheque's number,
 * date and payment document, as the table shows them on Accounts and on its
 * Cheque Prepared section -- a Stale or Uncleared sheet is read by them. Not
 * Account No, which the table keeps for Cheque view (MATCHED_COLUMNS has none).
 */
const ACCOUNTS_GRN_COLUMNS = MATCHED_COLUMNS.filter((c) => c.key !== 'accountNo');

/**
 * The same, for the bills with no cheque drawn up -- the Cheque Not Prepared
 * section, its Supply Type cards and the Accounts row's card that opens it:
 * without the three cheque columns, which that table leaves out as blank on
 * every one of its rows (chequeColumns in ResultsTable). See exportSection.
 */
const ACCOUNTS_NO_CHEQUE_COLUMNS = MATCHED_COLUMNS.filter((c) => !CHEQUE_DETAIL_KEYS.has(c.key));

/**
 * The Accounts sheet on Cheque view: a row per cheque, the per-GRN columns
 * gone and the cheque's own in their place -- Cheque Amount being every
 * PayableAmount the cheque pays, summed on the server (see chequeRows in
 * routes/results.js).
 */
const ACCOUNTS_CHEQUE_COLUMNS = [
  { key: 'status', label: 'Status' },
  // Every warehouse the cheque's bills came from (chequeRows on the server).
  { key: 'warehouse', label: 'Warehouse' },
  { key: 'divisionCode', label: 'Division' },
  { key: 'chequeNo', label: 'Cheque No' },
  { key: 'chequeGrnCount', label: 'GRNs', integer: true },
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorName', label: 'Vendor Name' },
  ...VENDOR_COLUMNS(),
  { key: 'chqDate', label: 'Cheque Date', date: true },
  { key: 'chequeAmount', label: 'Cheque Amount', numeric: true },
  { key: 'paymentDocNo', label: 'PaymentDocNo' },
  { key: 'accountNo', label: 'Account No' },
  // The representative bill's, as the table's Ageing column on Cheque view.
  ...AGEING_COLUMNS,
  { key: 'chequeStatus', label: 'Cheque Status' },
  { key: 'csdStage', label: 'CSD Status' },
];

/**
 * The GRN report's own columns, in its own order, spelled exactly as the source
 * file spells them -- "Bill  No" really does carry two spaces and " Total
 * Amount" a leading one.
 *
 * Differences from the source, all deliberate: DPR.Date / Bill.Date and
 * Location are dropped -- the batch is one month's GRNs and neither is what
 * anyone chasing a pending GRN reads. The reconciliation layout above keeps
 * its dates, since a row there is being compared against an ageing entry.
 * Division is appended right after Warehouse -- a pending row has no ageing
 * entry to read a DivisionCode off, so it falls back to the configuration
 * screen's resolved branch code (see the `divisionCode` case in toCell).
 *
 * Sl.No goes too. It is the source workbook's row number, and nothing the
 * reader is looking at is that workbook any more: a sheet here is the pending
 * half of every upload combined, or one desk's share of it, so the numbers
 * arrive starting wherever the first row happened to fall and full of gaps
 * where the rows between went to another sheet. That reads as rows missing
 * rather than as the source's numbering, and it is not on screen either -- the
 * reconciliation table has never carried it. Anyone wanting to count the rows
 * has Excel's own numbers down the side. The BPAD layout below drops its own
 * Sl.No. for the same reason.
 */
const GRN_COLUMNS = [
  { key: 'warehouse', label: 'Warehouse' },
  { key: 'divisionCode', label: 'Division' },
  { key: 'dprNo', label: 'DPR.No' },
  { key: 'poNo', label: 'PO.No' },
  { key: 'billNo', label: 'Bill  No' },
  { key: 'dcNo', label: 'DC No' },
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorName', label: 'Vendor Name' },
  // Not the GRN report's own -- an annotation beside its vendor, as on the tab.
  ...VENDOR_COLUMNS(),
  { key: 'billAmount', label: 'Bill.Amount', numeric: true },
  { key: 'transportAmount', label: 'Transport Amount', numeric: true },
  { key: 'totalAmount', label: ' Total Amount', numeric: true },
  { key: 'addAmount', label: 'Add.Amount', numeric: true },
  { key: 'dedAmount', label: 'Ded.Amount', numeric: true },
];

/**
 * The Pending GRNs at BPAD sheets: the GRN report's columns above, then where
 * the BPAD register says each bill is -- the same four columns the table adds
 * on that view (see showBpad in ResultsTable.jsx), after the amounts as there.
 *
 * GRN Date comes back for these sheets, being what the Age is counted from:
 * the GRN report's own, as on the table's row (see asBpadAgeRow). The Age is
 * worked out in sheetRows by the table's own rule (bpadAgeDays in
 * services/ageing.js): Accounts Received Date at Accounts, the "Age as of"
 * date picked on screen at Stores, BPAD Received Date at any other desk.
 */
const PENDING_BPAD_COLUMNS = [
  ...GRN_COLUMNS,
  { key: 'pendingWithDept', label: 'Department' },
  { key: 'bpadReceivedDate', label: 'BPAD Received Date', date: true },
  { key: 'accountsReceivedDate', label: 'Accounts Received Date', date: true },
  { key: 'dprDate', label: 'GRN Date', date: true },
  { key: 'ageing', label: 'Age from GRN Date', integer: true },
  // Not Integrated on the Accounts bills the Vendor Ageing report has no GRN
  // for, as the table's Remarks -- see toCell.
  { key: 'bpadRemarks', label: 'Remarks' },
];

/**
 * The Pending GRNs at GRN Store sheet: the Total GRNS layout its card narrows
 * (COLUMNS, GRN Date among them), then Age from GRN Date as the table adds it
 * on that view -- to the "Age as of" date picked on screen for every row, the
 * register having no entry for any of them (grnStoreAgeDays in
 * services/ageing.js). Straight after Ded.Amount, where the table puts it.
 */
const GRN_STORE_COLUMNS = COLUMNS.flatMap((c) =>
  c.key === 'dedAmount' ? [c, { key: 'ageing', label: 'Age from GRN Date', integer: true }] : [c],
);

/**
 * The Pending breakdown's bucket for the GRNs the register cannot place -- the
 * GRN Store card's filter value. Spelled here rather than imported from
 * resultsViews.js (NOT_IN_BPAD there), which imports this file.
 */
const NOT_IN_BPAD = '__not_in_bpad__';

/**
 * Whether a sheet is the Pending GRNs at GRN Store card's: Total GRNS rows
 * narrowed by NOT_IN_BPAD -- see cardSheet's 'missing' case in
 * resultsViews.js. Exported, with the next, for Pharmacy Results' export,
 * whose sheets come out of the same sectionSheets.
 */
export function isGrnStoreSheet(spec) {
  return spec.status === 'ALL' && spec.dept === NOT_IN_BPAD;
}

/**
 * Whether a sheet is Pending GRNs at BPAD rows: Pending, narrowed by the
 * register's `dept` -- every desk it places (IN_BPAD) or one desk's card.
 * Those are asked for with the register joined, so their rows carry its desk
 * and dates (see rowSelect on the server). sectionSheets only puts a `dept` on
 * a Pending sheet with a register on file.
 */
export function isPendingBpadSheet(spec) {
  return spec.status === 'PENDING' && Boolean(spec.dept) && spec.dept !== NOT_IN_BPAD;
}

/**
 * The BPAD register's own columns, in the register's own order and spelled the
 * way it spells them -- the same reasoning as GRN_COLUMNS above: the sheet is
 * meant to be checkable against the file it was extracted from, and reordering
 * or renaming its columns would make that harder rather than easier.
 *
 * Division leads, as it does on the tab and on every other sheet: it is the
 * branch resolved through the GRN row each record matched, since the
 * register's own Location beside it is a short site code rather than a branch.
 *
 * The register's own Sl.No. is dropped, as the GRN report's is above and for
 * the same reason: a sheet here is every upload's records together, or one
 * desk's share of them, so the register's numbering arrives starting wherever
 * the first row fell and full of gaps where the rows between went elsewhere.
 * It is off the tab too. The rows still come back in that order -- see
 * bpadRows on the server -- so the sheet is still checkable against the file
 * it was extracted from, by the register's own columns rather than by a serial
 * that no longer runs 1, 2, 3.
 *
 * The register's own QueryAgeing, Ageing and GRN Age used to close the sheet.
 * They are gone from the whole feature -- the register recomputes them from
 * dates it also carries, so an exported copy was only true on the day the file
 * was uploaded.
 */
const BPAD_COLUMNS = [
  { key: 'branchDivisionCode', label: 'Division' },
  { key: 'location', label: 'Location' },
  { key: 'warehouse', label: 'WareHouse' },
  { key: 'vendorCode', label: 'Vendor Code' },
  { key: 'vendorName', label: 'Vendor Name' },
  // Not the register's own -- an annotation beside its vendor, as on the tab.
  ...VENDOR_COLUMNS(),
  { key: 'invNo', label: 'Inv.No.' },
  { key: 'invDate', label: 'Inv Date', date: true },
  { key: 'grnNo', label: 'GRN No' },
  { key: 'grnDate', label: 'GRN Date', date: true },
  { key: 'grnAmount', label: 'GRN Amount', numeric: true },
  { key: 'poNumber', label: 'PO Number' },
  { key: 'poDate', label: 'PO Date', date: true },
  { key: 'pendingWithDept', label: 'Pending With Dept.' },
  { key: 'bpadReceivedDate', label: 'BPAD Received Date', date: true },
  { key: 'accountsReceivedDate', label: 'Accounts Received Date', date: true },
  { key: 'pendingWithUser', label: 'Pending With User/Status' },
  { key: 'pendReason', label: 'Pend.Reason/Pend Dept' },
  // Days from GRN Date, per desk, with Stores counting to the "as of" date
  // picked on screen -- see bpadAgeDays in services/ageing.js and sheetRows.
  // Named as the tab heads it, and as the Pending GRNs at BPAD sheet does, so
  // one workbook carrying both calls the one figure one thing.
  { key: 'ageing', label: 'Age from GRN Date', integer: true },
];

/**
 * The Not Integrated in Accounts card's sheet: the register's columns above,
 * with the last one the tab shows while that card is pressed -- Ageing, from
 * the Accounts Received Date to the "as of" date picked on screen
 * (notIntegratedAgeDays in services/ageing.js, worked out in sheetRows), which
 * the sheet's title names (sectionSheets in resultsViews.js).
 */
const NOT_INTEGRATED_COLUMNS = BPAD_COLUMNS.map((c) =>
  c.key === 'ageing' ? { ...c, label: 'Ageing' } : c,
);

/**
 * What every Turnaround file carries, whatever it is measuring: the fifteen
 * identifying columns, in the order the screen shows them.
 *
 * `group` is what puts a column under "Particulars", "Days taken" or "Reached"
 * in the merged row above the headers, exactly as the table's own group row
 * does. A column with no group sits under a blank stretch of band.
 */
const TURNAROUND_PARTICULARS = [
  { key: 'divisionCode', label: 'Division', group: 'Particulars' },
  { key: 'dprNo', label: 'GRN No', group: 'Particulars' },
  { key: 'billNo', label: 'Bill No', group: 'Particulars' },
  { key: 'billDate', label: 'Bill Date', date: true, group: 'Particulars' },
  { key: 'vendorName', label: 'Vendor', group: 'Particulars' },
  { key: 'vendorCode', label: 'Vendor Code', group: 'Particulars' },
  ...VENDOR_COLUMNS('Particulars'),
  // The ageing report's own amount breakdown, ahead of PayableAmount -- the
  // same order as NetAmt through PayableAmount on the CSD and Valid GRNs tabs.
  { key: 'netAmt', label: 'NetAmt', numeric: true, group: 'Particulars' },
  { key: 'adjPurReturn', label: 'AdjPurReturn', numeric: true, group: 'Particulars' },
  { key: 'adjustedJv', label: 'AdjustedJV', numeric: true, group: 'Particulars' },
  { key: 'tdsJv', label: 'TDSJV', numeric: true, group: 'Particulars' },
  { key: 'payableAmount', label: 'PayableAmount', numeric: true, group: 'Particulars' },
  { key: 'chequeNo', label: 'Cheque No', group: 'Particulars' },
  // The ageing report's payment document number, right after the cheque it
  // belongs to.
  { key: 'paymentDocNo', label: 'PaymentDocNo', group: 'Particulars' },
];

/**
 * The Turnaround layout for the spans the screen is showing -- column for
 * column with the table, same set, same order, same two-row header.
 *
 * With none picked it is the whole report: a column per stage, the total, and
 * every checkpoint -- which is what this was before the picker existed.
 *
 * With spans picked it narrows exactly as the table does, and for the same
 * reason: the file is meant to be the screen, saved. The day columns become the
 * spans, the Reached band keeps only the dates they are measured between, and
 * the Total leaves with the checkpoints that would have explained it.
 *
 * The day counts arrive nested under `gaps` on each row and the span counts are
 * worked out row by row, so turnaroundSheetRows flattens both up a level
 * before building -- toCell only reads top-level keys.
 *
 * `chain` is the run the report covers -- the hospitals' unless said, the
 * pharmacies' (PHARMACY_CHAIN, from the GRN onward) for Pharmacy Results'
 * export, which is why this is exported.
 */
export function turnaroundColumns(spans = [], chain = HOSPITAL_CHAIN) {
  const custom = spans.length > 0;

  // The day counts, named from the same helpers the table's header reads.
  const days = custom
    ? spans.map((span) => ({
        key: spanId(span),
        label: `${spanLabel(span)} (days)`,
        integer: true,
        group: 'Days taken',
      }))
    : [
        ...chain.stageKeys.map((key) => ({
          key,
          label: `${stageLabel(key)} (days)`,
          integer: true,
          group: 'Days taken',
        })),
        { key: 'totalDays', label: 'Total (Days)', integer: true, group: 'Days taken' },
      ];

  const reached = custom
    ? chain.checkpoints.filter((c) => spans.some((s) => s.from === c.key || s.to === c.key))
    : chain.checkpoints;

  return [
    ...TURNAROUND_PARTICULARS,
    ...days,
    ...reached.map((c) => ({ key: c.key, label: c.label, date: true, group: 'Reached' })),
  ];
}

/**
 * Turnaround rows as a sheet reads them: the day counts lifted out of `gaps`,
 * and the Total and the span counts worked out here, from the same helpers the
 * table uses, so the file and the screen cannot disagree about them. All of it
 * goes in whether or not the layout has a column for it; the columns decide
 * what is written.
 */
export function turnaroundSheetRows(rows, spans = [], chain = HOSPITAL_CHAIN) {
  return rows.map((r) => ({
    ...r,
    ...r.gaps,
    totalDays: totalDays(r, chain.start, chain.end),
    ...Object.fromEntries(spans.map((span) => [spanId(span), spanDays(r, span)])),
  }));
}

/**
 * The GRN age rows a day-range tab's sheet holds (`bucket`, an AGE_BUCKETS
 * key; see ageBucketSheets in services/resultsViews.js): the ones whose day
 * count for the one span measured falls in that range, by the bounds the
 * server counts the tab by. Every row without a range. None where a range is
 * asked for without exactly one span to measure it by -- such a sheet is never
 * offered, and a sheet named for a range must not hold rows outside it.
 *
 * Exported for Pharmacy Results' export, whose loader narrows its rows the
 * same way.
 */
export function inAgeRange(rows, spans = [], bucket = '') {
  if (!bucket) return rows;
  if (spans.length !== 1) return [];
  return rows.filter((r) => ageBucketOf(spanDays(r, spans[0])) === bucket);
}

/**
 * The CSD queue, column for column with the screen.
 *
 * Deliberately the same set the table shows and nothing more: an export that
 * carries columns the screen does not is a second, differently-shaped report
 * that nobody asked for, and it makes checking the file against the page a
 * matter of guessing which extra column is which.
 *
 * The Action column has no counterpart -- it holds the stage dropdown and the
 * take-back button, and a control does not export.
 *
 * The dispatch still records who sent it, who moved it, and which upload it was
 * read from. Those stay on the API row for anything that wants them; they are
 * not in the file because they are not on the screen.
 */
const CSD_COLUMNS = [
  { key: 'dprNo', label: 'GRN No' },
  { key: 'divisionCode', label: 'Division' },
  { key: 'dprDate', label: 'GRN Date', date: true },
  { key: 'billNo', label: 'Bill No' },
  { key: 'billDate', label: 'Bill Date', date: true },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'vendorCode', label: 'Vendor Code' },
  ...VENDOR_COLUMNS(),
  { key: 'ageingGrnNo', label: 'Focus doc_no' },
  { key: 'netAmt', label: 'NetAmt', numeric: true },
  { key: 'adjPurReturn', label: 'AdjPurReturn', numeric: true },
  { key: 'adjustedJv', label: 'AdjustedJV', numeric: true },
  { key: 'tdsJv', label: 'TDSJV', numeric: true },
  { key: 'payableAmount', label: 'PayableAmount', numeric: true },
  { key: 'paymentDocNo', label: 'PaymentDocNo' },
  { key: 'chequeNo', label: 'Cheque No' },
  { key: 'chqDate', label: 'Cheque Date', date: true },
  { key: 'accountNo', label: 'Account No' },
  { key: 'stage', label: 'Status' },
  { key: 'queueDate', label: 'Queue Date' },
  { key: 'receivedDate', label: 'Received Date' },
  { key: 'approvedDate', label: 'Approved Date' },
  { key: 'rejectedDate', label: 'Rejected Date' },
  { key: 'movedToAccountsDate', label: 'Moved To Accounts Date' },
];

/** The CSD file on GRN view: without the cheque's columns, as the table. */
const CSD_GRN_COLUMNS = CSD_COLUMNS.filter((c) => !CHEQUE_DETAIL_KEYS.has(c.key));

/** The CSD file on Cheque view: a row per cheque, as the table. */
const CSD_CHEQUE_COLUMNS = [
  { key: 'divisionCode', label: 'Division' },
  { key: 'chequeNo', label: 'Cheque No' },
  { key: 'chequeGrnCount', label: 'GRNs', integer: true },
  { key: 'vendorName', label: 'Vendor' },
  { key: 'vendorCode', label: 'Vendor Code' },
  ...VENDOR_COLUMNS(),
  { key: 'chqDate', label: 'Cheque Date', date: true },
  { key: 'chequeAmount', label: 'Cheque Amount', numeric: true },
  { key: 'paymentDocNo', label: 'PaymentDocNo' },
  { key: 'accountNo', label: 'Account No' },
  { key: 'stage', label: 'Status' },
  { key: 'queueDate', label: 'Queue Date' },
  { key: 'receivedDate', label: 'Received Date' },
  { key: 'approvedDate', label: 'Approved Date' },
  { key: 'rejectedDate', label: 'Rejected Date' },
  { key: 'movedToAccountsDate', label: 'Moved To Accounts Date' },
];

/**
 * Per-row, from the stored status. Valid GRNs holds both matched statuses, but
 * both read the same here -- a GRN found in the ageing report has moved to
 * accounts regardless of whether its bill number agrees.
 */
const STATUS_LABELS = {
  MATCHED: 'Moved to accounts',
  MATCHED_WITH_DIFF: 'Moved to accounts',
  PENDING: 'Not received by Accounts',
};

/**
 * How far a handover has got at CSD, spelled the way both screens spell it.
 *
 * Read by two columns: `csdStage` on the Valid GRNs layout, where a blank means
 * the GRN was never sent, and `stage` on the CSD layout, where every row has one
 * by definition.
 */
/**
 * The bank statement's verdict on a cheque, spelled for a reader -- the Cheque
 * Status column's (Bank on the pharmacy sheets), beside its own Stale and
 * Uncleared; see toCell.
 */
const CHEQUE_STATUS_LABELS = {
  CLEARED: 'Cleared',
  RETURNED: 'Returned',
};

/**
 * The stage as the CSD screen writes it. Its own map, because the Valid GRNs
 * layout spells the same stages from the other side of the handover -- "Sent to
 * CSD" there, "Queued" here -- and each file should read like the page it came
 * from.
 */
const CSD_QUEUE_LABELS = {
  QUEUED: 'Queued',
  RECEIVED: 'Received',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  MOVED_TO_ACCOUNTS: 'Moved to accounts',
};

const CSD_STAGE_LABELS = {
  QUEUED: 'Sent to CSD',
  RECEIVED: 'CSD received',
  APPROVED: 'CSD approved',
  REJECTED: 'CSD rejected',
  // Not "Moved to accounts": on this export that phrase already names a
  // different fact (see STATUS_LABELS above), so this names who sent it back
  // instead. Overridden below once Accounts has acknowledged the hand-back.
  MOVED_TO_ACCOUNTS: 'Handover by CSD',
};

/**
 * Where Accounts sent a forwarded GRN on to -- see the matching helper in
 * ResultsTable.jsx. Not "Moved to accounts" or "Accounts received": both
 * exports still spell this per their own two labels above, so the shared
 * fact under all three names is that a Vendor hand-off further splits by
 * `forwardedRoute`, which BANK and OTHERS have no equivalent of.
 */
const FORWARD_LABELS = { BANK: 'Sent to Bank', OTHERS: 'Sent to Others', COURIER: 'Sent to Courier' };

function forwardedLabel(forwardedTo, forwardedRoute) {
  if (forwardedTo === 'VENDOR') {
    return forwardedRoute === 'PURCHASE_DEPT' ? 'Sent to Purchase Dept' : 'Sent to Vendor';
  }
  return FORWARD_LABELS[forwardedTo] || null;
}

/**
 * The title written above the column headers, the way the source reports carry
 * a title block above theirs.
 */
const TITLES = {
  ALL: 'Total GRNS Report',
  VALID: 'Accounts Report',
  PENDING: 'GRN Pendings Report',
  TURNAROUND: 'GRN Age From GRN to Accounts Report',
  BPAD: 'BPAD Register Report',
  CSD: 'CSD GRN Report',
  // The two sections inside Accounts (CHEQUE_PREPARED_VIEW and
  // CHEQUE_NOT_PREPARED_VIEW in resultsViews.js, which cannot be imported
  // here: it imports this file). Their sheets ask for Accounts rows, so these
  // name the reports only.
  CHEQUE_PREPARED_VIEW: 'Cheque Prepared Report',
  CHEQUE_NOT_PREPARED_VIEW: 'Cheque Not Prepared Report',
};

/**
 * The report's name as a filename fragment: "GRN SPAN Report" -> "GRN_SPAN_Report".
 *
 * Derived from the title rather than kept beside it, so the file that lands in
 * Downloads is called the same thing as the sheet inside it and the two cannot
 * be renamed apart.
 */
function slug(text) {
  return String(text).trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/**
 * Which column set a given export uses. Pending gets the GRN report's own --
 * and a Pending GRNs at BPAD sheet (`pendingBpad`, see isPendingBpadSheet)
 * those plus the register's desk, received dates and Age from GRN Date.
 *
 * Total GRNs falls through to COLUMNS, which is the layout built for exactly
 * that: both sides of the match on one row, with Status saying which bucket
 * each is in -- the sheet the screen's Match column exists for. The GRN Store
 * card's sheet (`grnStore`, see isGrnStoreSheet) gets GRN_STORE_COLUMNS
 * instead: those plus Age from GRN Date. And the BPAD sheet of the Not
 * Integrated in Accounts card (`notIntegrated`) heads its last column Ageing,
 * as the tab does with that card pressed.
 */
export function columnsForStatus(
  status,
  spans = [],
  view,
  { pendingBpad = false, grnStore = false, notIntegrated = false, chain = HOSPITAL_CHAIN, noCheque = false } = {},
) {
  // With the register's columns where the sheet is Pending GRNs at BPAD rows
  // -- see isPendingBpadSheet.
  if (status === 'PENDING') return pendingBpad ? PENDING_BPAD_COLUMNS : GRN_COLUMNS;
  // With Age from GRN Date where it is the GRN Store card's -- see
  // isGrnStoreSheet.
  if (status === 'ALL' && grnStore) return GRN_STORE_COLUMNS;
  // Over the run the rows were measured on (`chain`), with the spans it can
  // still measure -- the same two things the table itself goes by.
  if (status === 'TURNAROUND') return turnaroundColumns(spansIn(chain, spans), chain);
  // `view` is the GRNs / Cheques switch, where the screen has one; without it
  // a sheet carries every column, as before. `noCheque` is a sheet of bills
  // with no cheque drawn up, laid out as the Cheque Not Prepared table is.
  if (status === 'VALID') {
    if (view === ACCOUNTS_CHEQUE_VIEW) return ACCOUNTS_CHEQUE_COLUMNS;
    // With the switch or without it -- Total GRNS narrowed to its moved half
    // has none, and still carries the Cheque Not Prepared card's sheet.
    if (noCheque) return ACCOUNTS_NO_CHEQUE_COLUMNS;
    if (view === ACCOUNTS_GRN_VIEW) return ACCOUNTS_GRN_COLUMNS;
    return MATCHED_COLUMNS;
  }
  if (status === 'BPAD') return notIntegrated ? NOT_INTEGRATED_COLUMNS : BPAD_COLUMNS;
  if (status === 'CSD') {
    if (view === ACCOUNTS_CHEQUE_VIEW) return CSD_CHEQUE_COLUMNS;
    if (view === ACCOUNTS_GRN_VIEW) return CSD_GRN_COLUMNS;
    return CSD_COLUMNS;
  }
  return COLUMNS;
}

export function titleForStatus(status) {
  return TITLES[status] || 'GRN Reconciliation';
}

/** Dates are stored as yyyy-MM-dd but shown as dd-MM-yyyy, matching the source reports. */
function toDisplayDate(value) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  return iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : value;
}

function toCell(row, column) {

  // The ageing report's own DivisionCode where the row has one, and the
  // configuration screen's resolved branch code where it does not -- see
  // branchDivisionCode on the server. One column rather than two, because a
  // reader wants to know the branch, not which report happened to carry it.
  if (column.key === 'divisionCode') return row.divisionCode ?? row.branchDivisionCode ?? null;
  if (column.key === 'status') return STATUS_LABELS[row.status] || row.status;
  // The CSD layout carries the same verdict under its own name, to leave
  // `status` free for CSD's progress -- which is stored ready to read.
  if (column.key === 'matchStatus') return STATUS_LABELS[row.matchStatus] || row.matchStatus;
  // 'Not sent', not blank: a reader filtering this column wants the GRNs that
  // never went as much as the ones that did, and an empty cell reads as missing
  // data rather than as an answer.
  if (column.key === 'csdStage') {
    // Accounts' own acknowledgement and forwarding, once CSD is done -- see
    // csdAccountsStage/csdForwardedTo handling in ResultsTable.jsx. "Not sent"
    // is the one label not stored in CSD_STAGE_LABELS, for a row with no
    // dispatch at all.
    if (row.csdStage === 'MOVED_TO_ACCOUNTS' && row.csdForwardedTo) {
      return forwardedLabel(row.csdForwardedTo, row.csdForwardedRoute);
    }
    if (row.csdStage === 'MOVED_TO_ACCOUNTS' && row.csdAccountsStage === 'RECEIVED') {
      return 'Accounts received';
    }
    // With the CSD steps switched off (the row says so -- see sheetRows) a GRN
    // awaiting Accounts' Received reads "Sent to CSD" wherever CSD had got to
    // with it, as its Status pill does on screen.
    if (row.csdStepsOff && awaitsAccounts(row, false)) return CSD_STAGE_LABELS.QUEUED;
    return CSD_STAGE_LABELS[row.csdStage] || 'Not sent';
  }
  // The cheque's standing with the bank, as the Status pill says it on screen
  // (rowChequeClearance in services/cheque.js): Cleared, Stale -- more than 90
  // days past its Cheque Date as of the "Ageing as of" date picked on screen
  // (today on the pharmacy sheets) -- or Uncleared, sent on and not cleared.
  // The bank's Returned rides along where it applies, since a sheet has no
  // tooltip to say it in; otherwise the statement's own word, or blank.
  if (column.key === 'chequeStatus') {
    const clearance = rowChequeClearance(row, row.ageingAsOf || todayIso());
    const returned = row.chequeStatus === 'RETURNED' ? ' (returned)' : '';
    if (clearance === 'CLEARED') return CHEQUE_STATUS_LABELS.CLEARED;
    if (clearance === 'STALE') return `Stale${returned}`;
    if (clearance === 'UNCLEARED') return `Uncleared${returned}`;
    return CHEQUE_STATUS_LABELS[row.chequeStatus] ?? null;
  }
  // What Ageing (days) counts to: the cheque date, or the "as of" date picked
  // on screen while there is none -- the table's "till" line, in words a sheet
  // can filter by. See sheetRows and services/ageing.js.
  if (column.key === 'ageingTo') {
    if (row.ageingDays === null || row.ageingDays === undefined) return null;
    if (!row.chqDate) return `As of ${toDisplayDate(row.ageingAsOf)}`;
    // Negative: the cheque was cut before the bill reached Accounts -- an advance.
    return row.ageingDays < 0 ? 'Cheque date (before handover)' : 'Cheque date';
  }
  // The Pending GRNs at BPAD sheets' Remarks: the words the table's pill
  // carries (NOT_INTEGRATED_REMARK in ResultsTable.jsx), on the rows the
  // server flags -- at Accounts in the register, with no GRN in the Vendor
  // Ageing report. Empty on every other row.
  if (column.key === 'bpadRemarks') return row.bpadNotIntegrated ? 'Not Integrated in Accounts' : null;
  // Words rather than Yes/No: this is read by people, and Excel's filter
  // dropdown should offer the answer rather than make one up from the
  // heading. Null where the question does not apply
  // -- see chequePrepared, which is also what gates the Send picker's CSD
  // option.
  if (column.key === 'chequePrepared') {
    const prepared = chequePrepared(row);
    if (prepared === null) return null;
    if (prepared) return 'Prepared';
    // The same four answers as the cards, so a sheet taken off Cheque Not
    // Required or Payment Not Required does not read "Not prepared" all the
    // way down.
    if (chequeNotRequired(row)) return 'Cheque not required';
    return paymentNotRequired(row) ? 'Payment not required' : 'Not prepared';
  }
  if (column.key === 'stage') {
    // The CSD queue's own row shape names these fields `accountsStage` and
    // `forwardedTo` (see mapDispatch in routes/csd.js), not the `csd`-prefixed
    // names above -- those only exist on the results row, which carries a
    // GRN's own fields alongside its CSD dispatch's.
    if (row.stage === 'MOVED_TO_ACCOUNTS' && row.forwardedTo) {
      return forwardedLabel(row.forwardedTo, row.forwardedRoute);
    }
    if (row.stage === 'MOVED_TO_ACCOUNTS' && row.accountsStage === 'RECEIVED') {
      return 'Accounts received';
    }
    return CSD_QUEUE_LABELS[row.stage] || row.stage;
  }
  const value = row[column.key];
  // null, not '': an empty cell should stay empty rather than become a cell
  // holding an empty string, which ExcelJS would write as a styled blank.
  if (value === null || value === undefined) return null;
  if (column.date) return toDisplayDate(value);
  return value;
}

function buildAoa(rows, columns) {
  return [columns.map((c) => c.label), ...rows.map((row) => columns.map((c) => toCell(row, c)))];
}

/* -------------------------------------------------------------------------
   The look of the sheet.

   Sampled from the app's own palette (client/src/styles.css) so a printed
   export and the screen it came from are recognisably the same report. The
   light-theme rungs are the ones used here: this lands on white paper, not on
   the dark drape.

   Dark text on the orange header rather than white -- white on #F58633 is
   about 2.4:1, which is unreadable on a photocopy.
   ------------------------------------------------------------------------- */
const INK = '2D5080'; // --umber-900, warm near-black
const BRAND = '2D5080'; // --brand
const BAND = 'FFFFFFFF'; // --brand-50, the alternating row wash
const RULE = 'FFFBEEDA'; // warm grey for the gridlines
const PAPER = 'FFFFFFFF';

const FONT = 'Calibri';
const THIN = { style: 'thin', color: { argb: RULE } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };

const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/**
 * ExcelJS, not SheetJS, and only for writing.
 *
 * SheetJS's community build silently discards every cell style: set a fill or a
 * bold font and it round-trips back as {"patternType":"none"} with no styles
 * part in the file at all. Styling is a SheetJS Pro feature. ExcelJS is MIT,
 * runs in the browser, and writes fills, fonts, borders and frozen panes.
 *
 * The server still reads uploads with SheetJS -- the GRN report is a legacy
 * BIFF8 .xls, which ExcelJS cannot open. Read there, write here.
 *
 * It is a dynamic import so Vite gives it its own chunk, fetched only when
 * someone presses Export rather than before the login screen can paint. Still
 * bundled, never fetched from a CDN: this has to work with no outbound internet.
 */
async function loadExcelJS() {
  const mod = await import('exceljs');
  return mod.default ?? mod;
}

/**
 * One worksheet, added to an already-open workbook.
 *
 * Split out of buildXlsx so a multi-tab export (see buildWorkbook below) can
 * add several sheets -- one per UI tab -- to a single file rather than
 * opening a workbook per sheet and writing several files.
 *
 * `plain` drops every colour -- no fills, no coloured type, no tinted
 * gridlines -- and keeps the structure: the title, the group band and the
 * header in bold, frozen above the data. The HIS vs FOCUS workbook is written
 * this way. A column may also carry `width` (characters) to override the
 * width worked out from its header, and `wrap` to wrap its text.
 */
function addSheet(book, rows, { sheetName = 'Reconciliation', columns = COLUMNS, title, plain = false } = {}) {
  // Excel caps sheet names at 31 characters.
  // The merged band above the headers, when the layout groups its columns --
  // the same "Days taken" / "Reached" split the table carries. Derived from the
  // columns rather than passed in, so the two can never drift apart.
  const groups = [];
  for (const column of columns) {
    const label = column.group ?? '';
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.span += 1;
    else groups.push({ label, span: 1 });
  }
  const hasGroups = groups.some((g) => g.label);

  const headerRows = (title ? 1 : 0) + (hasGroups ? 1 : 0) + 1;

  const sheet = book.addWorksheet(sheetName.trim().slice(0, 31), {
    views: [{ state: 'frozen', ySplit: headerRows }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0, // as many pages tall as it takes; never squeezed vertically
      margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
  });

  const lastCol = columns.length;

  // --- Row 1: the title band ----------------------------------------------
  // Filled cell by cell rather than merged, so the row stays a normal row of
  // cells -- selectable and filterable one column at a time -- with the ink
  // fill carried across all of them for the same banner look a merge gave.
  if (title) {
    const row = sheet.getRow(1);
    if (!plain) {
      for (let col = 1; col <= lastCol; col += 1) {
        row.getCell(col).fill = solid(INK);
      }
    }
    const cell = row.getCell(1);
    cell.value = title;
    cell.font = plain
      ? { name: FONT, size: 14, bold: true }
      : { name: FONT, size: 14, bold: true, color: { argb: PAPER } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: plain ? 0 : 1 };
    row.height = 26;
  }

  // --- The group band ------------------------------------------------------
  if (hasGroups) {
    const row = sheet.addRow([]);
    row.height = 26;
    let col = 1;
    for (const group of groups) {
      if (group.span > 1) sheet.mergeCells(row.number, col, row.number, col + group.span - 1);
      const cell = sheet.getCell(row.number, col);
      cell.value = group.label || null;
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      if (plain) {
        cell.font = { name: FONT, size: 10.5, bold: true };
      } else {
        cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: PAPER } };
        // The ungrouped stretch on the left takes the ink rather than the brand,
        // so the two named bands read as the bands and it reads as the gap.
        cell.fill = solid(group.label ? BRAND : INK);
        cell.border = BORDER;
      }
      col += group.span;
    }
  }

  // --- The header row ------------------------------------------------------
  const header = sheet.addRow(columns.map((c) => c.label));
  header.height = 24;
  header.eachCell((cell) => {
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    if (plain) {
      cell.font = { name: FONT, size: 10.5, bold: true };
      return;
    }
    cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: PAPER } };
    cell.fill = solid(BRAND);
    cell.border = BORDER;
  });

  // --- The data ------------------------------------------------------------
  rows.forEach((row, i) => {
    const line = sheet.addRow(columns.map((c) => toCell(row, c)));
    const banded = !plain && i % 2 === 1;

    line.eachCell({ includeEmpty: true }, (cell, col) => {
      const column = columns[col - 1];
      if (plain) {
        cell.font = { name: FONT, size: 10 };
      } else {
        cell.font = { name: FONT, size: 10, color:"#0b1017" };
        cell.border = BORDER;
      }
      if (banded) cell.fill = solid(BAND);

      if (column?.integer) {
        cell.numFmt = '0';
        cell.alignment = { horizontal: 'center' };
      } else if (column?.numeric) {
        cell.numFmt = '#,##0.00';
        cell.alignment = { horizontal: 'right' };
      } else {
        cell.alignment = { horizontal: 'left' };
      }
      if (column?.wrap) cell.alignment = { ...cell.alignment, wrapText: true, vertical: 'top' };
    });
  });

  // --- Column widths -------------------------------------------------------
  // Sized off each column's own header, unless the column names its own.
  columns.forEach((c, i) => {
    sheet.getColumn(i + 1).width = c.width ?? Math.max(12, Math.min(34, c.label.length + 8));
  });

  // Repeat the header on every printed page of a 1,200-row handout -- the group
  // band with it, or the second page's columns would have no band over them.
  if (title) sheet.pageSetup.printTitlesRow = `2:${headerRows}`;

  // No autofilter: the dropdown arrows sit on top of the header text, and a
  // filter left applied is a good way to hand someone a sheet that silently
  // hides rows. Excel's Data > Filter turns it on when it is actually wanted.

  return sheet;
}

/** One tab's worth of rows, in a workbook of its own. */
export async function buildXlsx(rows, opts = {}) {
  const ExcelJS = await loadExcelJS();
  const book = new ExcelJS.Workbook();
  book.creator = 'YH GRN Reconciliation';
  addSheet(book, rows, opts);
  return new Blob([await book.xlsx.writeBuffer()], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * Every tab in one workbook, each on its own sheet named the way the results
 * page's tab strip names it -- so the file reads the same way the screen does,
 * and a reader on one sheet can flip to the next tab's numbers rather than
 * hunting through a folder of separate downloads for it.
 *
 * `sheets` is `[{ sheetName, rows, columns, title }]`, in the order the sheets
 * should appear.
 */
export async function buildWorkbook(sheets) {
  const ExcelJS = await loadExcelJS();
  const book = new ExcelJS.Workbook();
  book.creator = 'YH GRN Reconciliation';
  const taken = new Set();
  for (const s of sheets) addSheet(book, s.rows, { ...s, sheetName: uniqueSheetName(s.sheetName, taken) });
  return new Blob([await book.xlsx.writeBuffer()], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** The characters Excel will not have in a sheet name. */
const SHEET_NAME_ILLEGAL = /[\\/?*:[\]]/g;

/** The one sheet name Excel keeps for itself, whatever its case. */
const SHEET_NAME_RESERVED = 'history';

/**
 * A card's label, as a sheet name Excel will accept.
 *
 * Sheet names come from whatever the cards are called, and some of those are
 * outside this file's control: the BPAD desks are the register's own wording
 * ("PURCHASE DEPARTMENT", and whatever the next upload spells), and the Vendor
 * Master's cards are whatever STATUS values the HIS file uses. A name Excel
 * refuses would have the workbook rejected outright rather than renamed. So
 * the illegal characters go, the 31-character cap is applied, an apostrophe
 * at either end goes (Excel refuses one there), and "History" or a collision
 * takes a number -- because Excel will not have two sheets of one name either,
 * and two desks whose names agree for 31 characters is a thing a register can
 * do.
 */
function uniqueSheetName(label, taken) {
  const base =
    String(label ?? '')
      .replace(SHEET_NAME_ILLEGAL, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31)
      // After the cap, so the cut cannot leave one at the end.
      .replace(/^['\s]+|['\s]+$/g, '') || 'Sheet';

  // Excel compares sheet names case-insensitively, so the register's ACCOUNTS
  // and a tab's Accounts are the same name to it.
  const key = (name) => name.toLowerCase();
  if (key(base) !== SHEET_NAME_RESERVED && !taken.has(key(base))) {
    taken.add(key(base));
    return base;
  }
  for (let n = 2; ; n += 1) {
    const suffix = ` (${n})`;
    const name = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    if (!taken.has(key(name))) {
      taken.add(key(name));
      return name;
    }
  }
}

/** Hand a finished blob to the browser as a download. */
function save(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * One sheet's rows, ready for it.
 *
 * A sheet is described by which view's rows it holds (`status`) and which of
 * that view's cards narrowed them -- `progress` for a CSD stage or the cheque
 * pair, `dept` for a BPAD desk or a Pending one, `notIntegrated` (with its
 * `accountsFrom`) for the BPAD bills at Accounts the ageing report does not
 * have, `section` for the GRNs the GRN age view measures. Nothing narrowing is
 * the view's own sheet. See sectionSheets in services/resultsViews.js, which
 * turns the cards into these.
 *
 * Turnaround rows carry their day counts under `gaps`; lifted to the top
 * level here so the column keys resolve like every other column's, the same
 * way the table itself reads them.
 *
 * `stepsOn` comes back with them: whether the answer was worked out with the
 * CSD steps on (see services/csdSteps.js). Off, the ageing sheet is laid out
 * over the shorter run its rows were measured on, and every other row is told
 * so (`csdStepsOff`) for its CSD Status to read as the screen's does.
 */
async function sheetRows(batchId, spec, { q, location, msme, spans, view, ageingAsOf }) {
  const answer = await api.exportRows(batchId, spec.status, {
    q,
    location,
    msme,
    progress: spec.progress,
    // A Cheque Prepared card's sheet -- Cheque Cleared, Uncleared, Stale --
    // with the date its Stale and Uncleared count to: the one its Cheque
    // Status column is worked out to below, so the rows and the column agree.
    clearance: spec.clearance,
    asOf: spec.clearance ? ageingAsOf : undefined,
    dept: spec.dept,
    supplyType: spec.supplyType,
    notIntegrated: spec.notIntegrated,
    accountsFrom: spec.accountsFrom,
    // The GRN age sheet's GRNs: the card pressed over that view (see
    // ageSectionSheet in services/resultsViews.js), with `dept` above.
    section: spec.section,
    view,
  });
  const { name } = answer;
  const stepsOn = stepsOnIn(answer);
  const raw = stepsOn ? answer.rows : answer.rows.map((r) => ({ ...r, csdStepsOff: true }));
  const chain = chainFor(HOSPITAL_CHAIN, stepsOn);
  const rows =
    spec.status === 'TURNAROUND'
      ? // A day-range tab's sheet holds that range's rows alone -- see
        // inAgeRange.
        turnaroundSheetRows(inAgeRange(raw, spansIn(chain, spans), spec.ageBucket), spansIn(chain, spans), chain)
      : spec.status === 'BPAD'
        ? // Age from GRN Date, as the tab shows it: a bill still at Stores
          // counts to the "as of" date picked on screen -- see
          // services/ageing.js. Over the server's own figure, which is as of
          // today. On the Not Integrated card's sheet, that card's Ageing
          // instead: from the Accounts Received Date to the same date.
          raw.map((r) => ({
            ...r,
            ageing: spec.notIntegrated ? notIntegratedAgeDays(r, ageingAsOf) : bpadAgeDays(r, ageingAsOf),
          }))
        : isPendingBpadSheet(spec)
          ? // The same Age for the Pending GRNs at BPAD rows, counted from
            // the GRN Date on the row, as the table counts it.
            raw.map((r) => ({ ...r, ageing: bpadAgeDays(asBpadAgeRow(r), ageingAsOf) }))
          : isGrnStoreSheet(spec)
            ? // The GRN Store's Age from GRN Date: every row to the date
              // picked on screen, as the table counts it.
              raw.map((r) => ({ ...r, ageing: grnStoreAgeDays(r, ageingAsOf) }))
            : // The Ageing, as the table shows it: to the cheque date, or to
              // the "as of" date picked on screen -- see services/ageing.js.
              raw.map((r) => ({ ...r, ageingDays: ageingDays(r, ageingAsOf), ageingAsOf }));
  return { name, rows, stepsOn };
}

/** The MSME dropdown's choices (components/MsmeFilter.jsx) as file-name fragments. */
const MSME_SLUGS = { ELIGIBLE: 'MSME_Eligible', NOT_ELIGIBLE: 'MSME_Not_Eligible', NON_MSME: 'Non_MSME' };

/**
 * The MSME dropdown's choice as a file-name fragment -- "MSME_Eligible",
 * "Non_MSME" -- or null for every vendor, which adds nothing.
 */
function msmeSlug(msme) {
  return MSME_SLUGS[msme] ?? null;
}

/**
 * How many sheets are fetched at once.
 *
 * Every sheet is an unpaginated query over the whole scope, and a section can
 * carry a dozen cards -- the Pending view has one per desk the register names.
 * All of them at once is a dozen full table scans landing together, which is
 * how one person pressing Export makes the page slow for everybody else. Four
 * keeps the file quick to build without doing that.
 */
const SHEET_FETCH_LIMIT = 4;

/** `work` over every item, at most SHEET_FETCH_LIMIT at a time, in order. */
async function inBatches(items, work) {
  const out = [];
  for (let i = 0; i < items.length; i += SHEET_FETCH_LIMIT) {
    out.push(...(await Promise.all(items.slice(i, i + SHEET_FETCH_LIMIT).map(work))));
  }
  return out;
}

/**
 * The section on screen as one workbook: its own sheet first, then a sheet
 * per card standing over it, in the order the row shows them.
 *
 * A section's cards are how that section divides up -- Total GRNS into the
 * registers each GRN has reached, Accounts into how far through the handover
 * each row has got, Pending into the desk each bill is sitting at -- and the
 * file is that reading of it. So Export Excel hands back the view somebody is
 * actually looking at, card by card, rather than one fixed workbook of every
 * view regardless of where they were when they pressed it. Which is also why
 * it is per section: a reader on Total GRNS was not asking about CSD stages,
 * and eleven sheets to find the four they wanted is a worse answer than four.
 *
 * `sheets` is `[{ sheetName, status, progress, clearance, dept, title }]` --
 * built by sectionSheets in services/resultsViews.js out of the same card
 * declarations the row on screen is rendered from, so a card renamed or
 * reordered there moves its sheet with it and nothing here has to be edited.
 * The first entry is the section itself, and it names the file.
 *
 * Only `q`, `location` and `msme` travel across every sheet: they are the
 * page's scope. The dropdown filters are left out, the same as before -- each
 * sheet carries its own card's narrowing and nothing else, so a section's
 * sheets always divide that section whole rather than whatever was left after a
 * dropdown had already cut it down.
 *
 * `msme` is the MSME dropdown's value ('ELIGIBLE', 'NOT_ELIGIBLE' or
 * 'NON_MSME', '' for every vendor). It narrows every sheet, as it narrows every
 * card on screen, and it joins the file name, so a workbook of one MSME Status
 * is not mistaken for the whole.
 *
 * `sheets` is the ones ticked in Export Excel's list (components/ExportMenu.jsx)
 * -- any of the section's, not necessarily its own first. `fileTitle` is what
 * names the file: the section's title for a workbook of several, the one
 * sheet's own for a workbook of one, so a single card's sheet arrives under
 * that card's name. The first sheet's title when not said.
 */
export async function exportSection(
  batchId,
  sheets,
  { q, location, msme, spans = [], accountsView, ageingAsOf = todayIso(), fileTitle } = {},
) {
  // The GRNs / Cheques switch reaches the Accounts sheets only: those are the
  // rows it changes on screen. And of those, not the bills with no cheque
  // (sheetByCheque), which a row per cheque would write empty -- they are by
  // GRN, laid out as the GRN view is.
  const viewFor = (s) => {
    if (s.status !== 'VALID') return undefined;
    if (accountsView === ACCOUNTS_CHEQUE_VIEW && !sheetByCheque(s, accountsView)) return ACCOUNTS_GRN_VIEW;
    return accountsView;
  };
  const fetched = await inBatches(sheets, (s) =>
    sheetRows(batchId, s, {
      q,
      location,
      msme,
      spans,
      view: viewFor(s) === ACCOUNTS_CHEQUE_VIEW ? ACCOUNTS_CHEQUE_VIEW : undefined,
      ageingAsOf,
    }),
  );
  const name = fetched.find((f) => f.name)?.name ?? '';

  const built = sheets.map((s, i) => ({
    sheetName: s.sheetName,
    rows: fetched[i].rows,
    columns: columnsForStatus(s.status, spans, viewFor(s), {
      pendingBpad: isPendingBpadSheet(s),
      grnStore: isGrnStoreSheet(s),
      notIntegrated: Boolean(s.notIntegrated),
      // The Cheque Not Prepared rows, wherever their sheet comes from: laid
      // out as that section's table, without the three cheque columns.
      noCheque: s.progress === 'CHEQUE_NOT_PREPARED' || Boolean(s.supplyType),
      // The run this sheet's rows were measured over -- see sheetRows.
      chain: chainFor(HOSPITAL_CHAIN, fetched[i].stepsOn),
    }),
    // A card's sheet says which card it is above its headers; a section's own
    // sheet is just the report.
    title: s.title ?? titleForStatus(s.status),
  }));

  // Named after the section it was taken off -- or the one sheet, where only
  // one was ticked -- so two files do not land in Downloads under one name.
  const report = slug(fileTitle ?? sheets[0]?.title ?? titleForStatus(sheets[0]?.status)) || 'GRN_Report';

  // Strip characters Windows rejects in a filename.
  const safeName = String(name).replace(/[^A-Za-z0-9._-]+/g, '_');
  // The spans the ageing sheet actually measures: the ones its own run still
  // has (see spansIn). A span picked before the CSD steps were switched off, to
  // a checkpoint that run no longer draws, heads no column in the sheet -- and
  // so must not name the file either.
  const ageingSheet = sheets.findIndex((s) => s.status === 'TURNAROUND');
  const measured =
    ageingSheet >= 0 ? spansIn(chainFor(HOSPITAL_CHAIN, fetched[ageingSheet].stepsOn), spans) : [];
  const fileName = `${[
    report,
    // An ageing sheet narrowed to PR-to-PO is not the same report as the full
    // one, so it must not arrive under the same name. Only where the workbook
    // actually carries that sheet: the span picker belongs to that one view,
    // and a Total GRNS file is not about PR-to-PO whatever the picker was left
    // set to.
    measured.length > 0 && slug(measured.map(spanLabel).join(' ')),
    // A cheque-per-row file is a different report from a GRN-per-row one --
    // where a sheet ticked actually is a row per cheque.
    sheets.some((s) => viewFor(s) === ACCOUNTS_CHEQUE_VIEW) && 'Cheque_View',
    msmeSlug(msme),
    safeName,
  ]
    .filter(Boolean)
    .join('_')}.xlsx`;

  const blob = await buildWorkbook(built);
  save(blob, fileName);
}

/** The activity log's sheet, column for column with its screen. */
const LOG_COLUMNS = [
  { key: 'time', label: 'Time' },
  { key: 'userName', label: 'User' },
  { key: 'username', label: 'Username' },
  { key: 'categoryLabel', label: 'Category' },
  { key: 'actionLabel', label: 'Action' },
  { key: 'target', label: 'Target' },
  { key: 'summary', label: 'Summary' },
  { key: 'detailText', label: 'Details' },
];

/**
 * The activity log as a workbook: a sheet for each of the log's cards ticked
 * in Export Excel's list -- every entry, the deletions, a category -- each with
 * the screen's other filters applied.
 *
 * `filters` is the screen's scope: the log (`source`), the search, the person
 * and the dates, which carry into every sheet. `sheets` is
 * `[{ label, category, deleted }]`: what each sheet narrows to on top of that,
 * in place of the category and Deleted cards' own filters -- a sheet is that
 * card's entries, as the hospital sheets are their cards' rows.
 *
 * `describe` turns one entry's details into readable text -- passed in by the
 * screen so the file and the page word them identically.
 *
 * `pharmacy` is the screen's other view, OP Pharmacy's log. Which entries the
 * file holds is the filters' to say (`source`); this only names it for what
 * it is, as the two CSD queues' files are, so the two logs cannot be mistaken
 * for one another in a Downloads folder.
 *
 * Answers each sheet's count, and whether the server stopped short of every
 * matching entry (`truncated`, out of `total`), so the screen can say which.
 */
export async function exportLogs(filters, describe, { pharmacy = false, sheets = [{ label: '' }] } = {}) {
  const stamp = (value) => {
    const at = new Date(value);
    if (!Number.isFinite(at.getTime())) return null;
    return `${at.toLocaleDateString('en-GB')} ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  };

  const fetched = await inBatches(sheets, async (sheet) => {
    const data = await api.listLogs({
      ...filters,
      category: sheet.category || '',
      deleted: Boolean(sheet.deleted),
      all: true,
    });
    const categoryLabels = Object.fromEntries((data.categories ?? []).map((c) => [c.key, c.label]));
    const rows = data.rows.map((r) => ({
      ...r,
      time: stamp(r.createdAt),
      userName: r.userName || r.username,
      categoryLabel: categoryLabels[r.category] || r.category,
      detailText: describe(r.details).join('\n') || null,
    }));
    return { rows, truncated: Boolean(data.truncated), total: data.total };
  });

  const report = pharmacy ? 'OP Pharmacy Activity Logs' : 'Activity Logs';
  const blob = await buildWorkbook(
    sheets.map((sheet, i) => ({
      sheetName: sheet.label || report,
      columns: LOG_COLUMNS,
      title: sheet.label ? `${report} - ${sheet.label}` : report,
      rows: fetched[i].rows,
    })),
  );
  // One card's sheet arrives under that card's name; the whole log, or several
  // cards, under the log's.
  const only = sheets.length === 1 && (sheets[0].category || sheets[0].deleted) ? sheets[0].label : '';
  save(blob, `${[slug(report), only && slug(only), new Date().toISOString().slice(0, 10)].filter(Boolean).join('_')}.xlsx`);
  return {
    sheets: sheets.map((sheet, i) => ({
      label: sheet.label || report,
      count: fetched[i].rows.length,
      truncated: fetched[i].truncated,
      total: fetched[i].total,
    })),
  };
}

/**
 * The CSD queue as a workbook: a sheet for each entry ticked in Export Excel's
 * list -- the whole queue, and any of the stages -- matching what is on screen.
 *
 * `sheets` is `[{ label, stage }]`, `stage` '' for the whole queue. The
 * search, the branch, MSME and the GRNs / Cheques switch are the screen's
 * scope and carry into every sheet; each sheet's own stage stands in for the
 * stage filter's, as a card's sheet does on the results screen.
 *
 * `all: true` because the queue is a handover list -- someone is working from
 * the whole of it, not from page three of it.
 *
 * sentAt is a timestamp rather than one of the ISO dates toCell knows how to
 * turn round, so it is flattened to a display string here; the same goes for
 * the status label, which the queue stores raw.
 */
export async function exportCsd({
  q,
  location,
  view,
  msme,
  sheets = [{ label: '', stage: '' }],
  list = api.listCsd,
  pharmacy = false,
} = {}) {
  // The four stamps are timestamps; the screen shows the day, so the file does
  // too. Flattened here because toCell only reads top-level keys, and `date:
  // true` is for the yyyy-MM-dd columns rather than for a timestamp.
  const day = (value) => {
    if (!value) return null;
    const at = new Date(value);
    return Number.isFinite(at.getTime()) ? at.toLocaleDateString('en-GB') : null;
  };

  const fetched = await inBatches(sheets, async (sheet) => {
    const { rows: raw } = await list({
      all: true,
      q,
      stage: sheet.stage || undefined,
      location,
      msme,
      view: view === ACCOUNTS_CHEQUE_VIEW ? ACCOUNTS_CHEQUE_VIEW : undefined,
    });
    return raw.map((r) => ({
      ...r,
      queueDate: day(r.sentAt),
      receivedDate: day(r.receivedAt),
      approvedDate: day(r.approvedAt),
      rejectedDate: day(r.rejectedAt),
      movedToAccountsDate: day(r.movedToAccountsAt),
    }));
  });

  // The CS Department screen's other view, the pharmacies' queue (`pharmacy`):
  // named for what it is, so the two queues' files cannot be mistaken for one
  // another in a Downloads folder.
  const report = pharmacy ? 'OP Pharmacy CSD GRN Report' : titleForStatus('CSD');
  const columns = pharmacy ? pharmacyCsdColumns(view) : columnsForStatus('CSD', [], view);

  // One stage's sheet alone puts the stage in the name, as the stage filter
  // used to, so two exports taken minutes apart are not the same file with
  // different contents.
  const onlyStage = sheets.length === 1 ? sheets[0].stage : '';
  const fileName = `${[
    slug(report),
    onlyStage && slug(onlyStage),
    view === ACCOUNTS_CHEQUE_VIEW && 'Cheque_View',
    msmeSlug(msme),
  ]
    .filter(Boolean)
    .join('_')}.xlsx`;

  const blob = await buildWorkbook(
    sheets.map((sheet, i) => ({
      sheetName: sheet.label || report,
      columns,
      title: sheet.stage ? `${report} - ${sheet.label}` : report,
      rows: fetched[i],
    })),
  );
  save(blob, fileName);
}

/**
 * One Pharmacy Results view as a file: the rows `load` answers with, laid out
 * in `columns` under `title`.
 *
 * One sheet, and it is the view as it stands on screen -- the cards and
 * dropdowns narrowing it included -- where the hospital export hands back a
 * sheet per card (exportSection). The page says which rows and which columns,
 * since both are its table's own; this only writes them, through the same
 * toCell every other sheet goes through, so a status, a division or a CSD
 * stage is spelled here as it is in those.
 */
export async function exportPharmacyResults({ title, columns, load }) {
  const { rows } = await load();
  const blob = await buildXlsx(rows, { sheetName: title, columns, title });
  save(blob, `${slug(title)}.xlsx`);
}

/**
 * The pharmacy queue's sheet, column for column with its table: the hospital
 * queue's own columns, with the Unit a pharmacy GRN is known by after the
 * Division.
 */
function pharmacyCsdColumns(view) {
  return columnsForStatus('CSD', [], view).flatMap((c) =>
    c.key === 'divisionCode' ? [c, { key: 'location', label: 'Unit' }] : [c],
  );
}

/**
 * A Pharmacy Results section as one workbook: a sheet per card, as the
 * hospital export hands back (exportSection) -- `sheets` being the list
 * sectionSheets builds off the cards on screen.
 *
 * The page says how each sheet's rows are fetched and which columns it has,
 * since both are its tables' own; this fetches them together, writes the
 * workbook and names the file after the section. Every sheet goes through the
 * same toCell as every other export, so a status or a CSD stage is spelled
 * here as it is in those.
 *
 * The rows first and the columns after them: the GRN age sheet's columns
 * depend on the run its rows came back measured over, which the page only
 * learns from the answer (see chainFor in services/stages.js). The file's
 * name can wait on the same thing: `fileName` is the name, or a function
 * answering with it once every sheet's rows are in.
 */
export async function exportPharmacySection(sheets, { fileName, loadSheet, columnsFor }) {
  const built = await Promise.all(
    sheets.map(async (sheet) => {
      const rows = await loadSheet(sheet);
      return { sheetName: sheet.sheetName, title: sheet.title, columns: columnsFor(sheet), rows };
    }),
  );
  const blob = await buildWorkbook(built);
  save(blob, `${slug(typeof fileName === 'function' ? fileName() : fileName)}.xlsx`);
}

/* -------------------------------------------------------------------------
   HIS vs FOCUS Reco (the MSME reco, in code).
   ------------------------------------------------------------------------- */

/** A stored row's verdict, spelled as the screen spells it. */
export const MSME_STATUS_LABELS = {
  MATCHED: 'Matched',
  MISMATCH: 'Mismatch',
  NOT_IN_ACCOUNTS: 'Not in FOCUS',
};

/**
 * The reco's sheet: who the vendor is, then each compared field as a pair --
 * the vendor master's value and the FOCUS (Accounts) one, under a band naming
 * the field -- and the Remarks last, which is the column the sheet is for.
 *
 * Each pair's headers are the source files' own column names, so a reader can
 * go straight from a remark to the column to correct in either file.
 */
function msmeColumns(fields) {
  return [
    { key: 'vendorCode', label: 'Vendor Code' },
    { key: 'warehouse', label: 'Warehouse' },
    { key: 'msmeStatus', label: 'Status' },
    ...fields.flatMap((f) => [
      { key: `his.${f.key}`, label: `${f.his} (HIS)`, group: f.label },
      { key: `acc.${f.key}`, label: `${f.acc} (FOCUS)`, group: f.label },
    ]),
    { key: 'remarks', label: 'Remarks', width: 60, wrap: true },
    // Every vendor is shown once, from the latest reco that had it, so the
    // rows need not all come from the same one.
    { key: 'recoDate', label: 'Reco date' },
  ];
}

/**
 * The reco as one workbook -- every vendor once, as the screen shows it: a
 * sheet per card ticked in Export Excel's list, in the cards' order and under
 * their names -- the whole vendor master first, then each verdict on its own.
 * Plain, with no colour anywhere: the Remarks column already says what differs.
 *
 * `cards` is the ticked ones of the page's own card list, `[{ label, status }]`
 * with `status` null for the card that holds every row -- so a card renamed or
 * added there moves its sheet with it, and nothing here has to be edited.
 *
 * Every row is fetched once and divided here, rather than a request per card.
 * Only the search narrows the sheets: the field chip is a way of looking at
 * one card, and applied to the whole workbook it would leave Matched empty.
 */
export async function exportMsmeReco({ q, cards = [] } = {}) {
  const data = await api.msmeRows({ q, all: true });
  const fields = data.fields ?? [];

  // Flattened, because toCell reads top-level keys only.
  const rows = data.rows.map((r) => ({
    ...r,
    msmeStatus: MSME_STATUS_LABELS[r.status] ?? r.status,
    recoDate: dayOf(r.recoAt),
    ...Object.fromEntries(
      fields.flatMap((f) => [
        [`his.${f.key}`, r.his?.[f.key] ?? null],
        [`acc.${f.key}`, r.acc?.[f.key] ?? null],
      ]),
    ),
  }));

  const columns = msmeColumns(fields);
  const blob = await buildWorkbook(
    cards.map((card) => ({
      sheetName: card.label,
      title: `HIS vs FOCUS Reco - ${card.label}`,
      columns,
      plain: true,
      rows: card.status ? rows.filter((r) => r.status === card.status) : rows,
    })),
  );

  // A searched file is a different file from the whole reco, so it says so --
  // and one verdict's sheet alone (Export Excel's list) is named for it.
  const onlyCard = cards.length === 1 && cards[0].status ? cards[0].label : '';
  const fileName = `${['HIS_vs_FOCUS_Reco', onlyCard && slug(onlyCard), q && slug(q), new Date().toISOString().slice(0, 10)]
    .filter(Boolean)
    .join('_')}.xlsx`;
  save(blob, fileName);
  return { count: rows.length };
}

/* -------------------------------------------------------------------------
   Vendor Master: every HIS vendor, with its latest details.
   ------------------------------------------------------------------------- */

/** dd/MM/yyyy from a timestamp, in the browser's own zone -- the reco's Reco date. */
function dayOf(value) {
  if (!value) return null;
  const at = new Date(value);
  return Number.isFinite(at.getTime()) ? at.toLocaleDateString('en-GB') : null;
}

/**
 * The two details picked by hand on the Vendor Master screen, each from a
 * dropdown, by the name the API gives them -- with the values each can take,
 * as stored, and how each reads. No HIS file carries them.
 *
 * Neither has a blank choice: every vendor has one of the values, starting at
 * `fallback` (No, Regular) until somebody picks the other -- which is what the
 * database gives a vendor it has nothing picked for. A row that somehow comes
 * without a value reads as the fallback too, rather than as whichever option a
 * browser would show first.
 */
export const VENDOR_PICKED = {
  inter: { label: 'Inter', options: { NO: 'No', YES: 'Yes' }, fallback: 'NO' },
  supplyType: { label: 'Supply Type', options: { REGULAR: 'Regular', STENTS: 'Stents' }, fallback: 'REGULAR' },
};

/** A vendor's value for one picked detail, the fallback standing in for none. */
export function pickedValue(row, field) {
  const spec = VENDOR_PICKED[field];
  const value = row?.[field];
  return value && value in spec.options ? value : spec.fallback;
}

/**
 * The address a vendor's letters go to: the one saved on the Vendor Master
 * screen, or -- until somebody saves one -- the HIS file's own ADDRESS, which
 * the server sends as `hisAddress` (it is not a column of its own on screen).
 */
export function vendorAddress(row) {
  return row?.address || row?.hisAddress || '';
}

/**
 * The master's columns in the order the screen and the export both show them:
 * VENDOR_CODE and VENDOR_NAME first -- the two every row is read by, which the
 * screen holds at the left edge -- then the vendor's MSME Status, the two
 * picked ones (VENDOR_PICKED) and the Address typed for printing, then every
 * other column in the stored order (the latest file's own). MSME Status, Inter
 * and Supply Type stand in the order the GRN tables carry them.
 *
 * Each is `{ key, label, index }`, `index` pointing into `headers`; a picked
 * one has index -1 and names its field as `picked`, the Address has index -1
 * and `address: true`, and the MSME Status -- worked out by the server from
 * ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY, never typed -- has index -1,
 * `msmeStatus: true` and a `hint` for its header. Keys are by position (`c3`),
 * not by header: the headers are the files' to choose, and one spelled like a
 * key toCell treats specially ("status") must still come out as written.
 */
export function vendorMasterLayout({ headers = [], codeIndex = -1, nameIndex = -1 } = {}) {
  const lead = [codeIndex, nameIndex].filter((i) => i >= 0);
  return [
    ...lead.map((index) => ({ key: `c${index}`, label: headers[index], index })),
    {
      key: 'vm_msmeStatus',
      label: 'MSME Status',
      index: -1,
      msmeStatus: true,
      hint: 'Worked out from ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY; blank in either is Non-MSME',
    },
    ...Object.entries(VENDOR_PICKED).map(([field, spec]) => ({ key: `vm_${field}`, label: spec.label, index: -1, picked: field })),
    { key: 'vm_address', label: 'Address', index: -1, address: true },
    ...headers.map((label, index) => ({ key: `c${index}`, label, index })).filter((c) => !lead.includes(c.index)),
  ];
}

/**
 * The master as a workbook, laid out as the screen is (vendorMasterLayout): a
 * sheet for each card ticked in Export Excel's list -- the whole master, and
 * any STATUS card -- with the search and the MSME dropdown on screen (`q`,
 * `msme`) applied to each. Plain, as the HIS vs FOCUS workbook is.
 *
 * `sheets` is `[{ view, label }]`: the card's key, and its name, which titles
 * its sheet -- '' for the whole master's, which is just "Vendor Master". The
 * columns are the same on every sheet, so they are read off the first answer.
 * Through buildWorkbook, which cleans the sheet names: a card is named after a
 * STATUS value the file chose, and Excel refuses some characters in one.
 */
export async function exportVendorMaster({ q, msme, sheets = [{ view: undefined, label: '' }] } = {}) {
  const answers = await inBatches(sheets, (sheet) => api.vendorMasterRows({ view: sheet.view, q, msme, all: true }));
  const layout = vendorMasterLayout(answers[0] ?? {});
  const columns = layout.map(({ key, label: heading }) => ({ key, label: heading }));
  const rowsOf = (data) =>
    (data.rows ?? []).map((r) =>
      Object.fromEntries(
        layout.map((c) => [
          c.key,
          c.picked
            ? VENDOR_PICKED[c.picked].options[pickedValue(r, c.picked)]
            : c.address
              ? vendorAddress(r) || null
              : c.msmeStatus
                ? r.msmeStatus ?? null
                : r.cells[c.index] ?? null,
        ]),
      ),
    );

  const built = sheets.map((sheet, i) => ({
    sheetName: sheet.label || 'Vendor Master',
    rows: rowsOf(answers[i]),
    columns,
    title: sheet.label ? `Vendor Master - ${sheet.label}` : 'Vendor Master',
    plain: true,
  }));
  const blob = await buildWorkbook(built);

  // One card's sheet alone is named for the card; several, for the master.
  const only = sheets.length === 1 ? sheets[0].label : '';
  const fileName = `${[
    'Vendor_Master',
    only && slug(only),
    msmeSlug(msme),
    q && slug(q),
    new Date().toISOString().slice(0, 10),
  ]
    .filter(Boolean)
    .join('_')}.xlsx`;
  save(blob, fileName);
  return { count: built.reduce((n, sheet) => n + sheet.rows.length, 0) };
}
