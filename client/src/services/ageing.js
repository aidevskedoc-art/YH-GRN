/**
 * The day counts that run to a date the reader picks -- the "as of" date in the
 * results toolbar, today until it is changed -- so a figure can be read as of
 * any day, a month end say, rather than only as of the moment the page loaded:
 *
 *  - ageingDays: the Accounts table's Ageing, from the bill being handed to
 *    Accounts (BillHandOverToAcc) to the cheque being cut (ChqDate), or to the
 *    "as of" date while there is no cheque.
 *  - bpadAgeDays: the Age from GRN Date on the BPAD tab and the Pending GRNs
 *    at BPAD view, from the GRN date to the date the bill reached the desk it
 *    is pending with -- or, at Stores, where it has reached no desk, to the
 *    "as of" date.
 *  - grnStoreAgeDays: the Pending GRNs at GRN Store view's Age from GRN Date,
 *    from the GRN date to the "as of" date -- those GRNs have reached no desk
 *    at all.
 *  - notIntegratedAgeDays: the Ageing of the Not Integrated in Accounts
 *    card's bills, on the BPAD view, from the date Accounts received the bill
 *    to the "as of" date -- the Vendor Ageing report has not picked them up,
 *    so they are still waiting.
 *
 * Worked out here, in the browser, rather than on the server, because that date
 * is the reader's: changing it redraws the column at once, and the table and
 * the Excel export read the same rule from the one place (exporter.js).
 *
 * Every figure shown comes from here. But when a column's header is pressed to
 * sort by it, the server repeats its rule in SQL, to the same date, so the
 * order covers every page rather than the one on screen (RESULT_AGE_SQL,
 * BPAD_AGE_SQL, accountsAgeingSql and bpadAgeingSql in
 * server/src/routes/results.js). A change to a rule below has to be made there
 * too, or the sorted column runs out of order with nothing failing.
 */

/** Today as the yyyy-MM-dd a date input holds -- the browser's own day. */
export function todayIso() {
  return new Date().toLocaleDateString('en-CA');
}

/** A yyyy-MM-dd date as a whole day count, for subtracting one from another. */
const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

/** Whole days from one yyyy-MM-dd date to another, or null when either is missing. */
function daysBetween(from, to) {
  if (!from || !to) return null;
  const days = Math.round(dayNumber(to) - dayNumber(from));
  return Number.isFinite(days) ? days : null;
}

/**
 * The row's Ageing in days, or null with no BillHandOverToAcc to count from.
 *
 * Negative where the date counted to is before the handover: a cheque cut
 * before the bill reached Accounts -- an advance, which is what 40 of the 42
 * such bills in September are (PaymentDocNo ADVP:...) -- or an "as of" date
 * before the handover. Shown as it is; the table says which underneath.
 *
 * `asOf` is the date a bill with no ChqDate counts to.
 *
 * Repeated in SQL for the Ageing sort as accountsAgeingSql in
 * routes/results.js; keep the two in step.
 */
export function ageingDays(row, asOf) {
  return daysBetween(row?.billHandoverToAcc, row?.chqDate || asOf);
}

/**
 * A cheque's age in days: from its Cheque Date (ChqDate) to `asOf`, the
 * "Ageing as of" date -- what the Status column's Stale reads (chequeClearance
 * in services/cheque.js). Null with no cheque date to count from. Negative
 * where the "as of" date is before the cheque. Display only: nothing sorts by
 * it, so it has no SQL twin.
 */
export function chequeAgeDays(chqDate, asOf) {
  return daysBetween(chqDate, asOf);
}

/** The BPAD register's desk a row is pending with, as the rule below matches it. */
export function bpadDesk(row) {
  return String(row?.pendingWithDept ?? '').trim().toUpperCase();
}

/**
 * The BPAD row's Age from GRN Date in days, or null where a date on either end
 * is missing. Counted from GRN Date to:
 *
 *  - ACCOUNTS: Accounts Received Date
 *  - STORES:   `asOf` -- the bill has not left the stores, so it has no
 *              received date anywhere and is still ageing
 *  - any other desk (AUDIT, PURCHASE DEPARTMENT, ...): BPAD Received Date
 *
 * The same desks as bpadAgeingSql in routes/results.js -- which answers the
 * API's `ageing` as of today (BPAD_AGEING_SQL) and orders the BPAD tab and
 * Pending GRNs at BPAD when their Age column is sorted; keep the two in step.
 */
export function bpadAgeDays(row, asOf) {
  const desk = bpadDesk(row);
  const to =
    desk === 'ACCOUNTS' ? row?.accountsReceivedDate : desk === 'STORES' ? asOf : row?.bpadReceivedDate;
  return daysBetween(row?.grnDate, to);
}

/**
 * A Pending GRNs at BPAD row as bpadAgeDays reads it.
 *
 * The register's desk and its two received dates already ride on the row
 * under a BPAD row's own names (mapRow on the server). Its GRN Date is the GRN
 * report's -- the GRN Date column on that same row, so the Age can be checked
 * against it -- where a BPAD row's is the register's own. The two are the same
 * date for every such GRN on file; this counts from the one the row shows.
 */
export function asBpadAgeRow(row) {
  return { ...row, grnDate: row?.dprDate ?? null };
}

/**
 * A Pending GRNs at GRN Store row's Age from GRN Date in days: from its GRN
 * Date to `asOf`, the "Age as of" date -- or null with no GRN Date.
 *
 * The BPAD register has no entry for these GRNs, so they have reached no desk
 * and there is no received date to stop at: like a bill still at Stores on the
 * BPAD tab, they are still ageing, and count to the date picked. From the GRN
 * report's GRN Date -- the GRN Date column on the same row.
 *
 * Repeated in SQL for the sort as RESULT_AGE_SQL.storeAge in
 * routes/results.js; keep the two in step.
 */
export function grnStoreAgeDays(row, asOf) {
  return daysBetween(row?.dprDate, asOf);
}

/**
 * A Not Integrated in Accounts bill's Ageing in days: from its Accounts
 * Received Date to `asOf`, the "Age as of" date -- or null with no Accounts
 * Received Date to count from.
 *
 * The BPAD view's last column while that card is pressed, in place of Age from
 * GRN Date. Those bills are all at Accounts, where Age from GRN Date stops at
 * the day they arrived; what is read off them instead is how long they have
 * waited since, with the Vendor Ageing report still not listing them -- so,
 * like a bill still at Stores, they count to the date picked. Negative where
 * that date is before the day Accounts received the bill.
 *
 * Repeated in SQL for the sort as BPAD_AGE_SQL.notIntegratedAge in
 * routes/results.js and BPAD_ROW_AGE_SQL.notIntegratedAge in
 * routes/phResults.js; keep the three in step.
 */
export function notIntegratedAgeDays(row, asOf) {
  return daysBetween(row?.accountsReceivedDate, asOf);
}

/**
 * What pressing an ageing column's header does to the table's sort --
 * `{ key, dir }`, or null for the table's usual order. `key` names the column
 * the way the server takes it ('ageing', 'bpadAge', 'storeAge',
 * 'notIntegratedAge'; see ageSortParam in routes/results.js), so the server
 * orders every page by it, to the "as of" date the column counts to.
 *
 * Oldest first on the first press -- the bills that have waited longest are
 * what an ageing column is read for -- then newest first, then back to the
 * table's usual order. A press on another column starts that one afresh.
 */
export function nextAgeSort(current, key) {
  if (current?.key !== key) return { key, dir: 'desc' };
  return current.dir === 'desc' ? { key, dir: 'asc' } : null;
}
