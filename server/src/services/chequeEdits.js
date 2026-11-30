/**
 * Cheque details typed over by hand: Cheque No, ChqDate and PaymentDocNo on a
 * Vendor Ageing row, from the Accounts screens.
 *
 * The three are the report's own columns, and they are written as such -- into
 * vendor_ageing / ph_vendor_ageing -- so that every reader of them (the Cheque
 * Prepared cards, the Ageing column, the Cheque view's grouping, the bank
 * statement match, the GRN age report, the exports) follows without being
 * told. What they replaced goes to cheque_edits / ph_cheque_edits: a snapshot
 * of all three before and after each save, which the tables' "Was …" hint
 * reads and the next upload's carry-over (carryChequeEditsFor in
 * services/ingest.js and services/phIngest.js) reapplies.
 *
 * Shared by the hospital route (PATCH /api/ageing/:id/cheque in
 * routes/results.js) and the pharmacy one (routes/phAgeing.js), so the two
 * validate, store and answer alike.
 */

/**
 * The three fields: the name on the wire, the column behind it, its label as
 * the screens spell it (for the messages), and its rule. Text is capped well
 * above anything the report carries -- a cheque number is six to eight digits,
 * a PaymentDocNo "Pmt:SE1/26-27/RTG/929" -- so the cap only stops a paste gone
 * wrong, never a real value.
 */
