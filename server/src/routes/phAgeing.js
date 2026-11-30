/**
 * OP Pharmacy's cheque details typed over by hand: Cheque No, ChqDate and
 * PaymentDocNo on a ph_vendor_ageing row, from Ph-Accounts.
 *
 * PATCH /api/ageing/:id/cheque in routes/results.js for the pharmacies' own
 * table -- rule for rule; the note on that route says why the three are
 * written in place and what is kept. Its own file because routes/phResults.js
 * is read-only and says so; mounted at /api/op-pharmacy/ageing (index.js) as
 * the hospitals' is at /api/ageing.
 *
 * Gated on the two pharmacy screens that read these rows, and the write itself
 * on the Ph-Edit cheque details tick box (config/screens.js). No hospital
 * grant opens it, as none opens any /api/op-pharmacy route.
 */
import express from 'express';
import { withTransaction } from '../db/pool.js';
import { requireAuth, requireScreen } from '../middleware/auth.js';
import { asyncHandler, tablesNotMigrated } from '../middleware/error.js';
import { logActivity } from '../services/activityLog.js';
import {
  parseChequeDetails,
  chequeSnapshot,
  chequeChanges,
  describeChequeChanges,
  isChequePrepared,
  KEEP_ONE,
  mapChequeEdit,
  NOT_IN_ACCOUNTS,
  NOT_PREPARED,
} from '../services/chequeEdits.js';
import { phAgeingStanding } from './phResults.js';

/**
 * The refusal for the one case the pharmacies add to the rule: a cash purchase
 * keeps its Cheque No, since without one it is a cash bill -- a Cash Payment,
 * not Cheque Prepared (CASH_BILL in routes/phResults.js).
 */
const KEEP_CASH_CHEQUE =
  'Leave the Cheque No filled in: this is a cash purchase, and without a cheque number it is a Cash Payment, not Cheque Prepared.';

export const phAgeingRouter = express.Router();

phAgeingRouter.use(requireAuth, requireScreen('ph-results', 'ph-accounts-department'));

/**
 * PATCH /api/op-pharmacy/ageing/:id/cheque
 *
 * Body: any of chequeNo, chqDate (yyyy-MM-dd) and paymentDocNo; '' or null
 * blanks one; fields left out are not touched. One transaction, opened by
 * taking ph_vendor_ageing in ROW EXCLUSIVE mode so that it queues behind a
 * pharmacy upload (lockUploadTables in services/phIngest.js) instead of
 * deadlocking with its DELETE -- the hospital route's note says how: the row is
 * locked while the three are read and written, the history row keeps what
 * they replaced (ph_cheque_edits, keyed by GRN number and division as the row
 * is replaced by), and CSD's snapshot of the cheque follows -- on the handover
 * of the GRN this row is paired with, reached through the result, since a
 * pharmacy GRN is its number and its unit and the number alone would hand
 * one unit's correction to another's dispatch.
 *
 * The row is found by id alone: like the other writes off these tables, this
 * does not carry the account's branch grant (branchFor); the screens only ever
 * offer rows the grant lets the account see.
 *
 * For a Cheque Prepared GRN only, as the pharmacy card counts one: in Accounts
 * (not held back by a later BPAD status), any of the three filled, and not a
 * cash bill (CASH_BILL in routes/phResults.js -- a cash purchase with no Cheque
 * No, which is a Cash Payment). A row that is not one is refused (409); so is a
 * save that would stop it being one (400). Where the GRN stands comes off the
 * GRN the row is paired with, read as the rows are (phAgeingStanding).
 *
 * Answers the three values as they now stand and the history row written, or
 * `edit: null` when the body changed nothing -- then nothing is written or
 * logged.
 */