export const CHEQUE_FIELDS = {
  chequeNo: { column: 'cheque_no', label: 'Cheque No', max: 50 },
  chqDate: { column: 'chq_date', label: 'Cheque Date', date: true },
  paymentDocNo: { column: 'payment_doc_no', label: 'PaymentDocNo', max: 120 },
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A real calendar date in yyyy-MM-dd -- isCalendarDate in routes/results.js
 * over again. The pattern alone would accept 2026-02-31, which Postgres then
 * rejects with an error the user cannot act on; and JavaScript has a year 0000
 * where Postgres has none, so that is refused here too rather than as a 500.
 */
function isCalendarDate(value) {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() >= 1 &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/**
 * The fields a request body gives, cleaned: only the ones present; '' and null
 * both mean blank, which is a legitimate answer for one field (a payment
 * reference keyed against the wrong cheque comes off that way -- not all three
 * at once, see isChequePrepared) and becomes null; text is trimmed and capped;
 * a date has to be a real day.
 *
 * Returns `{ given }` -- a partial snapshot, keyed as CHEQUE_FIELDS is -- or
 * `{ error }` with the sentence to answer 400 with.
 */
export function parseChequeDetails(body) {
  const given = {};
  for (const [field, rule] of Object.entries(CHEQUE_FIELDS)) {
    if (!body || typeof body !== 'object' || !(field in body)) continue;
    const raw = body[field];
    const text = raw === null || raw === undefined ? '' : String(raw).trim();
    if (text === '') {
      given[field] = null;
      continue;
    }
    if (rule.date) {
      if (!isCalendarDate(text)) {
        return { error: `"${rule.label}" must be a real date, or empty to clear it.` };
      }
    } else if (text.length > rule.max) {
      return { error: `"${rule.label}" must be ${rule.max} characters or fewer.` };
    }
    given[field] = text;
  }
  if (Object.keys(given).length === 0) return { error: 'No cheque detail was given to change.' };
  return { given };
}

/**
 * The three fields as an ageing row holds them, blanks as null. DATE columns
 * arrive as yyyy-MM-dd strings (the type parser in db/pool.js), so a date read
 * here compares with one given in a body as text with text.
 */
export function chequeSnapshot(row) {
  const snapshot = {};
  for (const [field, rule] of Object.entries(CHEQUE_FIELDS)) {
    const value = row[rule.column];
    snapshot[field] = value === null || value === undefined || value === '' ? null : String(value);
  }
  return snapshot;
}

/**
 * Whether a snapshot is a cheque prepared: any of the three filled -- word for
 * word CHEQUE_PREPARED in routes/results.js, and chequePrepared in the client's
 * services/cheque.js.
 *
 * The edits are for the Cheque Prepared GRNs alone. A cheque the report says
 * was drawn up can be put right here -- a mistyped number, a wrong date -- but
 * one it has not drawn up is not made here: the Cheque Not Prepared GRNs wait
 * for the report. So a row with none of the three is refused, and so is a save
 * that would leave a row with none, which would take it out of Cheque Prepared
 * by the back door. The pharmacies add one case to both (routes/phAgeing.js):
 * a cash purchase with no Cheque No is a Cash Payment, not Cheque Prepared.
 */
export function isChequePrepared(snapshot) {
  return Boolean(snapshot.chequeNo || snapshot.chqDate || snapshot.paymentDocNo);
}

/** The refusals of the rule above, worded for the dialog they are shown in. */
export const NOT_PREPARED = 'Only a GRN with its cheque prepared can have its cheque details edited.';
/** ...and for a row no GRN in Accounts is paired with: a stale page, or an id sent by hand. */
export const NOT_IN_ACCOUNTS = 'This is not a GRN in Accounts. Reload the page and edit the cheque from its row there.';
export const KEEP_ONE =
  'Leave at least one of Cheque No, Cheque Date and PaymentDocNo filled in: with all three blank the GRN is no longer Cheque Prepared.';

/**
 * `{ field: { from, to } }` for the fields that differ between two snapshots,
 * or null when none does -- the activity log's shape for "updated" entries
 * (changedFields in services/activityLog.js), which the Logs screen reads as
 * "Field: before → after".
 */
export function chequeChanges(before, after) {
  const changes = {};
  for (const field of Object.keys(CHEQUE_FIELDS)) {
    const from = before[field] ?? null;
    const to = after[field] ?? null;
    if (from !== to) changes[field] = { from, to };
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

/** The changed fields by their labels, for a log summary: "Cheque No, Cheque Date". */
export function describeChequeChanges(changes) {
  return Object.keys(changes)
    .map((field) => CHEQUE_FIELDS[field].label)
    .join(', ');
}

/**
 * One history row as the client reads it: the three values before the save,
 * the three after, who and when. The same shape chequeEditsJoin below builds
 * in SQL, so the row a PATCH answers with and the rows read with the page look
 * alike -- the table's "Was …" hint and the dialog's "Earlier values" read
 * either.
 */
export function mapChequeEdit(row) {
  return {
    chequeNo: row.cheque_no_from ?? null,
    chqDate: row.chq_date_from ?? null,
    paymentDocNo: row.payment_doc_no_from ?? null,
    toChequeNo: row.cheque_no_to ?? null,
    toChqDate: row.chq_date_to ?? null,
    toPaymentDocNo: row.payment_doc_no_to ?? null,
    editedBy: row.edited_by_name ?? null,
    editedAt: row.edited_at ?? null,
  };
}

/**
 * The LATERAL join that hangs a row's edit history off the ageing row `a`:
 * every edit of the GRN, newest first, as one JSON array in `ce.cheque_edits`
 * -- null where there is none, and where `a` itself is null (a Pending row).
 * An aggregate, so it never multiplies the rows it joins to. `match` is the
 * key, as SQL over `e` and `a`: for the hospitals and the pharmacies alike, the
 * GRN number and the division the row is filed under.
 */
export function chequeEditsJoin(table, match) {
  return `
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object(
             'chequeNo', e.cheque_no_from, 'chqDate', e.chq_date_from, 'paymentDocNo', e.payment_doc_no_from,
             'toChequeNo', e.cheque_no_to, 'toChqDate', e.chq_date_to, 'toPaymentDocNo', e.payment_doc_no_to,
             'editedBy', e.edited_by_name, 'editedAt', e.edited_at)
           ORDER BY e.edited_at DESC, e.id DESC) AS cheque_edits
      FROM ${table} e
     WHERE ${match}
  ) ce ON TRUE`;
}