phAgeingRouter.patch(
  '/:id/cheque',
  requireScreen('ph-accounts-cheque-edit'),
  asyncHandler(async (req, res) => {
    const ageingId = Number(req.params.id);
    if (!Number.isInteger(ageingId)) {
      return res.status(400).json({ error: 'Unknown row.' });
    }
    const { given, error } = parseChequeDetails(req.body);
    if (error) return res.status(400).json({ error });

    const outcome = await withTransaction(async (client) => {
      // Queue behind an upload, and keep one from starting under this write,
      // rather than deadlock with it -- see the note above.
      await client.query('LOCK TABLE ph_vendor_ageing IN ROW EXCLUSIVE MODE');
      const { rows: found } = await client.query(
        `SELECT id, grn_number_key, division_key, division_code, grn_number, grn_no,
                cheque_no, chq_date, payment_doc_no
           FROM ph_vendor_ageing WHERE id = $1 FOR UPDATE`,
        [ageingId],
      );
      if (found.length === 0) return null;
      const row = found[0];

      // Where the GRN this row is paired with stands: in Accounts, and whether
      // it is a cash purchase (phAgeingStanding). A read, not a lock: the
      // upload that could change either takes ph_vendor_ageing first, and this
      // transaction already holds it.
      const standing = await phAgeingStanding(client, ageingId);
      if (!standing.reached) return { refused: { status: 409, error: NOT_IN_ACCOUNTS } };
      const isCashBill = (snapshot) => standing.cashPurchase && !snapshot.chequeNo;

      const before = chequeSnapshot(row);
      // The Cheque Prepared GRNs alone, before the save and after it. Nothing
      // has been written yet, so refusing here leaves the row as it was.
      if (!isChequePrepared(before) || isCashBill(before)) {
        return { refused: { status: 409, error: NOT_PREPARED } };
      }
      const after = { ...before, ...given };
      if (!isChequePrepared(after)) return { refused: { status: 400, error: KEEP_ONE } };
      if (isCashBill(after)) return { refused: { status: 400, error: KEEP_CASH_CHEQUE } };
      const changes = chequeChanges(before, after);
      if (!changes) return { row, after, changes: null, edit: null };

      await client.query(
        `UPDATE ph_vendor_ageing SET cheque_no = $2, chq_date = $3, payment_doc_no = $4 WHERE id = $1`,
        [ageingId, after.chequeNo, after.chqDate, after.paymentDocNo],
      );
      const { rows: kept } = await client.query(
        `INSERT INTO ph_cheque_edits
           (grn_number_key, division_key, cheque_no_from, chq_date_from, payment_doc_no_from,
            cheque_no_to, chq_date_to, payment_doc_no_to, edited_by, edited_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          row.grn_number_key ?? '',
          row.division_key ?? '',
          before.chequeNo,
          before.chqDate,
          before.paymentDocNo,
          after.chequeNo,
          after.chqDate,
          after.paymentDocNo,
          req.user.id,
          req.user.full_name || req.user.username,
        ],
      );
      await client.query(
        `UPDATE ph_csd_dispatches c
            SET cheque_no = $2, chq_date = $3, payment_doc_no = $4
           FROM ph_reconciliation_results r
           JOIN ph_grn_transactions g ON g.id = r.grn_transaction_id
          WHERE r.matched_ageing_id = $1
            AND c.dpr_no_key = g.dpr_no_key
            AND c.unit_key = g.unit_key`,
        [ageingId, after.chequeNo, after.chqDate, after.paymentDocNo],
      );
      return { row, after, changes, edit: mapChequeEdit(kept[0]) };
    });

    if (!outcome) return res.status(404).json({ error: 'That row no longer exists.' });
    if (outcome.refused) return res.status(outcome.refused.status).json({ error: outcome.refused.error });

    if (outcome.changes) {
      const grnNo = outcome.row.grn_number || outcome.row.grn_no || `ageing row ${ageingId}`;
      logActivity(req, {
        action: 'PH_CHEQUE_EDIT',
        target: grnNo,
        summary: `Edited cheque details on pharmacy GRN ${grnNo}: ${describeChequeChanges(outcome.changes)}`,
        details: { ageingId, divisionCode: outcome.row.division_code, changes: outcome.changes },
      });
    }
    return res.json({ id: ageingId, ...outcome.after, edit: outcome.edit });
  }),
);

// The ph_ tables are added by a migration. Until it has been run, say so.
phAgeingRouter.use(tablesNotMigrated('The OP Pharmacy tables'));
