import express from 'express';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireAdmin, requireScreen } from '../middleware/auth.js';
import { asyncHandler, tablesNotMigrated } from '../middleware/error.js';
import { STATUS } from '../services/reconcile.js';
import {
  gapsFor,
  summarise,
  dataQuality,
  ageBuckets,
  ageSpanParams,
  inAgeBucket,
  HOSPITAL_CHAIN,
  HOSPITAL_DIRECT_CHAIN,
} from '../services/turnaround.js';
import {
  csdSteps,
  stepsEcho,
  awaitingAccountsSql,
  receiveDirectSql,
  CSD_STEP_ACTIONS,
  RECEIVE_REJECTED,
} from '../services/csdSteps.js';
import { normKey } from '../services/normalize.js';
import { ageingIsGrnsSql } from '../services/ingest.js';
import {
  branchScope,
  bankAccountScope,
  branchAccountNo,
  branchDivisionCode,
  branchPick,
} from '../services/branchScope.js';
import { branchFor } from '../config/screens.js';
import { logActivity } from '../services/activityLog.js';
import {
  chequeEditsJoin,
  chequeChanges,
  chequeSnapshot,
  describeChequeChanges,
  isChequePrepared,
  KEEP_ONE,
  mapChequeEdit,
  NOT_IN_ACCOUNTS,
  NOT_PREPARED,
  parseChequeDetails,
} from '../services/chequeEdits.js';
import {
  SUPPLY_TYPE_CHOICES,
  msmeFilter,
  supplyTypeFilter,
  vendorColumns,
  vendorFields,
  vendorInter,
  vendorSupplyType,
} from '../services/vendorMsme.js';

export const resultsRouter = express.Router();

/*
 * Either screen, not only `results`: the Accounts Department is this screen with two
 * of its five views -- Accounts and the PR-to-Bank ageing -- and reads the same
 * rows from the same endpoints. What it leaves out is decided in the browser,
 * by offering no other view, so there is nothing here to narrow and no second
 * copy of these queries to keep in step. See config/screens.js.
 *
 * On this router's own addresses only -- every one of them is /:id/<view>.
 * It shares its mount, /api/batches, with the upload routes and stands ahead
 * of them (see index.js), so a gate on everything arriving here also stood in
 * front of /limits and the upload itself, and an account given New uploads
 * alone was turned away before either was reached. Anything that is not this
 * router's passes through untouched, to be answered -- and gated -- by the
 * router that owns it.
 */
resultsRouter.use('/:id/:view', requireAuth, requireScreen('results', 'accounts-department'));

const VALID_STATUSES = new Set(Object.values(STATUS));
const MAX_PAGE_SIZE = 200;

/**
 * The Turnaround tab's identifier. It travels in the same `status` query
 * parameter as the three reconciliation buckets but is not one of them -- it
 * selects a different population entirely -- so it is deliberately kept out of
 * VALID_STATUSES and handled on its own.
 */
const TURNAROUND = 'TURNAROUND';

/**
 * The BPAD tab's identifier. Like TURNAROUND above it travels in the `status`
 * parameter without being a reconciliation bucket: it selects rows from the
 * BPAD register rather than a slice of the reconciliation, so it is kept out
 * of VALID_STATUSES and answered by its own endpoint below.
 */
const BPAD = 'BPAD';

/**
 * The Valid GRNs tab's identifier, and the two stored statuses it covers.
 *
 * A GRN whose number appears in the ageing report has reached accounts whether
 * or not the bill number and vendor spelling agree, so both matched statuses
 * are reported as one bucket. The distinction is still recorded per row -- it
 * travels in `discrepancyNotes` and the two match flags -- so a reviewer can
 * still see which rows disagree; it is no longer a separate population.
 */
const VALID = 'VALID';
const VALID_MEMBERS = [STATUS.MATCHED, STATUS.MATCHED_WITH_DIFF];

/**
 * The Total GRNs tab's identifier: every reconciliation bucket at once.
 *
 * It narrows nothing, so it filters like an absent status -- but it is named
 * rather than sent as a missing parameter, because a tab that is deliberately
 * showing everything and a request that forgot to say which tab it wants are
 * different things, and only one of them should survive a typo.
 *
 * ALL_STATUSES, not ALL: `ALL` below is the every-UPLOAD selection, which
 * travels in the path rather than the query and is a different axis entirely.
 */
const ALL_STATUSES = 'ALL';

/** Is `status` something the results and export endpoints will filter on? */
function isKnownStatus(status) {
  return VALID_STATUSES.has(status) || status === VALID || status === ALL_STATUSES;
}

/**
 * Push the parameters for a status filter and return its SQL, or null when no
 * status was given, or when every bucket was asked for (both meaning every row).
 */
function statusFilter(status, params) {
  if (!status || status === ALL_STATUSES) return null;
  if (status === VALID) {
    params.push(VALID_MEMBERS);
    return `r.status = ANY($${params.length})`;
  }
  params.push(status);
  return `r.status = $${params.length}`;
}

/**
 * The CSD stages, for the summary's per-stage counts. Mirrors STAGES in
 * routes/csd.js, which owns the workflow itself.
 *
 * Filtering the table is no longer done by stage alone -- see PROGRESS below,
 * which covers everything the Status column can say.
 */
const CSD_STAGES = ['QUEUED', 'RECEIVED', 'APPROVED', 'REJECTED'];

/**
 * The configured branch filter, against this file's two joins: the ageing row's
 * DivisionCode and the GRN row's Location. Every query below carries it, so a
 * branch ticked on the configuration screen narrows the tabs, the stat cards,
 * the exports and the turnaround statistics together rather than one of them at
 * a time. No branch ticked means no narrowing -- see services/branchScope.js.
 */
const BRANCH_SCOPE = branchScope({ divisionCode: 'a.division_code', location: 'g.location' });

/**
 * The Location picker, as a clause. The configured branches ticked in it --
 * one or several, a `location` parameter each -- read off the same two columns
 * the scope above reads; see branchPick. Applied beside BRANCH_SCOPE rather
 * than instead of it, so choosing locations narrows what the tick boxes allow
 * and can never widen it.
 */
const LOCATION_FILTER = branchPick({ divisionCode: 'a.division_code', location: 'g.location' });

/**
 * The branch narrowings every query on this router carries, in order.
 *
 * Two clauses from the same builder, doing two different jobs. The first is the
 * account's own grant -- one branch, or nothing at all for an unrestricted
 * account -- and it is a permission: it is read off the signed-in user, never
 * off the request, so nothing a browser sends can widen it. The second is the
 * Location dropdown, which is the person choosing what to look at within that.
 *
 * Applied together and never instead of one another, so an account confined to
 * one branch that asks for another gets its own branch AND the other -- which
 * is no rows, and is the right answer.
 *
 * `branchFor` returns null for an administrator, so the first clause simply
 * vanishes for them. See config/screens.js.
 *
 * The MSME dropdown rides along as a third clause. It is not a branch, but it
 * is the same kind of thing as the Location dropdown -- a scope the whole page
 * is looked at through -- and every query that must follow Location must follow
 * it too: the rows, the cards, the desk and cheque counts, the turnaround
 * statistics and the export. Carried here, it cannot be left off one of them.
 */
function branchClauses(req, params) {
  return [
    LOCATION_FILTER(branchFor(req.user), params),
    LOCATION_FILTER(req.query.location, params),
    msmeFilter(req.query.msme, 'g.vendor_code'),
  ];
}

/**
 * The configured bank account of the branch a row belongs to, resolved the same
 * way the filter above resolves the branch. See branchAccountNo.
 */
const BRANCH_ACCOUNT_NO = branchAccountNo({
  divisionCode: 'a.division_code',
  location: 'g.location',
});

/**
 * The configured branch code (DivisionCode) of the branch a row belongs to,
 * resolved off the configuration screen the same way BRANCH_ACCOUNT_NO is --
 * see branchDivisionCode. Chiefly for a Pending row, which has no ageing
 * DivisionCode of its own to show.
 */
const BRANCH_DIVISION_CODE = branchDivisionCode({
  divisionCode: 'a.division_code',
  location: 'g.location',
});

/**
 * The GRN's vendor's MSME number, Inter and Supply Type off the Vendor Master
 * -- see services/vendorMsme.js, which every GRN table's route shares.
 */
const VENDOR_COLUMNS = vendorColumns('g.vendor_code');

/**
 * The columns the search box looks in: the three a transaction is looked up by,
 * on both sides of the match, the vendor's code, plus the cheque it was paid by. The two systems
 * spell vendor names differently and number the GRN differently again, so
 * either side's spelling is a legitimate thing to type.
 */
const SEARCH_COLUMNS = [
  'g.vendor_name',
  'g.vendor_code',
  'g.dpr_no',
  'g.bill_no',
  'a.vendor_name',
  // The ageing side's own code, for a row whose GRN report entry carries none.
  'a.vendor_code',
  'a.grn_no',
  'a.grn_number',
  'a.bill_no',
  // The cheque a bill was paid by. Only the ageing side has it, so it can only
  // ever match a GRN that reached accounts -- which is the population anyone
  // searching by cheque is asking about anyway.
  'a.cheque_no',
];

/**
 * Push the parameter for the search filter and return its SQL, or null when
 * nothing was typed.
 *
 * `%`, `_` and `\` are escaped, so a bill number containing one is searched for
 * literally instead of being read as a wildcard.
 */
function searchFilter(term, params) {
  const trimmed = String(term || '').trim();
  if (!trimmed) return null;
  params.push(`%${trimmed.replace(/[\\%_]/g, '\\$&')}%`);
  const n = params.length;
  return `(${SEARCH_COLUMNS.map((col) => `${col} ILIKE $${n}`).join(' OR ')})`;
}

/**
 * PayableAmount, with the source sheet's blank zeros filled in.
 *
 * The ageing report writes nothing at all when a bill nets to zero -- 266 of
 * this batch's 3,200 rows -- so the column arrived full of empty cells that
 * read as missing data rather than as "nothing left to pay". PayableAmount is
 * NetAmt less the three adjustments, an identity that holds exactly on all
 * 2,934 rows that do carry a value, so a blank is recomputed from them instead
 * of being passed through.
 *
 * Guarded on NetAmt: a row with no NetAmt either is one of the extra payment
 * rows a split-paid GRN repeats across, which carries no amounts at all. That
 * is genuinely absent rather than zero, and stays blank.
 */
const PAYABLE_AMOUNT = `
  COALESCE(
    a.payable_amount,
    CASE WHEN a.net_amt IS NOT NULL THEN
      a.net_amt - COALESCE(a.adj_pur_return, 0) - COALESCE(a.adjusted_jv, 0) - COALESCE(a.tds_jv, 0)
    END
  )`;

/**
 * The bank statement's verdict on a GRN's cheque, matched by number.
 *
 * A cheque leaves the account as a WITHDRAWAL. When it bounces the money comes
 * back as a DEPOSIT under the same number, and when it is re-presented it goes
 * out again. So the state is not a count of anything -- it is whichever way the
 * money moved LAST:
 *
 *   W                -> cleared
 *   W, D             -> returned
 *   W, D, W          -> cleared (re-presented and paid)
 *   W, D, W, D       -> returned again
 *
 * Cleared on is the value date of the latest withdrawal: the day the bank
 * actually parted with the money, which is what the turnaround report measures
 * the cheque stage to.
 *
 * Not scoped to a batch. A cheque written in April often clears in May, so it
 * is matched against every statement uploaded rather than only the one that
 * came in beside this month's reports.
 *
 * '000000' is excluded: it is what the statement writes in the reference column
 * for a transfer or a charge -- 236 rows of this month's -- and it is not a
 * cheque number that anything should match on.
 *
 * A hand-corrected date wins over all of it. That is what makes the clearance
 * cell on the span page editable: the statement is the default answer, not the
 * only one, and clearing the correction hands the question back to it.
 *
 * LEFT JOIN LATERAL over aggregates, so it always yields exactly one row and
 * can never multiply a result or inflate a count.
 */
const BANK_ACCOUNT_SCOPE = bankAccountScope('bt.batch_id');

const CHEQUE_MATCH = `
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS txn_count,
           (ARRAY_AGG(
              CASE WHEN COALESCE(bt.withdrawal_amt, 0) > 0 THEN 'W' ELSE 'D' END
              ORDER BY bt.txn_date DESC, bt.id DESC
            ))[1] AS last_movement,
           MAX(bt.value_date) FILTER (WHERE COALESCE(bt.withdrawal_amt, 0) > 0) AS cleared_on
    FROM bank_statement_transactions bt
    WHERE bt.extracted_cheque_no = a.cheque_no
      AND bt.extracted_cheque_no <> '000000'
      -- ...and, once branches are configured with account numbers, only from
      -- statements for those accounts. See bankAccountScope.
      AND ${BANK_ACCOUNT_SCOPE}
  ) chq ON TRUE`;

/**
 * The day the cheque cleared: the hand correction if there is one, else the
 * statement's own answer, and null when the bank has not paid it out.
 *
 * Its own constant because two things need it and one of them is a WHERE
 * clause, which cannot see the `cheque_cleared_on` alias the SELECT gives it.
 */
const CHEQUE_CLEARED_ON = `
         COALESCE(
           a.cheque_clearance_override,
           CASE WHEN chq.last_movement = 'W' THEN chq.cleared_on END
         )`;

/** The three columns that verdict produces, for whichever query needs them. */
const CHEQUE_COLUMNS = `
         chq.txn_count AS cheque_txn_count,
         CASE chq.last_movement WHEN 'W' THEN 'CLEARED' WHEN 'D' THEN 'RETURNED' END AS cheque_status,
         ${CHEQUE_CLEARED_ON} AS cheque_cleared_on`;

/* --------------------------------------------------------------------------
   The Status column, as a filter.

   Every value that column can say -- the four CSD stages, Accounts' own two
   hand-back steps, the five places Accounts can send a GRN on to, Sent to
   Records -- is an Action dropdown option (see ACTIONS below), so that picking
   one asks for the rows showing it rather than for some adjacent idea a
   reader has to translate. Its answers about the cheque and the bank -- Cheque
   cleared, Uncleared and Stale -- are the Cheque Prepared section's cards
   instead (`clearance`, see CLEARANCE_KEYS below). `progress`, which the cards
   and the Status dropdown set, reads the same map: the Status dropdown offers
   only the cheque cards' keys, and the CSD and Accounts cards name their own.

   The buckets overlap on purpose, because the column does. A GRN whose cheque
   cleared while it was sitting at CSD shows "Cheque cleared" with its stage
   underneath, and it is a true answer to both "which cleared" and "which are
   approved at CSD" -- so both find it. NOT_SENT is exclusive of the handover
   values, being defined as the absence of them, but not of CLEARED: a cleared
   cheque on a bill nobody has sent anywhere is both.
   -------------------------------------------------------------------------- */

/*
 * None of the three cheque columns filled in -- see CHEQUE_PREPARED below.
 *
 * "Blank" is spelled out as `IS NULL OR = ''` rather than as
 * COALESCE(col, '') = '', and that is for the planner, not for the reader. The
 * two mean the same thing, but the planner has no statistics for a COALESCE
 * expression and guesses it matches almost nothing -- one row out of 4,770
 * where the truth was 2,328. Believing that, it chose a nested loop that re-ran
 * the whole every-upload dedup (DEDUPED_RESULTS) once per ageing row, and the
 * filter took seconds a query instead of milliseconds. Written against the bare
 * columns it reads their real null and blank counts and hash-joins instead.
 */
const NO_CHEQUE =
  `(a.cheque_no IS NULL OR a.cheque_no = '') AND a.chq_date IS NULL` +
  ` AND (a.payment_doc_no IS NULL OR a.payment_doc_no = '')`;

/*
 * Why a bill needs no cheque at all, whatever it has left to pay -- the rule
 * behind the Cheque Not Required card. Either of two things:
 *
 *  - the vendor is Inter, as picked on the Vendor Master screen -- looked up
 *    live, so re-marking a vendor there moves its bills on the next load;
 *  - the BPAD register has the bill in Accounts (Pending With Dept.) with
 *    "cash" in Pending With User/Status -- a cash bill, such as the desk the
 *    register writes as LAKSHMI CASH BILLS. Pending With User/Status is read
 *    only where the desk is Accounts.
 *
 * Both case-insensitive. A vendor the master does not have is not Inter: the
 * COALESCE keeps a missing answer from turning NOT (...) into NULL, which
 * would drop the bill out of every cheque card at once. Any of the GRN's
 * register rows counts -- the register repeats a GRN across a split invoice,
 * and every such row comes from the same upload (see clearBpadRecordsFor).
 *
 * `vendorCodeSql`, `grnKeySql` and `unitKeySql` name the GRN's vendor code,
 * GRN number key and Location key in whichever query asks -- the register rows
 * being the GRN's own, not another branch's GRN of the same number.
 */
function chequeExemptSql(vendorCodeSql, grnKeySql, unitKeySql) {
  return `(COALESCE(${vendorInter(vendorCodeSql)} = 'YES', FALSE)
      OR EXISTS (
        SELECT 1 FROM bpad_records cx
         WHERE cx.grn_no_key = ${grnKeySql}
           AND cx.unit_key = ${unitKeySql}
           AND upper(btrim(cx.pending_with_dept)) = 'ACCOUNTS'
           AND cx.pending_with_user ILIKE '%cash%'))`;
}

const CHEQUE_EXEMPT = chequeExemptSql('g.vendor_code', 'g.dpr_no_key', 'g.unit_key');

const PROGRESS = {
  CLEARED: `${CHEQUE_CLEARED_ON} IS NOT NULL`,
  /*
   * Whether a cheque has been drawn up for the bill yet.
   *
   * Not a stage anybody records here -- nothing in this system prepares a
   * cheque. It is read off the three columns the ageing report fills in when
   * one has been: the cheque number, the date it was cut, and the payment
   * document reference. Any one of them filled counts, because the report does
   * not fill all three at the same moment, and a bill with a payment document
   * and no cheque number yet has plainly had a cheque prepared.
   *
   * Not the same question as CLEARED above, which is the bank's answer on a
   * cheque that already exists. Prepared is this side of the counter.
   *
   * A bill with no cheque is one of three things. One no cheque is meant for
   * -- an Inter vendor's, or a cash bill (CHEQUE_EXEMPT above) -- is Cheque
   * not required, whatever it has left to pay. Otherwise PayableAmount says.
   * Zero or under a rupee -- the report leaves it blank when a bill nets to
   * nothing, and PAYABLE_AMOUNT reads that blank as the zero it is -- there is
   * nothing left to pay, so no cheque is ever coming and the bill is Payment
   * not required. Otherwise it is waiting on one, which is what Cheque not
   * prepared means. So the four split the Accounts rows between them with
   * nothing counted twice. A bill that does have a cheque stays Prepared
   * whatever its payable or its vendor says: the cheque exists, and that is
   * the thing CSD are handed.
   *
   * `a.id IS NOT NULL` on all four, so a pending GRN falls in none. It has no
   * ageing entry at all, so "no cheque prepared" would be true of it for a
   * reason that has nothing to do with cheques -- and since a row has an
   * ageing entry exactly when it is one of the Accounts ones, carrying the
   * clause here is what makes the four counts sum to the Accounts figure the
   * cards sit under rather than overshoot it by every pending row on file.
   */
  CHEQUE_PREPARED:
    `a.id IS NOT NULL AND (COALESCE(a.cheque_no, '') <> ''` +
    ` OR a.chq_date IS NOT NULL OR COALESCE(a.payment_doc_no, '') <> '')`,
  CHEQUE_NOT_REQUIRED: `a.id IS NOT NULL AND ${NO_CHEQUE} AND ${CHEQUE_EXEMPT}`,
  // A PayableAmount with no figure at all fails `>= 1` as well, so it lands in
  // the next one rather than in neither.
  CHEQUE_NOT_PREPARED: `a.id IS NOT NULL AND ${NO_CHEQUE} AND NOT ${CHEQUE_EXEMPT} AND ${PAYABLE_AMOUNT} >= 1`,
  PAYMENT_NOT_REQUIRED:
    `a.id IS NOT NULL AND ${NO_CHEQUE} AND NOT ${CHEQUE_EXEMPT}` +
    ` AND (${PAYABLE_AMOUNT} IS NULL OR ${PAYABLE_AMOUNT} < 1)`,
  QUEUED: "c.stage = 'QUEUED'",
  RECEIVED: "c.stage = 'RECEIVED'",
  APPROVED: "c.stage = 'APPROVED'",
  REJECTED: "c.stage = 'REJECTED'",
  // MOVED_TO_ACCOUNTS is CSD's fourth resolution, and Accounts' own hand-back
  // ladder runs on top of it -- see accounts_stage in schema.sql. Not yet
  // forwarded on, so these two are mutually exclusive with the four below.
  RETURNED_BY_CSD: "c.stage = 'MOVED_TO_ACCOUNTS' AND c.accounts_stage = 'QUEUED' AND c.forwarded_to IS NULL",
  ACCOUNTS_RECEIVED: "c.stage = 'MOVED_TO_ACCOUNTS' AND c.accounts_stage = 'RECEIVED' AND c.forwarded_to IS NULL",
  // Where Accounts sent a received GRN on -- see forwardAccountsReturn.
  // Vendor and Purchase Dept are one column (forwarded_to = 'VENDOR') split
  // by forwarded_route, since the Status column reads them as two answers.
  BANK: "c.forwarded_to = 'BANK'",
  VENDOR: "c.forwarded_to = 'VENDOR' AND c.forwarded_route = 'VENDOR'",
  PURCHASE_DEPT: "c.forwarded_to = 'VENDOR' AND c.forwarded_route = 'PURCHASE_DEPT'",
  OTHERS: "c.forwarded_to = 'OTHERS'",
  COURIER: "c.forwarded_to = 'COURIER'",
  RECORDS: 'rd.id IS NOT NULL',
  // Gone to neither destination: the rows whose Action cell still offers the
  // Send picker. A cleared cheque does not change that -- the picker is still
  // there -- so such a row is Not sent as well as Cheque cleared, the same
  // overlap every other value here has with CLEARED.
  NOT_SENT: 'c.id IS NULL AND rd.id IS NULL',
};

const PROGRESS_KEYS = Object.keys(PROGRESS);

/**
 * The values the Action filter takes: where a row stands in its own journey --
 * ready for CSD, at CSD, back with Accounts, forwarded on, filed.
 * Every PROGRESS key but the cheque cards' four, which are the cards' question
 * (whether a cheque exists at all) rather than a place the row has got to, and
 * NOT_SENT, which the dropdown does not offer: SEND_TO_CSD below is the part
 * of it anyone filters for. CLEARED is in the map but not offered or counted:
 * it is a Cheque Prepared card now -- see ACTION_KEYS.
 *
 * It narrows on top of `progress` rather than replacing it: pick Cheque
 * Prepared on the cards, then CSD received here, and the table is the bills
 * with a cheque that CSD have received. Same clauses as PROGRESS, so a row it
 * finds is one whose Status column says what the option says.
 *
 * Plus one value no Status pill says, because it is about the Action cell
 * instead: SEND_TO_CSD, the rows whose Send picker offers Send to CSD -- in
 * accounts, sent nowhere yet, and with a cheque drawn up to hand over. The
 * same rule as canSend in ResultsTable.jsx. Not a PROGRESS key, so the Status
 * dropdown and the summary's counts are untouched by it.
 */
const CHEQUE_PROGRESS = new Set([
  'CHEQUE_PREPARED',
  'CHEQUE_NOT_REQUIRED',
  'CHEQUE_NOT_PREPARED',
  'PAYMENT_NOT_REQUIRED',
]);
const NOT_ACTIONS = new Set([...CHEQUE_PROGRESS, 'NOT_SENT']);
const ACTIONS = {
  ...Object.fromEntries(
    PROGRESS_KEYS.filter((key) => !NOT_ACTIONS.has(key)).map((key) => [key, PROGRESS[key]]),
  ),
  SEND_TO_CSD: `(${PROGRESS.NOT_SENT}) AND (${PROGRESS.CHEQUE_PREPARED})`,
};

/*
 * Where a prepared cheque stands with the bank -- the Cheque Prepared
 * section's three cards, Cheque Cleared, Uncleared and Stale, as the rows and
 * export endpoints take them (`clearance`, see clearanceFilter) and as the
 * cheque-clearance route counts them. CLEARED is PROGRESS.CLEARED; the other
 * two hang on the reader's "Ageing as of" date -- see clearanceClauses below.
 *
 * They used to be Action values. A page loaded before they moved still asks
 * for one by `action` and is answered (ACTION_SET, withClearance), but the
 * Action dropdown no longer offers them, so ACTION_KEYS -- the options it is
 * sent counts for -- leaves them out, and nothing counts them for it.
 */
const CLEARANCE_KEYS = ['CLEARED', 'UNCLEARED', 'STALE'];
const ACTION_KEYS = Object.keys(ACTIONS).filter((key) => !CLEARANCE_KEYS.includes(key));

/*
 * The Status column's two cheque warnings: STALE, a cheque more than
 * STALE_CHEQUE_DAYS past its ChqDate as of the reader's "Ageing as of" date
 * and still not cleared; and UNCLEARED, one Accounts have sent on (Bank,
 * Vendor, Purchase Dept, Others, Courier) that the bank has not cleared and
 * that is not stale -- chequeClearance in the client's services/cheque.js,
 * clause for clause, so a row one finds is one whose Status pill says so.
 * With CLEARED, the Cheque Prepared section's three cards (CLEARANCE_KEYS).
 *
 * Not PROGRESS keys: they hang on a date the reader picks, which the summary's
 * figures are not counted to, so the summary and the Status dropdown never see
 * them -- the section's cards are counted apart, to that date, by the
 * cheque-clearance route. Nor constants like the rest of ACTIONS, for the same
 * reason: they are built per request (withClearance) for the date the page
 * sends.
 *
 * `asOf` is SQL -- CURRENT_DATE, or a DATE literal of a day isIsoDay has
 * passed (clearanceAsOf) -- rather than a bound parameter: these clauses go
 * into the count queries as well as the rows, which share one parameter list,
 * and a parameter bound to a query that does not read it is refused. Nothing
 * but a checked yyyy-MM-dd reaches the statement.
 */
const STALE_CHEQUE_DAYS = 90;
const CLEARANCE_ACTIONS = ['UNCLEARED', 'STALE'];

function clearanceClauses(asOf) {
  const stale = `(a.chq_date IS NOT NULL AND a.chq_date < ${asOf} - ${STALE_CHEQUE_DAYS})`;
  const notCleared = `${CHEQUE_CLEARED_ON} IS NULL`;
  return {
    UNCLEARED: `c.stage = 'MOVED_TO_ACCOUNTS' AND c.forwarded_to IS NOT NULL AND ${notCleared} AND NOT ${stale}`,
    STALE: `${stale} AND ${notCleared}`,
  };
}

/**
 * `filters` (FILTERS_ON or FILTERS_OFF) with the cheque's standing with the
 * bank added, for `asOf`: `clearance`, the Cheque Prepared section's three
 * cards (see clearanceFilter); and the two warnings as Actions as well, so a
 * page loaded before they left the Action dropdown is still answered. Not
 * added to `actionKeys`: the dropdown does not offer them any more, so nothing
 * counts them for it.
 */
function withClearance(filters, asOf) {
  const clauses = clearanceClauses(asOf);
  return {
    ...filters,
    actions: { ...filters.actions, ...clauses },
    actionsWhere: { ...filters.actionsWhere, ...clauses },
    clearance: { CLEARED: PROGRESS.CLEARED, ...clauses },
  };
}

/**
 * The page's "Ageing as of" date (`asOf`) as SQL for withClearance: today
 * when none is sent, refused when it is not a real day.
 */
function clearanceAsOf(req) {
  const asOf = String(req.query.asOf ?? '').trim();
  if (!asOf) return 'CURRENT_DATE';
  if (!isIsoDay(asOf)) {
    const err = new Error(`Unknown "as of" date "${asOf}".`);
    err.status = 400;
    throw err;
  }
  return `DATE '${asOf}'`;
}

// Every Action the routes answer: the ones offered, and the cheque's standing
// with the bank, which a page loaded before it moved to the Cheque Prepared
// cards may still ask for this way -- see CLEARANCE_KEYS.
const ACTION_SET = new Set([...Object.keys(ACTIONS), ...CLEARANCE_ACTIONS]);

/**
 * The `clearance` parameter -- one of the Cheque Prepared section's cards
 * (CLEARANCE_KEYS) -- upper-cased, or '' for none. Refused when unknown, as an
 * unknown supply type is, so a typo cannot quietly list every row.
 */
function clearanceParam(req) {
  const clearance = String(req.query.clearance || '').trim().toUpperCase();
  if (clearance && !CLEARANCE_KEYS.includes(clearance)) {
    const err = new Error(`Unknown cheque status "${req.query.clearance}".`);
    err.status = 400;
    throw err;
  }
  return clearance;
}

/**
 * The SQL for one Cheque Prepared card, or null for none. `filters` is
 * withClearance's, which holds the clauses for the request's "Ageing as of"
 * date. No parameters, as actionFilter has none. Fine in a WHERE clause and in
 * the Cheque view's per-row `hit` alike.
 */
function clearanceFilter(clearance, filters) {
  if (!clearance) return null;
  const sql = filters.clearance?.[clearance];
  if (!sql) throw new Error(`No clause for cheque status "${clearance}": the filters were not built by withClearance.`);
  return `(${sql})`;
}

/**
 * A row of `<key>` count columns, as `{ KEY: n }` over ACTION_KEYS -- or over
 * the keys the Action dropdown offers with the CSD steps off (see FILTERS_OFF).
 */
function actionCountsFrom(row, keys = ACTION_KEYS) {
  return Object.fromEntries(keys.map((key) => [key, row?.[key.toLowerCase()] ?? 0]));
}

/*
 * NOT_SENT, spelled for a WHERE clause.
 *
 * PROGRESS.NOT_SENT asks whether the two LEFT JOINs found nothing -- `c.id IS
 * NULL AND rd.id IS NULL`. As a WHERE clause the planner has no statistic for
 * that: it takes the ids' own null fraction, which is zero, and guesses the
 * clause keeps one GRN out of twenty thousand when it keeps nearly all of
 * them. Believing it, it put the whole every-upload dedup (DEDUPED_RESULTS) on
 * the inner side of a nested loop and re-read it once per GRN -- about 390
 * million row comparisons, and three minutes for the Action dropdown's "Send to
 * CSD" on the Accounts view.
 *
 * NOT EXISTS asks the same thing -- the GRN (dpr_no_key and unit_key) is
 * UNIQUE and NOT NULL on both tables, and the LEFT JOINs match on nothing else
 * -- and the planner turns it into an anti-join it can estimate properly. So
 * the rows are the same and the plan is sane.
 *
 * Only where it is a WHERE clause (the rows and the export). Inside the
 * summary's FILTER aggregates, and the Cheque view's per-row `hit`, the plain
 * form plans nothing and costs nothing, so PROGRESS and ACTIONS keep it.
 */
const NOT_SENT_WHERE =
  'NOT EXISTS (SELECT 1 FROM csd_dispatches cx WHERE cx.dpr_no_key = g.dpr_no_key AND cx.unit_key = g.unit_key)' +
  ' AND NOT EXISTS (SELECT 1 FROM record_dispatches rx WHERE rx.dpr_no_key = g.dpr_no_key AND rx.unit_key = g.unit_key)';

/** PROGRESS and ACTIONS as WHERE clauses -- the same answers; see NOT_SENT_WHERE. */
const PROGRESS_WHERE = { ...PROGRESS, NOT_SENT: NOT_SENT_WHERE };
const ACTIONS_WHERE = {
  ...ACTIONS,
  SEND_TO_CSD: `(${NOT_SENT_WHERE}) AND (${PROGRESS.CHEQUE_PREPARED})`,
};

/*
 * The four maps above and the keys the Action dropdown offers, as the queries
 * below take them: one set while the hospitals' CSD steps are on, another once
 * they are switched off (services/csdSteps.js).
 *
 * FILTERS_ON is the constants above and nothing else -- the same objects, so
 * with the steps on every query here is, to the character, the query it has
 * always been.
 *
 * FILTERS_OFF differs in two things. RETURNED_BY_CSD -- the Accounts queue --
 * is everything awaiting Accounts' Received, wherever CSD had got to with it,
 * since with no steps of CSD's left that queue starts the moment a GRN is
 * sent. And the three stages only CSD could move a GRN through are not offered
 * as Actions: their rows are all in the queue now, and an option that could
 * never move again is not one worth choosing.
 *
 * Every key stays a valid `progress` and `action` either way -- PROGRESS and
 * ACTION_SET are what the routes check against, not these. A page opened
 * before the switch was thrown still asks for "CSD received" and is answered
 * with the rows at that stage, rather than turned away.
 */
const AWAITING_ACCOUNTS = awaitingAccountsSql('c');
const withStepsOff = (clauses) => ({ ...clauses, RETURNED_BY_CSD: AWAITING_ACCOUNTS });
const FILTERS_ON = {
  progress: PROGRESS,
  progressWhere: PROGRESS_WHERE,
  actions: ACTIONS,
  actionsWhere: ACTIONS_WHERE,
  actionKeys: ACTION_KEYS,
};
const FILTERS_OFF = {
  progress: withStepsOff(PROGRESS),
  progressWhere: withStepsOff(PROGRESS_WHERE),
  actions: withStepsOff(ACTIONS),
  actionsWhere: withStepsOff(ACTIONS_WHERE),
  actionKeys: ACTION_KEYS.filter((key) => !CSD_STEP_ACTIONS.includes(key)),
};

/** The set for the hospitals' switch as it stands: `on` is csdSteps().hospital. */
function filtersFor(on) {
  return on ? FILTERS_ON : FILTERS_OFF;
}

/**
 * The SQL for one Action value, or null for any -- see ACTIONS. No parameters.
 *
 * `clauses` is ACTIONS_WHERE where the answer stands in a WHERE clause.
 */
function actionFilter(action, clauses = ACTIONS) {
  if (!action) return null;
  const sql = clauses[action];
  return sql ? `(${sql})` : null;
}

/**
 * The SQL for one Status value, or null when every row is in scope.
 *
 * No parameters: every clause is a fixed string chosen by key from the map
 * above, so nothing from the query string reaches the statement.
 *
 * `clauses` is PROGRESS_WHERE where the answer stands in a WHERE clause.
 */
function progressFilter(progress, clauses = PROGRESS) {
  if (!progress) return null;
  const sql = clauses[progress];
  return sql ? `(${sql})` : null;
}

/**
 * The last time CSD rejected this GRN before the handover it is on now -- the
 * newest row of csd_rejection_history for it, or nulls where there is none.
 *
 * A GRN CSD rejects goes back, gets put right, and comes round again in a new
 * upload, at which point the dispatch is removed and it reads as unsent (see
 * reopenRejectedFor in services/ingest.js). What it does NOT read as is a GRN
 * with a history, and that history is the one thing somebody about to send it
 * again wants: it was turned down last time, and here is what for.
 *
 * LATERAL with LIMIT 1, so a GRN rejected and reopened several times
 * contributes one row rather than one per rejection -- the table has no unique
 * key on the GRN and deliberately does not, since each rejection is its own
 * record. ON TRUE keeps it a LEFT join: every result row comes back exactly
 * once whether or not it has ever been rejected. By number and Location, so
 * another branch's GRN of the same number lends this one no history.
 *
 * Carried on the ROW select only, not in resultJoins below, so the summary and
 * the count queries -- which never read it -- do not pay for it.
 */
const PRIOR_REJECTION_JOIN = `
  LEFT JOIN LATERAL (
    SELECT h.reject_remarks, h.rejected_at, h.superseded_at
    FROM csd_rejection_history h
    WHERE h.dpr_no_key = g.dpr_no_key AND h.unit_key = g.unit_key
    ORDER BY h.superseded_at DESC, h.id DESC
    LIMIT 1
  ) pr ON TRUE`;

const PRIOR_REJECTION_COLUMNS = `
         pr.reject_remarks AS prior_reject_remarks,
         pr.rejected_at    AS prior_rejected_at,
         pr.superseded_at  AS prior_reopened_at`;

/**
 * Each row's cheque details as they stood before each hand correction (PATCH
 * /:id/cheque on ageingRouter below writes them), newest first, as one JSON
 * array -- what the table's "Was …" line beneath Cheque No, Cheque Date and
 * PaymentDocNo reads. See chequeEditsJoin in services/chequeEdits.js.
 *
 * On the page of rows alone (rowSelect with `history`), as PRIOR_REJECTION_JOIN
 * is on the ROW select alone: the export carries no hint, the Cheque view
 * folds its rows before it could read one, and the summary and counts never
 * look.
 */
const CHEQUE_EDITS_JOIN = chequeEditsJoin(
  'cheque_edits',
  'e.grn_number_key = a.grn_number_key AND e.division_key = a.division_key',
);

/** The projection shared by the table view and the exports. */
const ROW_COLUMNS = `
  SELECT r.status,
         r.bill_no_match,
         r.vendor_name_match,
         r.discrepancy_notes,
         g.sl_no, g.warehouse, g.dpr_no, g.dpr_no_key, g.unit_key, g.po_no, g.dpr_date, g.bill_no, g.bill_date,
         g.dc_no, g.vendor_code, g.vendor_name,
         g.bill_amount, g.transport_amount, g.total_amount,
         g.location, g.add_amount, g.ded_amount,
         a.grn_no       AS ageing_grn_no,
         a.branch_code  AS ageing_branch_code,
         a.grn_number   AS ageing_grn_number,
         a.bill_no      AS ageing_bill_no,
         a.vendor_name  AS ageing_vendor_name,
         a.division     AS ageing_division,
         a.division_code,
         a.net_amt, a.adj_pur_return, a.adjusted_jv, a.tds_jv,
         ${PAYABLE_AMOUNT} AS payable_amount,
         a.bill_handover_to_acc,
         a.payment_doc_no,
         a.cheque_no,
         a.chq_date,
         a.id           AS ageing_id,
         ${BRANCH_ACCOUNT_NO} AS account_no,
         ${BRANCH_DIVISION_CODE} AS branch_division_code,
         (c.id IS NOT NULL) AS csd_sent,
         c.id                AS csd_dispatch_id,
         c.sent_at          AS csd_sent_at,
         c.stage            AS csd_stage,
         c.reject_remarks   AS csd_reject_remarks,
         c.accounts_stage    AS csd_accounts_stage,
         c.forwarded_to      AS csd_forwarded_to,
         c.forwarded_route   AS csd_forwarded_route,
         c.forwarded_name    AS csd_forwarded_name,
         c.forwarded_mobile  AS csd_forwarded_mobile,
         c.forwarded_date    AS csd_forwarded_date,
         c.forwarded_courier_name AS csd_forwarded_courier_name,
         c.forwarded_docket_no    AS csd_forwarded_docket_no,
         c.forwarded_remarks      AS csd_forwarded_remarks,
         (rd.id IS NOT NULL) AS records_sent,
         rd.id               AS records_id,
         rd.sent_at          AS records_sent_at,
         ${CHEQUE_COLUMNS},
         ${PRIOR_REJECTION_COLUMNS}
`;

/**
 * Both sides of the match, joined on their primary keys -- so they neither add
 * nor drop rows, and a count over them counts results. Every query carries them
 * because the search filter reads columns from both.
 *
 * The CSD and Records joins are on the GRN -- dpr_no_key and unit_key -- which
 * is UNIQUE on both tables, so they hold that guarantee too: each can only ever
 * match one row, and the summary's counts stay counts of results rather than
 * of handovers. And Secunderabad's GBMW0000780 never reads as sent because
 * HITECH City's was.
 */
const resultJoins = (scope) => `
  FROM ${resultsFrom(scope)} r
  JOIN grn_transactions g ON g.id = r.grn_transaction_id
  LEFT JOIN vendor_ageing a ON a.id = r.matched_ageing_id
  LEFT JOIN csd_dispatches c ON c.dpr_no_key = g.dpr_no_key AND c.unit_key = g.unit_key
  LEFT JOIN record_dispatches rd ON rd.dpr_no_key = g.dpr_no_key AND rd.unit_key = g.unit_key
  ${CHEQUE_MATCH}
`;

// The vendor's Vendor Master details, and whether the bill needs a cheque at
// all (CHEQUE_EXEMPT), ride on this select and not on ROW_COLUMNS, which the
// Cheque view also builds on: that one reads every row before it folds them
// into cheques, so it asks both afterwards, once per cheque listed -- see
// chequeRows.
//
// `bpad` adds the BPAD register's desk and its two received dates, read off
// PENDING_DEPT_JOIN -- so only where the caller appends that join, which it
// does whenever a `dept` is asked for. That is the Pending GRNs at BPAD view
// and its sheets, whose rows carry those three columns and the Age from GRN
// Date worked out from them.
//
// `history` adds each row's hand-corrected cheque details as they stood before
// each correction (CHEQUE_EDITS_JOIN) -- for the page of rows alone, which is
// where the table's "Was …" line reads them. The export does not carry it.
const rowSelect = (scope, { bpad = false, history = false } = {}) =>
  `${ROW_COLUMNS}, ${VENDOR_COLUMNS}, ${CHEQUE_EXEMPT} AS cheque_exempt${bpad ? `, ${PENDING_BPAD_COLUMNS}` : ''}${
    history ? ', ce.cheque_edits' : ''
  }
   ${resultJoins(scope)} ${PRIOR_REJECTION_JOIN}${history ? CHEQUE_EDITS_JOIN : ''}`;

function mapRow(r) {
  return {
    status: r.status,
    slNo: r.sl_no,
    warehouse: r.warehouse,
    dprNo: r.dpr_no,
    poNo: r.po_no,
    dprDate: r.dpr_date,
    billNo: r.bill_no,
    billDate: r.bill_date,
    dcNo: r.dc_no,
    vendorCode: r.vendor_code,
    vendorName: r.vendor_name,
    billAmount: r.bill_amount,
    transportAmount: r.transport_amount,
    totalAmount: r.total_amount,
    location: r.location,
    addAmount: r.add_amount,
    dedAmount: r.ded_amount,
    ageingGrnNo: r.ageing_grn_no,
    ageingBranchCode: r.ageing_branch_code,
    ageingGrnNumber: r.ageing_grn_number,
    ageingBillNo: r.ageing_bill_no,
    ageingVendorName: r.ageing_vendor_name,
    ageingDivision: r.ageing_division,
    divisionCode: r.division_code,
    // The branch's configured code, off the same lookup as accountNo below --
    // not the ageing report's own DivisionCode above, which is null on a
    // Pending row. Null when no configured branch claims the row's Location.
    branchDivisionCode: r.branch_division_code ?? null,
    // The vendor's MSME No, MSME Status, Inter and Supply Type -- see
    // services/vendorMsme.js.
    ...vendorFields(r),
    netAmt: r.net_amt,
    adjPurReturn: r.adj_pur_return,
    adjustedJv: r.adjusted_jv,
    tdsJv: r.tds_jv,
    payableAmount: r.payable_amount,
    billHandoverToAcc: r.bill_handover_to_acc,
    paymentDocNo: r.payment_doc_no,
    chequeNo: r.cheque_no,
    // The date the ageing report says the cheque was cut. Not the same as
    // chequeClearedOn below, which is the bank's answer on what happened to it.
    chqDate: r.chq_date,
    // The ageing row itself, which the three cheque details above can be typed
    // over on (PATCH /api/ageing/:id/cheque). Null on a Pending row, which has
    // none -- and so nothing to edit.
    ageingId: r.ageing_id ?? null,
    // Those details as they stood before each hand correction, newest first --
    // what the table's "Was …" line reads. Only the page of rows carries them
    // (rowSelect with `history`); everywhere else this is empty.
    chequeEdits: r.cheque_edits ?? [],
    // Whether no cheque is meant for this bill -- an Inter vendor's, or a cash
    // bill (CHEQUE_EXEMPT). Only the reason: with no cheque drawn up, it is
    // what puts the bill under Cheque Not Required -- see chequeNotRequired in
    // the client's services/cheque.js.
    chequeExempt: r.cheque_exempt ?? false,
    // The account this row's branch banks through, off the configuration
    // screen -- not read from any of the three reports. Null while the branch
    // has no account against it, or none is configured for the row at all.
    accountNo: r.account_no ?? null,
    // The bank statement's answer on that cheque -- see CHEQUE_MATCH. Null when
    // no statement carries the number, which is not the same as "not cleared".
    chequeStatus: r.cheque_status ?? null,
    chequeClearedOn: r.cheque_cleared_on ?? null,
    chequeTxnCount: r.cheque_txn_count ?? 0,
    billNoMatch: r.bill_no_match,
    vendorNameMatch: r.vendor_name_match,
    discrepancyNotes: r.discrepancy_notes,
    // Read from csd_dispatches on every request rather than stored here, so
    // taking a GRN back off the queue puts its Send button back by itself, and
    // an answer CSD give on their own screen shows up here on the next load.
    csdSent: r.csd_sent ?? false,
    // The dispatch this row's CSD handover lives on, if any -- what Accounts'
    // own "Received" action (see accounts-returns below) has to address.
    csdDispatchId: r.csd_dispatch_id ?? null,
    csdSentAt: r.csd_sent_at ?? null,
    csdStage: r.csd_stage ?? null,
    // Why CSD rejected it, where they have. The reason is the whole point of a
    // rejection from Accounts' side -- it is what they have to act on -- so it
    // travels with the row rather than living only on the CSD screen.
    csdRejectRemarks: r.csd_reject_remarks ?? null,
    /*
     * The last time CSD rejected this GRN before whatever it is doing now --
     * null where they never have. A reopened GRN reads as unsent, so without
     * this nothing on the row would say it had been round once already; see
     * PRIOR_REJECTION_JOIN.
     */
    priorRejection: r.prior_rejected_at
      ? {
          remarks: r.prior_reject_remarks ?? null,
          rejectedAt: r.prior_rejected_at,
          reopenedAt: r.prior_reopened_at,
        }
      : null,
    // Accounts' own acknowledgement once CSD hands a GRN back -- see
    // accounts_stage in schema.sql. Null until csdStage reaches
    // MOVED_TO_ACCOUNTS.
    csdAccountsStage: r.csd_accounts_stage ?? null,
    // Where Accounts sent the GRN on to, once received -- see forwarded_to in
    // schema.sql. csdForwardedRoute only ever carries a value for VENDOR;
    // Name/Mobile/Date carry one for VENDOR and OTHERS alike, and stay null
    // for BANK. CourierName/DocketNo carry one for COURIER alone, which also
    // has its own Date. Remarks carries one for OTHERS alone.
    csdForwardedTo: r.csd_forwarded_to ?? null,
    csdForwardedRoute: r.csd_forwarded_route ?? null,
    csdForwardedName: r.csd_forwarded_name ?? null,
    csdForwardedMobile: r.csd_forwarded_mobile ?? null,
    csdForwardedDate: r.csd_forwarded_date ?? null,
    csdForwardedCourierName: r.csd_forwarded_courier_name ?? null,
    csdForwardedDocketNo: r.csd_forwarded_docket_no ?? null,
    csdForwardedRemarks: r.csd_forwarded_remarks ?? null,
    // The other destination. Records keeps no stages, so there is nothing to
    // report but that it went and when -- and the record's own id, which is
    // what taking it back addresses (DELETE /api/records/:id).
    recordsSent: r.records_sent ?? false,
    recordsId: r.records_id ?? null,
    recordsSentAt: r.records_sent_at ?? null,
    // The BPAD register's answer for the GRN -- whose desk it is on, and the
    // two dates the register reports -- under the names the BPAD tab's own rows
    // use, so the Age from GRN Date rule (bpadAgeDays in the client's
    // services/ageing.js) reads either. Only on rows asked for with a `dept`
    // (see rowSelect); null everywhere else, and on a GRN the register has no
    // entry for.
    pendingWithDept: r.bpad_pending_with_dept ?? null,
    bpadReceivedDate: r.bpad_received_date ?? null,
    accountsReceivedDate: r.bpad_accounts_received_date ?? null,
    // At Accounts in the register, with no GRN in the Vendor Ageing report --
    // what the Pending GRNs at BPAD view's Remarks reads as Not Integrated.
    // See PENDING_BPAD_COLUMNS.
    bpadNotIntegrated: r.bpad_not_integrated ?? false,
  };
}

/**
 * The "every upload at once" selection. It travels in the same `:id` path
 * segment as a batch id, so a scope is resolved once per request and each query
 * then either binds one batch id or drops the batch filter entirely.
 */
const ALL = 'all';

/**
 * Turn the `:id` segment into the scope the queries run against.
 *
 * @returns {Promise<{ id: number|'all', name: string, all: boolean }>}
 */
async function resolveScope(idParam) {
  if (String(idParam).toLowerCase() === ALL) {
    const { rows } = await query('SELECT COUNT(*)::int AS count FROM upload_batches');
    if (rows[0].count === 0) {
      const err = new Error('Nothing has been uploaded yet.');
      err.status = 404;
      throw err;
    }
    return { id: ALL, name: 'All uploads', all: true };
  }

  const batchId = Number(idParam);
  const { rows } = Number.isInteger(batchId)
    ? await query('SELECT id, name FROM upload_batches WHERE id = $1', [batchId])
    : { rows: [] };
  if (rows.length === 0) {
    const err = new Error('That upload no longer exists.');
    err.status = 404;
    throw err;
  }
  return { id: rows[0].id, name: rows[0].name, all: false };
}

/**
 * Push the parameter for the batch filter and return its SQL, or null when
 * every batch is in scope.
 *
 * One upload means the GRNs whose result it filed: an upload replaces the
 * stored row and result of every GRN it brings either side of (saveBatch in
 * services/ingest.js), so a GRN belongs to the upload that last brought it,
 * not to every upload that ever carried it. Only the API offers this; the
 * screens always ask for every upload.
 */
function batchFilter(scope, params) {
  if (scope.all) return null;
  params.push(scope.id);
  return `r.batch_id = $${params.length}`;
}

/** `WHERE a AND b`, or '' when nothing is being filtered on. */
function whereFrom(clauses) {
  const kept = clauses.filter(Boolean);
  return kept.length > 0 ? `WHERE ${kept.join(' AND ')}` : '';
}

/**
 * One row per GRN -- number and Location -- for the combined view.
 *
 * A GRN still pending when one month's report is taken is uploaded again with
 * the next. An upload now replaces the GRN's stored row and result rather than
 * adding another (saveBatch in services/ingest.js), and `npm run migrate`
 * cleared the copies stored before that and made them unique -- so this
 * normally has nothing left to fold. It stays as the guard for a database not
 * yet migrated: the most recently uploaded copy wins, as it always has.
 *
 * Grouped and sorted byte by byte (COLLATE "C"), not by the database's own
 * English_India.1252 ordering. The groups are the same either way -- two GRN
 * numbers are equal under either collation exactly when their bytes are, so
 * the same copy wins -- but the Windows ordering makes this sort, which every
 * all-uploads query runs first, more than twice as slow (74 ms against 31 ms
 * over 19,833 rows, checked to return the identical rows). Which order the
 * groups come out in does not matter: every query that lists rows orders them
 * itself (rowOrder).
 *
 * A single batch reads the plain table and pays nothing for this.
 */
const DEDUPED_RESULTS = `(
  SELECT DISTINCT ON (dg.dpr_no_key COLLATE "C", dg.unit_key COLLATE "C") dr.*
  FROM reconciliation_results dr
  JOIN grn_transactions dg ON dg.id = dr.grn_transaction_id
  ORDER BY dg.dpr_no_key COLLATE "C", dg.unit_key COLLATE "C", dr.batch_id DESC, dr.id DESC
)`;

/** The relation the result queries read from, deduplicated when scope is all. */
function resultsFrom(scope) {
  return scope.all ? DEDUPED_RESULTS : 'reconciliation_results';
}

/**
 * Sl.No restarts at 1 in every GRN report, so across uploads it orders rows
 * into an interleaved mess. Group by batch first when more than one is in
 * scope, which keeps each upload's rows together and in its own order.
 */
function rowOrder(scope, lead = '') {
  const keys = scope.all ? 'r.batch_id, g.sl_no NULLS LAST, g.id' : 'g.sl_no NULLS LAST, g.id';
  return `ORDER BY ${lead ? `${lead}, ` : ''}${keys}`;
}

/* --------------------------------------------------------------------------
   Sorting by an ageing column.

   The tables' ageing columns are worked out in the browser (services/ageing.js
   in the client), to the "as of" date the reader picks. Pressing a column's
   header asks for the rows in that column's order, and the order has to cover
   every page rather than the fifty rows on screen -- so it is done here, by the
   same arithmetic, to the date the page sends (`asOf`). Each figure is a whole
   number of days from one DATE to another; a row with no figure (a date
   missing) goes last either way. The table's usual order breaks ties, so rows
   with the same age keep the order they had.
   -------------------------------------------------------------------------- */

/**
 * The BPAD register's Age from GRN Date as SQL, given where its columns are:
 * days from the GRN date to Accounts Received Date at Accounts, to `asOf` at
 * Stores (where the bill has reached no desk), to BPAD Received Date at any
 * other desk -- bpadAgeDays in the client. `asOf` is SQL too: CURRENT_DATE for
 * the API's own figure, a bound date when sorting.
 */
function bpadAgeingSql({ dept, accountsReceived, bpadReceived, grnDate }, asOf) {
  return `((CASE upper(btrim(${dept}))
      WHEN 'ACCOUNTS' THEN ${accountsReceived}
      WHEN 'STORES' THEN ${asOf}
      ELSE ${bpadReceived}
    END) - ${grnDate})`;
}

/**
 * Each sortable ageing column, by the name the client asks for it under, as
 * the SQL for its figure on a results row -- `asOf` the bound date:
 *
 *  - ageing:   the Accounts views' Ageing, BillHandOverToAcc to ChqDate, or to
 *              `asOf` while there is no cheque date (ageingDays);
 *  - bpadAge:  Pending GRNs at BPAD's Age from GRN Date, read off the register
 *              row PENDING_DEPT_JOIN brings, so only with that join; from the
 *              row's own GRN Date (asBpadAgeRow);
 *  - storeAge: Pending GRNs at GRN Store's, GRN Date to `asOf`
 *              (grnStoreAgeDays).
 */
/**
 * The Accounts Ageing as SQL, off the ageing columns under `alias` -- `a` on
 * a results row, `z` on the Cheque view's folded one (see chequeRows). One
 * place for the rule, kept in step with ageingDays in the client.
 */
function accountsAgeingSql(alias, asOf) {
  return `(COALESCE(${alias}.chq_date, ${asOf}) - ${alias}.bill_handover_to_acc)`;
}

const RESULT_AGE_SQL = {
  ageing: (asOf) => accountsAgeingSql('a', asOf),
  bpadAge: (asOf) =>
    bpadAgeingSql(
      {
        dept: 'pb.pending_with_dept',
        accountsReceived: 'pb.accounts_received_date',
        bpadReceived: 'pb.bpad_received_date',
        grnDate: 'g.dpr_date',
      },
      asOf,
    ),
  storeAge: (asOf) => `(${asOf} - g.dpr_date)`,
};

/**
 * The `sort`, `dir` and `asOf` parameters, read and checked: null when no
 * ageing sort was asked for, `{ key, dir, asOf }` when one was. `keys` is
 * which columns the asking query can sort by.
 *
 * Refused rather than ignored when wrong, the way an unknown supply type is:
 * ignoring a bad value would hand back the rows in another order than the
 * header says, and passing a bad date on would have Postgres reject it.
 */
function ageSortParam(req, keys) {
  const key = String(req.query.sort ?? '').trim();
  if (!key) return null;
  const fail = (message) => {
    const err = new Error(message);
    err.status = 400;
    throw err;
  };
  if (!keys.includes(key)) fail(`Cannot sort by "${key}" here.`);
  const dir = String(req.query.dir ?? '').trim().toLowerCase();
  if (dir !== 'asc' && dir !== 'desc') fail(`Unknown sort direction "${req.query.dir ?? ''}".`);
  const asOf = String(req.query.asOf ?? '').trim();
  if (!isIsoDay(asOf)) fail(`Unknown "as of" date "${asOf}".`);
  return { key, dir, asOf };
}

/**
 * The ORDER BY lead for an ageing sort, or '' with none. Binds the date into
 * `params` -- the array of the one query that uses it, since every parameter
 * bound must be one that query reads.
 */
function ageSortLead(sort, params, sqlFor) {
  if (!sort) return '';
  params.push(sort.asOf);
  return `${sqlFor(`$${params.length}::date`)} ${sort.dir.toUpperCase()} NULLS LAST`;
}

/**
 * The bucket the Pending breakdown uses for "the register cannot say".
 *
 * A sentinel rather than an empty string, because it travels back as a filter
 * value and an empty one is how every other filter on this router spells "not
 * filtering". Underscored so it cannot collide with a desk: the register
 * writes those as words -- ACCOUNTS, STORES, PURCHASE DEPARTMENT.
 */
const NOT_IN_BPAD = '__not_in_bpad__';

/**
 * A register desk as one spelling: trimmed and upper-cased.
 *
 * Pending With Dept. is typed at the desk it reports on, so the same desk
 * reaches it as "ACCOUNTS" one month and "Accounts" the next. Grouped on the
 * raw text those were two cards that both read "Accounts" once deptLabel had
 * title-cased them, each with half the count. Every query that groups desks or
 * filters by one goes through this, so a card's value is always a value its
 * filter matches, and matches all of.
 */
const deskKey = (column) => `upper(btrim(${column}))`;

/**
 * Where a GRN's bill is sitting, according to the BPAD register.
 *
 * A LATERAL with LIMIT 1 rather than a plain join, for the reason
 * BPAD_GRN_JOIN is one in the other direction: the register repeats a GRN
 * across a split invoice, and a flat join would then count that GRN once per
 * invoice line. A breakdown that summed to more than the figure it breaks down
 * is worse than no breakdown. Newest upload first, the same tie-break every
 * other cross-table read on this page uses.
 *
 * Appended only by the two queries that ask about the desk -- the breakdown
 * and its filter -- rather than folded into resultJoins, which every query on
 * this router uses and none of the others would read this from.
 */
const PENDING_DEPT_JOIN = `
  LEFT JOIN LATERAL (
    SELECT pbb.pending_with_dept, pbb.bpad_received_date, pbb.accounts_received_date
    FROM bpad_records pbb
    WHERE pbb.grn_no_key = g.dpr_no_key AND pbb.unit_key = g.unit_key
    ORDER BY pbb.batch_id DESC, pbb.id DESC
    LIMIT 1
  ) pb ON TRUE`;

/**
 * The register row above as columns of the row itself: the desk, and the two
 * dates the BPAD tab reports. The Pending GRNs at BPAD view shows all three
 * and counts its Age from GRN Date from them, the way the BPAD tab does --
 * Accounts to Accounts Received Date, Stores to the "Age as of" date, any
 * other desk to BPAD Received Date (bpadAgeDays in the client).
 *
 * Only in a select that also carries PENDING_DEPT_JOIN -- see rowSelect.
 *
 * `bpad_not_integrated` is that view's Remarks: the register has the bill at
 * Accounts, and the Vendor Ageing report has no GRN for it -- the Not
 * Integrated in Accounts card's own two tests (atAccountsSql, notInAgeingSql),
 * asked of this row's register entry. FALSE with no desk at all.
 */
const PENDING_BPAD_COLUMNS = `
         pb.pending_with_dept      AS bpad_pending_with_dept,
         pb.bpad_received_date     AS bpad_received_date,
         pb.accounts_received_date AS bpad_accounts_received_date,
         COALESCE(${atAccountsSql('pb.pending_with_dept')} AND ${notInAgeingSql({
           grnNumber: 'g.dpr_no_key',
           unitKey: 'g.unit_key',
           location: 'g.location',
         })}, FALSE)
                                   AS bpad_not_integrated`;

/**
 * That desk as one expression, with both ways of not having one folded
 * together.
 *
 * There are two -- the register has no entry for this GRN at all, or it has
 * one with the column blank -- and they say the same thing to whoever is
 * reading: BPAD cannot tell you where this bill is. One bucket rather than
 * two, and the card that reports it is worded that way.
 */
const PENDING_DEPT = `COALESCE(NULLIF(${deskKey('pb.pending_with_dept')}, ''), '${NOT_IN_BPAD}')`;

/**
 * Where the pending GRNs are pending -- the breakdown behind the Pending GRNS
 * card.
 *
 * "Pending" is this system's word for a GRN the ageing report has not picked
 * up yet, which says only that it has not reached accounts. It does not say
 * where it stopped, and that is the question anybody looking at the figure
 * asks next. The register does know: it is a register of exactly that, and it
 * writes the desk in Pending With Dept.
 *
 * So this is the same population the Pending card counts, grouped by the
 * register's answer for each one. Same scope, same search, same branch
 * narrowing as the card above it -- a breakdown counting a different set from
 * the figure it breaks down would be read as a contradiction, and would be
 * one. It sums to the Pending count exactly, NOT_IN_BPAD included, which is
 * why that bucket is in it rather than dropped for being untidy.
 *
 * Amounts from g.total_amount, the column the status cards sum, rather than
 * the register's own grn_amount -- the BPAD tab's cards measure the register
 * and these measure the GRNs, and each row of cards has to be one population
 * measured one way.
 *
 * Biggest desk first: this is read to find where the queue actually is, and
 * alphabetical order buries that. The bucket for "no answer" goes last however
 * big it is, being the exception rather than a desk.
 */
async function pendingDepartments(req, scope) {
  const params = [];
  const where = whereFrom([
    batchFilter(scope, params),
    searchFilter(req.query.q, params),
    BRANCH_SCOPE,
    ...branchClauses(req, params),
    `r.status = '${STATUS.PENDING}'`,
  ]);

  const { rows } = await query(
    `SELECT ${PENDING_DEPT} AS dept,
            COUNT(*)::int AS count,
            COALESCE(SUM(g.total_amount), 0) AS amount
     ${resultJoins(scope)}
     ${PENDING_DEPT_JOIN}
     ${where}
     GROUP BY 1
     ORDER BY (${PENDING_DEPT} = '${NOT_IN_BPAD}'), COUNT(*) DESC, 1`,
    params,
  );

  return rows.map((r) => ({ dept: r.dept, count: r.count, amount: Number(r.amount) }));
}

/**
 * The Cheque Not Prepared GRNs by their vendor's Supply Type -- the Stents and
 * Regular cards on the Cheque Not Prepared section, and NONE for a vendor the
 * Vendor Master has no row for, so the three add up to that section's card.
 *
 * The same population and narrowing as the Cheque Not Prepared figure in the
 * summary (scope, search, branch, location, MSME), and amounts from
 * g.total_amount, the column that figure sums, so the cards agree with it to
 * the rupee. Never narrowed by the Supply Type card chosen -- like the Pending
 * breakdown and its desk, a card's own count must not fall to zero the moment
 * another is picked.
 *
 * @returns {Promise<{STENTS: {count, amount}, REGULAR: {count, amount}, NONE: {count, amount}}>}
 */
async function chequeNotPreparedSupply(req, scope) {
  const params = [];
  const where = whereFrom([
    batchFilter(scope, params),
    searchFilter(req.query.q, params),
    BRANCH_SCOPE,
    ...branchClauses(req, params),
    `(${PROGRESS.CHEQUE_NOT_PREPARED})`,
  ]);

  const { rows } = await query(
    `SELECT COALESCE(${vendorSupplyType('g.vendor_code')}, 'NONE') AS supply_type,
            COUNT(*)::int AS count,
            COALESCE(SUM(g.total_amount), 0) AS amount
     ${resultJoins(scope)}
     ${where}
     GROUP BY 1`,
    params,
  );

  const out = Object.fromEntries([...SUPPLY_TYPE_CHOICES].map((key) => [key, { count: 0, amount: 0 }]));
  for (const r of rows) out[r.supply_type] = { count: r.count, amount: Number(r.amount) };
  return out;
}

/** The `supplyType` query parameter, upper-cased, or '' for none. */
const supplyTypeParam = (req) => String(req.query.supplyType || '').trim().toUpperCase();

/**
 * Every row paid by one cheque, or null when no cheque was asked for.
 *
 * An exact match, deliberately, where the search box's own `q` matches this
 * same column loosely along with five others. This is not a search: it is what
 * the Action column reads to find the rest of a cheque's bills before it acts
 * on them, and a fuzzy answer there would hand a GRN to CSD because its bill
 * number happened to contain the cheque's digits.
 *
 * It is asked for across every page at once (see the rows endpoint's own note
 * on pageSize), because the bills one cheque pays are scattered through the
 * table -- it is ordered by the GRN report's serial number, not by cheque --
 * so the group is almost never on the page the action was chosen from.
 */
function chequeFilter(chequeNo, params) {
  if (!chequeNo) return null;
  params.push(chequeNo);
  return `a.cheque_no = $${params.length}`;
}

/**
 * Narrow the rows to one of those desks, or null when nothing is chosen.
 *
 * Only ever asked for alongside status=PENDING -- it is the Pending cards that
 * set it -- but it is not written to depend on that. A desk filter on a
 * matched row would simply find nothing, which is the honest answer rather
 * than an error, and pinning the two together here would make the rows query
 * lie about which of its filters did the narrowing.
 */
/**
 * The other side of that filter: every GRN the register DOES place at a desk.
 *
 * Its own value rather than a list of desks, because the desks are whatever
 * the uploaded register happens to name -- the one thing that can be said
 * without reading them is that the bucket for the ones it cannot place is not
 * among them. See NOT_IN_BPAD.
 */
const IN_BPAD = '__in_bpad__';

function pendingDeptFilter(dept, params) {
  if (!dept) return null;
  // No parameter to bind: the value is this file's own sentinel, not a desk
  // name off the request.
  if (dept === IN_BPAD) return `${PENDING_DEPT} <> '${NOT_IN_BPAD}'`;
  // The Pending GRNs at GRN Store card, which sends this from the Total GRNS
  // row -- mixed statuses -- so the pending half is asked for here. It is
  // what that card counts (summary.bpadMissing), and a valid GRN with no BPAD
  // row has reached accounts rather than being stuck at the store.
  if (dept === NOT_IN_BPAD) return `(${PENDING_DEPT} = '${NOT_IN_BPAD}' AND r.status = '${STATUS.PENDING}')`;
  params.push(dept);
  return `${PENDING_DEPT} = $${params.length}`;
}

/**
 * The Accounts Department's Cheque view, as the `view` query parameter spells it.
 */
const CHEQUE_VIEW = 'cheque';

/**
 * The rows endpoint's Cheque view: one row per cheque instead of one per GRN.
 *
 * A cheque pays a group of bills, and on this view the cheque is the thing
 * being read -- its number, date, payment document and account, and what it
 * pays in total. So the GRNs one cheque number covers are folded into a single
 * row carrying the sum of their PayableAmount as `chequeAmount`. Bills with no
 * cheque number are not a cheque and are left off.
 *
 * Two layers of filtering, deliberately apart:
 *
 *  - the cheque's own population (batch, status, branch) decides which bills
 *    make up a cheque and so what it adds up to;
 *  - the search box and the Status filter only decide which cheques are
 *    listed. A cheque is shown when ANY of its bills matches, and its amount is
 *    still the whole cheque -- searching one GRN number must not report the
 *    cheque as paying only that bill.
 *
 * The rest of the row (Division, Vendor, the CSD columns the Action and Status
 * cells read) is one representative bill's: the first matching bill in the
 * table's usual order. The Action column already acts on every bill the cheque
 * pays (see chequeGroup in ResultsTable.jsx), so which bill stands in for it
 * does not change what an action does.
 */
async function chequeRows(
  req,
  scope,
  {
    status,
    progress,
    action,
    // A Cheque Prepared card (clearanceFilter), which needs `filters` built
    // by withClearance.
    clearance,
    dept,
    deptJoin = '',
    supplyType,
    chequeNo,
    page = 1,
    pageSize = 50,
    all = false,
    withActionCounts = false,
    // The Ageing header, pressed (ageSortParam): the cheques in the order of
    // the Ageing each row shows -- its representative bill's, which is the
    // one the table reads -- rather than by the GRN report's serial number.
    sort = null,
    // The Status and Action clauses for the CSD steps switch as it stands --
    // see filtersFor. As they have always been, unless said.
    filters = FILTERS_ON,
  },
) {
  const params = [];
  const baseWhere = whereFrom([
    batchFilter(scope, params),
    statusFilter(status, params),
    chequeFilter(chequeNo, params),
    BRANCH_SCOPE,
    ...branchClauses(req, params),
    `COALESCE(a.cheque_no, '') <> ''`,
  ]);
  // Everything that decides whether a bill matches, bar the Action filter --
  // kept apart so the Action filter's own counts can be taken over it.
  const scopeHitClauses = [
    searchFilter(req.query.q, params),
    progressFilter(progress, filters.progress),
    clearanceFilter(clearance, filters),
    pendingDeptFilter(dept, params),
    supplyTypeFilter(supplyType, 'g.vendor_code'),
  ].filter(Boolean);
  const hitClauses = [...scopeHitClauses, actionFilter(action, filters.actions)].filter(Boolean);
  // COALESCE because an ILIKE over a null column is null, not false, and a
  // null would sort ahead of true when picking the representative bill.
  const hit = `COALESCE((${hitClauses.length > 0 ? hitClauses.join(' AND ') : 'TRUE'}), FALSE)`;
  const batchOrder = (alias) => (scope.all ? `${alias}.cv_batch_id, ` : '');

  // The count, the page of cheques and the Action counts below read the same
  // parameters and none reads another's answer, so they are sent together
  // rather than one after another -- the same queries, awaited at once.
  const countQuery = query(
    `SELECT COUNT(*)::int AS total FROM (
       SELECT a.cheque_no
       ${resultJoins(scope)} ${deptJoin} ${baseWhere}
       GROUP BY a.cheque_no
       HAVING BOOL_OR(${hit})
     ) t`,
    params,
  );

  // The sort's date, bound for this query alone -- see the rows endpoint.
  const rowParams = [...params];
  const lead = ageSortLead(sort, rowParams, (asOf) => accountsAgeingSql('z', asOf));

  // The vendor's Vendor Master details on the outer select, after the fold: it
  // is the representative bill's vendor, and asked here it is looked up once
  // per cheque listed rather than once per bill read.
  const rowsQuery = query(
    `SELECT z.*, ${vendorColumns('z.vendor_code')},
            ${chequeExemptSql('z.vendor_code', 'z.dpr_no_key', 'z.unit_key')} AS cheque_exempt,
            -- Every warehouse the cheque's bills came from, once each: one
            -- cheque can pay bills from several stores, and the Warehouse
            -- column on this view names them all rather than the one bill's.
            (SELECT STRING_AGG(DISTINCT w, ', ' ORDER BY w)
               FROM unnest(z.cv_warehouses) AS w
              WHERE COALESCE(w, '') <> '') AS cheque_warehouses
       FROM (
       SELECT q.*,
              SUM(q.payable_amount) OVER (PARTITION BY q.cheque_no) AS cheque_amount,
              (COUNT(*) OVER (PARTITION BY q.cheque_no))::int AS cheque_grn_count,
              ARRAY_AGG(q.warehouse) OVER (PARTITION BY q.cheque_no) AS cv_warehouses,
              ROW_NUMBER() OVER (
                PARTITION BY q.cheque_no
                ORDER BY q.cv_hit DESC, ${batchOrder('q')}q.sl_no NULLS LAST, q.cv_grn_id
              ) AS cv_rn
       FROM (
         ${ROW_COLUMNS},
         r.batch_id AS cv_batch_id,
         g.id AS cv_grn_id,
         ${hit} AS cv_hit
         ${resultJoins(scope)} ${PRIOR_REJECTION_JOIN} ${deptJoin}
         ${baseWhere}
       ) q
     ) z
     WHERE z.cv_rn = 1 AND z.cv_hit
     ORDER BY ${lead ? `${lead}, ` : ''}${batchOrder('z')}z.sl_no NULLS LAST, z.cv_grn_id
     ${all ? '' : `LIMIT $${rowParams.length + 1} OFFSET $${rowParams.length + 2}`}`,
    // `all` is the export: every cheque, unpaginated.
    all ? rowParams : [...rowParams, pageSize, (page - 1) * pageSize],
  );

  // How many cheques each Action value would list, with every other filter
  // as it stands -- the counts beside the Action dropdown's options. A cheque
  // counts under a value when any of its matching bills is there, which is
  // the same rule that lists it.
  let countedQuery = null;
  if (withActionCounts) {
    const scopeHit = scopeHitClauses.length > 0 ? scopeHitClauses.join(' AND ') : 'TRUE';
    countedQuery = query(
      `SELECT ${filters.actionKeys.map(
        (key) => `(COUNT(*) FILTER (WHERE t.${key.toLowerCase()}))::int AS ${key.toLowerCase()}`,
      ).join(', ')}
       FROM (
         SELECT ${filters.actionKeys.map(
           (key) => `BOOL_OR(COALESCE((${scopeHit} AND (${filters.actions[key]})), FALSE)) AS ${key.toLowerCase()}`,
         ).join(', ')}
         ${resultJoins(scope)} ${deptJoin} ${baseWhere}
         GROUP BY a.cheque_no
       ) t`,
      params,
    );
  }

  // All three together -- see countQuery above.
  const [{ rows: countRows }, { rows }, counted] = await Promise.all([countQuery, rowsQuery, countedQuery]);
  const total = countRows[0].total;
  const actionCounts = counted ? actionCountsFrom(counted.rows[0], filters.actionKeys) : undefined;

  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    ...(actionCounts ? { actionCounts } : {}),
    rows: rows.map((r) => ({
      ...mapRow(r),
      // Every PayableAmount the cheque pays, added up -- see above.
      chequeAmount: r.cheque_amount ?? null,
      chequeGrnCount: r.cheque_grn_count ?? 0,
      // The cheque's warehouses, comma-separated (see above), in place of the
      // representative bill's own -- so the table and the export read them
      // from the field every other layout uses.
      warehouse: r.cheque_warehouses ?? r.warehouse ?? null,
    })),
  };
}

/** GET /api/batches/:id/summary - counts and amounts per status, plus per CSD stage. */
resultsRouter.get(
  '/:id/summary',
  asyncHandler(async (req, res) => {
    // The upload in scope and the CSD steps switch, asked for together: neither
    // reads the other's answer.
    const [scope, steps] = await Promise.all([resolveScope(req.params.id), csdSteps()]);
    const filters = filtersFor(steps.hospital);

    const params = [];
    const where = whereFrom([
      batchFilter(scope, params),
      searchFilter(req.query.q, params),
      BRANCH_SCOPE,
      ...branchClauses(req, params),
    ]);

    /*
     * Every figure on this summary is its own query over the same scope, and
     * none of them reads another's answer -- so they are all sent at once and
     * awaited together further down, rather than one after another. The same
     * queries with the same parameters, so the same answers; the page just
     * waits for the slowest of them instead of for the sum.
     */
    const statusQuery = query(
      `SELECT r.status, COUNT(*)::int AS count, COALESCE(SUM(g.total_amount), 0) AS amount
       ${resultJoins(scope)}
       ${where}
       GROUP BY r.status`,
      params,
    );

    /*
     * How many of THIS upload's GRNs sit at each CSD stage.
     *
     * Scoped like every other card on the page -- same batch, same search -- so
     * the row of cards is describing one population throughout. That makes it a
     * different figure from the CSD screen's own cards, which count the whole
     * queue across every upload; a handover outlives the upload it came from,
     * and the queue is the right scope there.
     *
     * Amounts come from g.total_amount, as the status cards do, rather than the
     * dispatch's payable amount -- two cards side by side measuring value two
     * different ways would not add up.
     *
     * `cheques` is how many cheques those GRNs are spread across, counted the
     * same way summary.chequesPrepared below counts its own -- COUNT(DISTINCT)
     * over the cheque number, with the non-empty clause said on purpose rather
     * than left to DISTINCT skipping nulls. It is the figure the stage cards
     * lead with: a cheque pays a group of bills and is handed to CSD as one
     * thing, so how many cheques are sitting at a stage is the question, and
     * how many GRNs they cover is the supporting line under it.
     *
     * Unlike the GRN counts, the four cheque figures do not partition anything:
     * a cheque whose bills sit at two stages at once is counted at both, the
     * same way the Status column shows a row under every value that applies to
     * it. Do not add them up.
     */
    const csdParams = [];
    const csdWhere = whereFrom([
      batchFilter(scope, csdParams),
      searchFilter(req.query.q, csdParams),
      BRANCH_SCOPE,
      ...branchClauses(req, csdParams),
      'c.id IS NOT NULL',
    ]);

    const csdQuery = query(
      `SELECT c.stage,
              COUNT(*)::int AS count,
              COUNT(DISTINCT a.cheque_no) FILTER (WHERE COALESCE(a.cheque_no, '') <> '')::int AS cheques,
              COALESCE(SUM(g.total_amount), 0) AS amount
       ${resultJoins(scope)}
       ${csdWhere}
       GROUP BY c.stage`,
      csdParams,
    );

    /*
     * How many of this upload's GRNs the Status column would show each of its
     * values against -- the figures the `progress` cards read, and the counts
     * the Status dropdown puts beside its options. The Action dropdown's own
     * counts are taken inside the chosen card instead; see actionCounts on the
     * rows endpoint.
     *
     * FILTER aggregates rather than a GROUP BY, because these buckets overlap:
     * a cleared cheque on a GRN sitting at CSD counts under both, exactly as
     * the column shows both. A GROUP BY would have to pick one, and the counts
     * would then disagree with what selecting that option returns.
     *
     * Same scope and same clauses as the filter itself -- PROGRESS is the one
     * definition of each -- so the number beside an option is the number of
     * rows choosing it yields.
     */
    const progressParams = [];
    const progressWhere = whereFrom([
      batchFilter(scope, progressParams),
      searchFilter(req.query.q, progressParams),
      BRANCH_SCOPE,
      ...branchClauses(req, progressParams),
    ]);

    // From `filters` rather than PROGRESS itself, so that with the CSD steps
    // off the Accounts queue's count, amount and cheque figure are all of the
    // same widened queue -- see FILTERS_OFF.
    const progressQuery = query(
      `SELECT ${PROGRESS_KEYS.map(
        (key) =>
          `(COUNT(*) FILTER (WHERE ${filters.progress[key]}))::int AS ${key.toLowerCase()}_count,
           COALESCE(SUM(g.total_amount) FILTER (WHERE ${filters.progress[key]}), 0) AS ${key.toLowerCase()}_amount`,
      ).join(', ')},
       -- How many cheques the Accounts queue's GRNs are spread across, for its
       -- card: a cheque is handed back from CSD as one thing.
       (COUNT(DISTINCT a.cheque_no) FILTER (
          WHERE ${filters.progress.RETURNED_BY_CSD} AND COALESCE(a.cheque_no, '') <> ''
       ))::int AS accounts_queue_cheques,
       -- The same, for the ones Accounts has received and not yet forwarded
       -- on: the Accounts Received card beside it.
       (COUNT(DISTINCT a.cheque_no) FILTER (
          WHERE ${filters.progress.ACCOUNTS_RECEIVED} AND COALESCE(a.cheque_no, '') <> ''
       ))::int AS accounts_received_cheques
       ${resultJoins(scope)}
       ${progressWhere}`,
      progressParams,
    );

    /*
     * How many cheques those prepared GRNs are spread across.
     *
     * One cheque pays a group of GRNs -- that is the whole reason this screen
     * can select several by cheque number and act on them together -- so
     * "1,370 GRNs have a cheque prepared" says nothing about how many cheques
     * were actually written. The card carries both, and the two are usually a
     * long way apart: the biggest single cheque here covers twenty-five GRNs.
     *
     * COUNT(DISTINCT) over the cheque number, and the non-empty clause is
     * needed on top of CHEQUE_PREPARED rather than implied by it: a bill can
     * count as prepared on its payment document or cheque date alone, and
     * those rows have no cheque number to count. COUNT(DISTINCT) would skip
     * their nulls anyway -- the clause is here to say so on purpose rather
     * than by accident.
     *
     * Same batch, search and branch as everything else on the page, so it
     * describes the same population the card above it counts.
     */
    const chequeParams = [];
    const chequeWhere = whereFrom([
      batchFilter(scope, chequeParams),
      searchFilter(req.query.q, chequeParams),
      BRANCH_SCOPE,
      ...branchClauses(req, chequeParams),
      `(${PROGRESS.CHEQUE_PREPARED})`,
      `COALESCE(a.cheque_no, '') <> ''`,
    ]);

    const chequeQuery = query(
      `SELECT COUNT(DISTINCT a.cheque_no)::int AS cheques
       ${resultJoins(scope)}
       ${chequeWhere}`,
      chequeParams,
    );

    // All seven together -- see statusQuery above. Promise.all rather than
    // awaiting each in turn, so a failure in one is handled rather than left
    // as an unhandled rejection while another is being awaited.
    const [
      { rows },
      { rows: csdRows },
      { rows: progressRows },
      { rows: chequeRows },
      bpad,
      pendingDepts,
      chequeNotPreparedSupplyFigures,
    ] = await Promise.all([
      statusQuery,
      csdQuery,
      progressQuery,
      chequeQuery,
      bpadSummary(req, scope, req.query.q),
      pendingDepartments(req, scope),
      chequeNotPreparedSupply(req, scope),
    ]);

    const summary = {
      [STATUS.MATCHED]: { count: 0, amount: 0 },
      [STATUS.MATCHED_WITH_DIFF]: { count: 0, amount: 0 },
      [STATUS.PENDING]: { count: 0, amount: 0 },
      // The two matched statuses added together, which is what the Valid GRNs
      // card reads. The per-status buckets stay in the response: the counts are
      // cheap and the split is still worth having on hand.
      [VALID]: { count: 0, amount: 0 },
      total: { count: 0, amount: 0 },
    };

    for (const row of rows) {
      summary[row.status] = { count: row.count, amount: Number(row.amount) };
      if (VALID_MEMBERS.includes(row.status)) {
        summary[VALID].count += row.count;
        summary[VALID].amount += Number(row.amount);
      }
      summary.total.count += row.count;
      summary.total.amount += Number(row.amount);
    }

    const csd = Object.fromEntries(
      CSD_STAGES.map((st) => [st, { count: 0, cheques: 0, amount: 0 }]),
    );
    for (const row of csdRows) {
      if (csd[row.stage]) {
        csd[row.stage] = {
          count: row.count,
          cheques: row.cheques,
          amount: Number(row.amount),
        };
      }
    }
    summary.csd = csd;

    const p = progressRows[0] || {};
    summary.progress = Object.fromEntries(
      PROGRESS_KEYS.map((key) => [
        key,
        {
          count: p[`${key.toLowerCase()}_count`] ?? 0,
          amount: Number(p[`${key.toLowerCase()}_amount`] ?? 0),
        },
      ]),
    );
    // The Accounts Queue card's cheque figure -- its GRN count and amount are
    // summary.progress.RETURNED_BY_CSD above.
    summary.accountsQueueCheques = p.accounts_queue_cheques ?? 0;
    // And the Accounts Received card's -- summary.progress.ACCOUNTS_RECEIVED.
    summary.accountsReceivedCheques = p.accounts_received_cheques ?? 0;

    summary.chequesPrepared = chequeRows[0]?.cheques ?? 0;

    // The BPAD register's figures. Its own query over its own table -- see
    // bpadSummary -- scoped by the same search and branch clauses as
    // everything else on the page.
    summary.bpad = bpad;
    // Lifted to the top level because that is where the card reads its figure
    // from, by name (see countKey in the results screen's TABS). This is the
    // register's own entries -- what the card labelled BPAD is asking about,
    // and exactly the rows the BPAD tab lists. `bpad.count` above also counts
    // the rows written for the GRNs the register had no entry for; the page
    // tells whether a register is on file at all from `bpad.onFile`.
    summary.bpadRegister = summary.bpad.inRegister;
    // The Pending GRNs at GRN Store card: the pending GRNs the register has no
    // desk for -- the NOT_IN_BPAD bucket of the breakdown below, which is the
    // same test pressing the card filters the rows by (pendingDeptFilter).
    //
    // Not bpad.notInRegister, which it used to be. That counts the placeholder
    // rows a BPAD upload writes for the GRNs the register lacked, so a GRN
    // report uploaded without a register brought GRNs it never counted: they
    // were in neither this card nor Pending GRNs at BPAD, yet pressing this
    // card listed them. Taken from the breakdown, the card always equals its
    // rows, and it and the desks always add up to summary.PENDING.
    const atGrnStore = pendingDepts.find((d) => d.dept === NOT_IN_BPAD);
    summary.bpadMissing = { count: atGrnStore?.count ?? 0, amount: atGrnStore?.amount ?? 0 };
    // Where the pending ones are actually pending, which is the row of cards
    // under the Pending view. Sums to summary.PENDING.count -- see
    // pendingDepartments for why that matters and what the last bucket is.
    summary.pendingDepartments = pendingDepts;
    // The Cheque Not Prepared section's Stents / Regular cards. Sums to
    // summary.progress.CHEQUE_NOT_PREPARED -- see chequeNotPreparedSupply.
    summary.chequeNotPreparedSupply = chequeNotPreparedSupplyFigures;
    // Said only once the CSD steps are off: the Accounts queue above then counts
    // every GRN awaiting Received, and the cards read that off this.
    Object.assign(summary, stepsEcho(steps.hospital));

    res.json({ batchId: scope.id, name: scope.name, summary });
  }),
);

/**
 * GET /api/batches/:id/cheque-clearance?q=&location=&msme=&asOf=
 *
 * The Cheque Prepared section's three cards: of the GRNs with a cheque
 * prepared, how many the bank has cleared, how many are Uncleared and how many
 * are Stale -- each as `{ count, cheques, amount }`, the GRNs, the cheques they
 * are spread across (COUNT(DISTINCT) over the cheque number, as
 * summary.chequesPrepared counts) and their g.total_amount, the column every
 * card sums.
 *
 * Stale and Uncleared count to the "Ageing as of" date the page sends (`asOf`,
 * today when none), as the Status column and the rows endpoint's `clearance`
 * do -- the same clauses (withClearance), so a card's figure is the number of
 * rows pressing it lists. Same scope and narrowing as the summary's Cheque
 * Prepared figure heading the row: batch, search, branch, Location, MSME.
 * Never narrowed by the card chosen or the Action dropdown, as the summary's
 * cards are not.
 *
 * A request of its own rather than part of the summary: it hangs on that date,
 * which nothing in the summary does, and only the section shows it -- so the
 * summary is not read again whenever the date moves.
 */
resultsRouter.get(
  '/:id/cheque-clearance',
  asyncHandler(async (req, res) => {
    const scope = await resolveScope(req.params.id);
    const clauses = withClearance(FILTERS_ON, clearanceAsOf(req)).clearance;

    const params = [];
    const where = whereFrom([
      batchFilter(scope, params),
      searchFilter(req.query.q, params),
      BRANCH_SCOPE,
      ...branchClauses(req, params),
      `(${PROGRESS.CHEQUE_PREPARED})`,
    ]);

    const { rows } = await query(
      `SELECT ${CLEARANCE_KEYS.map((key) => {
        const name = key.toLowerCase();
        return `(COUNT(*) FILTER (WHERE ${clauses[key]}))::int AS ${name}_count,
                (COUNT(DISTINCT a.cheque_no) FILTER (
                   WHERE (${clauses[key]}) AND COALESCE(a.cheque_no, '') <> ''
                ))::int AS ${name}_cheques,
                COALESCE(SUM(g.total_amount) FILTER (WHERE ${clauses[key]}), 0) AS ${name}_amount`;
      }).join(',\n')}
       ${resultJoins(scope)}
       ${where}`,
      params,
    );

    const figures = rows[0] || {};
    res.json({
      batchId: scope.id,
      clearance: Object.fromEntries(
        CLEARANCE_KEYS.map((key) => {
          const name = key.toLowerCase();
          return [
            key,
            {
              count: figures[`${name}_count`] ?? 0,
              cheques: figures[`${name}_cheques`] ?? 0,
              amount: Number(figures[`${name}_amount`] ?? 0),
            },
          ];
        }),
      ),
    });
  }),
);

/**
 * GET /api/batches/:id/results?status=&page=&pageSize=&sort=&dir=&asOf=
 *
 * `sort` (ageing, bpadAge, storeAge) with `dir=asc|desc` and `asOf` orders
 * the page of rows by that ageing column, to that date -- see ageSortParam and
 * RESULT_AGE_SQL. `asOf` is also the date the Cheque Prepared section's Stale
 * and Uncleared cards (`clearance`) count to (withClearance); today when it is
 * not sent.
 */
resultsRouter.get(
  '/:id/results',
  asyncHandler(async (req, res) => {
    // With the CSD steps switch, which decides what the Accounts queue is and
    // which Actions are offered -- see filtersFor -- and the "Ageing as of"
    // date the Stale and Uncleared cards count to (withClearance).
    const [scope, steps] = await Promise.all([resolveScope(req.params.id), csdSteps()]);
    const filters = withClearance(filtersFor(steps.hospital), clearanceAsOf(req));

    const status = req.query.status;
    if (status && !isKnownStatus(status)) {
      return res.status(400).json({ error: `Unknown status "${status}".` });
    }

    const progress = String(req.query.progress || '').toUpperCase();
    if (progress && !PROGRESS[progress]) {
      return res.status(400).json({ error: `Unknown status "${req.query.progress}".` });
    }

    // The Action filter -- where the row has got to -- narrowing on top of
    // `progress`, which is the card's. See ACTION_KEYS.
    const action = String(req.query.action || '').toUpperCase();
    if (action && !ACTION_SET.has(action)) {
      return res.status(400).json({ error: `Unknown action "${req.query.action}".` });
    }

    // The Cheque Prepared section's cards -- Cheque Cleared, Uncleared, Stale
    // -- narrowing on top of `progress`, with the Action filter on top of
    // both. See CLEARANCE_KEYS.
    const clearance = clearanceParam(req);

    // The Cheque Not Prepared section's Stents / Regular cards: the vendor's
    // Supply Type off the Vendor Master. Refused when unknown, so a typo cannot
    // quietly list every row. See supplyTypeFilter.
    const supplyType = supplyTypeParam(req);
    if (supplyType && !SUPPLY_TYPE_CHOICES.has(supplyType)) {
      return res.status(400).json({ error: `Unknown supply type "${req.query.supplyType}".` });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize) || 50));

    // Which BPAD desk the rows are narrowed to, set by the cards under the
    // Pending view. The join it reads from is carried only while it is asked
    // for -- see PENDING_DEPT_JOIN.
    const dept = String(req.query.dept || '');
    const deptJoin = dept ? PENDING_DEPT_JOIN : '';

    // One cheque's bills, all of them, wherever they fall in the table. The
    // Action column asks for this before it acts, so that sending a GRN to CSD
    // sends the whole cheque rather than the one bill that happened to be on
    // screen -- see chequeGroup in ResultsTable.jsx. Every other filter still
    // applies on top of it, branch scope included, so it can never reach a row
    // the account is not allowed to see.
    const chequeNo = String(req.query.chequeNo || '').trim();

    // The Action dropdown's counts, when the view asking shows that dropdown
    // (`actionCounts=1`). Never for the Action column's own cheque lookup
    // (`chequeNo`), which only wants the rows.
    const withActionCounts = String(req.query.actionCounts || '') === '1' && !chequeNo;

    const chequeView = String(req.query.view || '').toLowerCase() === CHEQUE_VIEW;
    // An ageing column's header, pressed -- see ageSortParam. Accounts' Ageing
    // on either view; on GRN rows also the GRN Store's Age, and Pending GRNs
    // at BPAD's, which reads the register row only a `dept` brings.
    const sort = ageSortParam(
      req,
      chequeView ? ['ageing'] : ['ageing', 'storeAge', ...(deptJoin ? ['bpadAge'] : [])],
    );

    // The Accounts Department's Cheque view: one row per cheque rather than per GRN.
    if (chequeView) {
      const cheques = await chequeRows(req, scope, {
        status,
        progress,
        action,
        clearance,
        dept,
        deptJoin,
        supplyType,
        chequeNo,
        page,
        pageSize,
        withActionCounts,
        sort,
        filters,
      });
      return res.json({ ...cheques, ...stepsEcho(steps.hospital) });
    }

    const params = [];
    // Every filter bar the Action one, which is added on top below -- kept
    // apart so the Action dropdown's counts can be taken over the rest.
    const scopeClauses = [
      batchFilter(scope, params),
      statusFilter(status, params),
      searchFilter(req.query.q, params),
      progressFilter(progress, filters.progressWhere),
      clearanceFilter(clearance, filters),
      pendingDeptFilter(dept, params),
      supplyTypeFilter(supplyType, 'g.vendor_code'),
      chequeFilter(chequeNo, params),
      BRANCH_SCOPE,
      ...branchClauses(req, params),
    ];
    const where = whereFrom([...scopeClauses, actionFilter(action, filters.actionsWhere)]);
    // The sort's date is bound for the page of rows alone -- the counts do not
    // read it, and a query handed a parameter it does not use is refused.
    const rowParams = [...params];
    const lead = ageSortLead(sort, rowParams, sort ? RESULT_AGE_SQL[sort.key] : null);

    // The count, the page of rows and the Action counts below read the same
    // parameters and none reads another's answer, so they are sent together
    // rather than one after another -- the same queries, awaited at once.
    const [{ rows: countRows }, { rows }, counted] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total ${resultJoins(scope)} ${deptJoin} ${where}`, params),
      query(
        `${rowSelect(scope, { bpad: Boolean(deptJoin), history: true })} ${deptJoin} ${where} ${rowOrder(scope, lead)}
         LIMIT $${rowParams.length + 1} OFFSET $${rowParams.length + 2}`,
        [...rowParams, pageSize, (page - 1) * pageSize],
      ),
      // How many rows each Action value would leave, with every other filter as
      // it stands -- so the number beside an option is what picking it shows,
      // inside whichever card is selected.
      withActionCounts
        ? query(
            `SELECT ${filters.actionKeys.map(
              (key) => `(COUNT(*) FILTER (WHERE ${filters.actions[key]}))::int AS ${key.toLowerCase()}`,
            ).join(', ')}
             ${resultJoins(scope)} ${deptJoin} ${whereFrom(scopeClauses)}`,
            params,
          )
        : null,
    ]);
    const total = countRows[0].total;
    const actionCounts = counted ? actionCountsFrom(counted.rows[0], filters.actionKeys) : undefined;

    return res.json({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      ...(actionCounts ? { actionCounts } : {}),
      rows: rows.map(mapRow),
      // Said only once the CSD steps are off, which is what tells the table to
      // offer Received on a GRN still at CSD.
      ...stepsEcho(steps.hospital),
    });
  }),
);

/**
 * GET /api/batches/:id/export?status=&q=&progress=&clearance=&asOf=&location=&dept=&supplyType=&notIntegrated=&accountsFrom=&section=
 *
 * Every row for a status, unpaginated, as JSON. The Excel and CSV files are
 * assembled in the browser (client/src/services/exporter.js), so this endpoint
 * only has to answer with data -- no workbook is ever built or buffered here.
 *
 * It takes the narrowing filters the cards on each view set -- `progress` for
 * the CSD stages and the cheque cards, `clearance` for the Cheque Prepared
 * section's Cheque Cleared / Uncleared / Stale (counted to `asOf`, the
 * "Ageing as of" date), `dept` for the Pending breakdown and the BPAD desks,
 * `supplyType` for the Cheque Not Prepared section's Stents / Regular,
 * `notIntegrated` and `accountsFrom` for the BPAD view's Not Integrated in
 * Accounts, `section` (with `dept`) for the GRNs the GRN age view measures --
 * because a section's workbook carries a sheet
 * per card and each sheet is that card's own rows. Filters left out narrow
 * nothing, which is the whole of a section's own sheet.
 */
resultsRouter.get(
  '/:id/export',
  asyncHandler(async (req, res) => {
    // With the CSD steps switch, so a sheet holds the rows its card counts and
    // the ageing sheet the stages its table shows -- see filtersFor.
    const [scope, steps] = await Promise.all([resolveScope(req.params.id), csdSteps()]);
    const filters = filtersFor(steps.hospital);

    const status = req.query.status;

    // The Turnaround tab is not a reconciliation bucket, so it exports its own
    // rows rather than a filtered slice of the results table -- the section's
    // GRNs, and the desk's, as the view measures them (turnaroundFilters).
    if (status === TURNAROUND) {
      const turnaroundParams = [];
      const { clauses, deptJoin } = turnaroundFilters(req, scope, ageSectionParam(req), turnaroundParams);
      const { rows: turnaroundRows } = await query(
        `${turnaroundSelect(scope, deptJoin)} ${whereFrom(clauses)} ${rowOrder(scope)}`,
        turnaroundParams,
      );
      const chain = turnaroundChain(steps.hospital);
      return res.json({
        batchId: scope.id,
        name: scope.name,
        status,
        rows: turnaroundRows.map((r) => mapTurnaroundRow(r, chain)),
        ...stepsEcho(steps.hospital),
      });
    }

    // Nor is BPAD: it is the register's own table, so it exports the whole of
    // what the tab shows rather than a filtered slice of the results -- the
    // register's own entries, as there (see BPAD_IN_REGISTER).
    if (status === BPAD) {
      const { rows: bpad } = await bpadRows(req, scope, { all: true });
      return res.json({ batchId: scope.id, name: scope.name, status, rows: bpad });
    }

    if (status && !isKnownStatus(status)) {
      return res.status(400).json({ error: `Unknown status "${status}".` });
    }

    const progress = String(req.query.progress || '').toUpperCase();
    if (progress && !PROGRESS[progress]) {
      return res.status(400).json({ error: `Unknown status "${req.query.progress}".` });
    }

    // The Stents / Regular card's sheet -- the same filter the rows endpoint
    // takes, refused the same way when unknown.
    const supplyType = supplyTypeParam(req);
    if (supplyType && !SUPPLY_TYPE_CHOICES.has(supplyType)) {
      return res.status(400).json({ error: `Unknown supply type "${req.query.supplyType}".` });
    }

    // The Cheque Cleared, Uncleared and Stale cards' sheets -- the same filter
    // the rows endpoint takes, Stale and Uncleared counted to the "Ageing as
    // of" date the export sends (`asOf`), as the cards are. See CLEARANCE_KEYS.
    const clearance = clearanceParam(req);
    const sheetFilters = withClearance(filters, clearanceAsOf(req));

    // Which BPAD desk the rows are narrowed to -- the same filter the rows
    // endpoint takes, for the same reason: the Pending view's breakdown cards
    // set it, and a workbook with a sheet per card has to be able to ask for
    // one desk's rows the way the card asks for them. The join it reads from
    // is carried only while it is asked for -- see PENDING_DEPT_JOIN.
    const dept = String(req.query.dept || '');
    const deptJoin = dept ? PENDING_DEPT_JOIN : '';

    // The Cheque view's sheet: one row per cheque, the same rows the table
    // shows on that view -- see chequeRows.
    if (String(req.query.view || '').toLowerCase() === CHEQUE_VIEW) {
      const { rows: cheques } = await chequeRows(req, scope, {
        status,
        progress,
        clearance,
        dept,
        deptJoin,
        supplyType,
        all: true,
        filters: sheetFilters,
      });
      return res.json({
        batchId: scope.id,
        name: scope.name,
        status: status || null,
        rows: cheques,
        ...stepsEcho(steps.hospital),
      });
    }

    const params = [];
    const where = whereFrom([
      batchFilter(scope, params),
      statusFilter(status, params),
      searchFilter(req.query.q, params),
      progressFilter(progress, sheetFilters.progressWhere),
      clearanceFilter(clearance, sheetFilters),
      pendingDeptFilter(dept, params),
      supplyTypeFilter(supplyType, 'g.vendor_code'),
      BRANCH_SCOPE,
      ...branchClauses(req, params),
    ]);

    const { rows } = await query(
      `${rowSelect(scope, { bpad: Boolean(deptJoin) })} ${deptJoin} ${where} ${rowOrder(scope)}`,
      params,
    );

    return res.json({
      batchId: scope.id,
      name: scope.name,
      status: status || null,
      rows: rows.map(mapRow),
      ...stepsEcho(steps.hospital),
    });
  }),
);

/* ==========================================================================
   BPAD: the register of bills pending at the accounts department.

   The register's own rows for the GRNs the upload is about -- matched on the
   vendor code and the GRN number together, while the workbook is read (see
   readBpadReport and grnMatchKeys).

   The table also holds a row for every GRN the register had no entry for,
   carrying only what the GRN report knows and flagged in_register false (see
   bpadRowsForGrns). Those are not in BPAD: they are the GRNs still at the GRN
   store, which the Pending GRNs at GRN Store card on the Total GRNS row counts
   and lists. So nothing on this tab shows them -- not its rows, its pager, its
   desk cards or its sheet in the export. See BPAD_IN_REGISTER.

   So by the time anything here runs the several hundred thousand register rows
   are already the few thousand worth showing, and this tab is a plain read of
   them rather than a reconciliation of anything.
   ========================================================================== */

/**
 * The GRN row a BPAD record was matched to, for its Location.
 *
 * The register writes its own Location as a short site code ("HTC", "MLK").
 * The configuration screen can record that code (branch_configs.bpad_location),
 * but it is optional and only the upload reads it -- to keep another branch's
 * row out of the register rows stored for a GRN (grnMatchKeys in
 * routes/batches.js). Branch scope is still held under the GRN report's longer
 * Location string, so the branch a BPAD row belongs to is resolved through the
 * GRN row it matched, which is the same column every other screen resolves a
 * branch from, and a person confined to one branch sees the same set of GRNs
 * on this tab as on the others.
 *
 * Matched on the GRN -- its number and the Location key the row was stored
 * with (unit_key: the GRN it was matched to when the register was uploaded).
 * The vendor code was already required for the row to be stored at all, so
 * adding it here would narrow nothing.
 *
 * A LEFT JOIN to one row per GRN, newest upload first, so it can neither
 * multiply a record nor drop one whose GRN report has since been deleted.
 *
 * Worked out once for the whole table rather than looked up per register row.
 * It used to be a LATERAL ... LIMIT 1 per row -- the same newest row, but
 * twenty thousand index searches and small sorts on every query this tab runs,
 * about 90 ms each time against about 30 ms for this (checked to give every row
 * the identical Location). Grouped byte by byte (COLLATE "C") for the reason
 * DEDUPED_RESULTS is: the same groups, sorted faster.
 */
const BPAD_GRN_JOIN = `
  LEFT JOIN (
    SELECT DISTINCT ON (gg.dpr_no_key COLLATE "C", gg.unit_key COLLATE "C") gg.dpr_no_key, gg.unit_key, gg.location
    FROM grn_transactions gg
    ORDER BY gg.dpr_no_key COLLATE "C", gg.unit_key COLLATE "C", gg.batch_id DESC, gg.id DESC
  ) g ON g.dpr_no_key = b.grn_no_key AND g.unit_key = b.unit_key`;

/**
 * The same two branch narrowings every other query on this router carries --
 * the account's own grant and the Location dropdown -- resolved off the
 * matched GRN row's Location.
 *
 * The DivisionCode half is written as a typed NULL rather than left out: these
 * builders take both spellings, and a BPAD row has no ageing entry to read a
 * DivisionCode from, so that half of the either/or simply never fires. The
 * cast is what stops Postgres having to guess a type for a bare NULL.
 */
const BPAD_BRANCH_COLUMNS = { divisionCode: 'CAST(NULL AS text)', location: 'g.location' };
const BPAD_BRANCH_SCOPE = branchScope(BPAD_BRANCH_COLUMNS);
const BPAD_LOCATION_FILTER = branchPick(BPAD_BRANCH_COLUMNS);
const BPAD_BRANCH_DIVISION_CODE = branchDivisionCode(BPAD_BRANCH_COLUMNS);

/** As branchClauses, MSME dropdown included, read off the register row's vendor. */
function bpadBranchClauses(req, params) {
  return [
    BPAD_LOCATION_FILTER(branchFor(req.user), params),
    BPAD_LOCATION_FILTER(req.query.location, params),
    msmeFilter(req.query.msme, 'b.vendor_code'),
  ];
}

/**
 * What the search box looks in on this tab: the two columns the row was
 * matched by, plus the three a bill is chased by. Deliberately not the same
 * list as SEARCH_COLUMNS above -- there is no ageing side here to search, and
 * a cheque number the register does not carry.
 */
const BPAD_SEARCH_COLUMNS = [
  'b.grn_no',
  'b.vendor_code',
  'b.vendor_name',
  'b.inv_no',
  'b.po_number',
  'b.pending_with_user',
];

function bpadSearchFilter(term, params) {
  const trimmed = String(term || '').trim();
  if (!trimmed) return null;
  params.push(`%${trimmed.replace(/[\\%_]/g, '\\$&')}%`);
  const n = params.length;
  return `(${BPAD_SEARCH_COLUMNS.map((col) => `${col} ILIKE $${n}`).join(' OR ')})`;
}

/**
 * The Pending With Dept. dropdown, as SQL.
 *
 * An exact match rather than a search over the column: the options offered are
 * the values the column actually holds (see bpadDepartments), so what arrives
 * is a whole value rather than a fragment, and picking "STORES" must not also
 * drag in a department that merely contains the word.
 *
 * Case-folded all the same, through deskKey -- the same folding the desk list
 * is grouped by, so "ACCOUNTS" and "Accounts" are one option and one card, and
 * picking it shows every row that card counted.
 */
function bpadDeptFilter(value, params) {
  const wanted = String(value ?? '').trim();
  if (!wanted) return null;
  params.push(wanted);
  return `COALESCE(${deskKey('b.pending_with_dept')}, '') = upper($${params.length})`;
}

/**
 * The register's own entries: every row the BPAD tab shows, as SQL.
 *
 * The rows a BPAD upload writes for the GRNs the register had no entry for
 * (in_register false, see bpadRowsForGrns in routes/batches.js) are left out.
 * Those GRNs are not in BPAD -- they are still at the GRN store, and the
 * Pending GRNs at GRN Store card on the Total GRNS row is where they are
 * counted and listed. Shown here as well, they were rows of a register they
 * are not in, and the tab's pager counted more than the BPAD card beside it.
 *
 * Always applied, not a filter the request can switch: the tab used to take a
 * `register` parameter to narrow to one side or the other, and neither side
 * is a question this tab asks any more.
 */
const BPAD_IN_REGISTER = 'b.in_register';

/*
 * Not Integrated in Accounts: the bills the register says Accounts has
 * received that the Vendor Ageing report -- the Accounts system's own list --
 * has no GRN for. BPAD has handed them over; the Accounts system has not
 * picked them up.
 *
 * The desk is matched the way the results screen's Accounts desk card matches
 * it (isAccountsDept in client/src/services/resultsViews.js): the word at the
 * start of Pending With Dept., any case, with no letter after it -- so this
 * card is always a share of that one. The ageing side is matched the way the
 * reconciliation matches it: GRN_NO with its branch code split off
 * (grn_number_key) against the register's GRN No folded through the same
 * normKey. Any upload's ageing rows count, because the question is whether
 * the GRN reached the Accounts system at all, not which month it arrived in.
 *
 * The two tests take their columns, because the Pending GRNs at BPAD rows ask
 * the same question of their own register row (see PENDING_BPAD_COLUMNS) --
 * their Remarks column says Not Integrated for exactly the bills this card
 * counts. Function declarations, so that constant can call them from further
 * up the file.
 *
 * "Has no GRN for it" is asked of the GRN's own number and Location: an ageing
 * row of that number counts when it may be this GRN's by the rule the upload
 * pairs by (ageingIsGrnsSql in services/ingest.js) -- so HITECH City's
 * HC1GBMW0000780 does not make Secunderabad's GBMW0000780 read as integrated.
 * `location` is the GRN's Location; on the BPAD tab that is the GRN row the
 * register row was matched to (BPAD_GRN_JOIN), null where that GRN is no
 * longer on file -- and there any row of the number counts, as before.
 */
function atAccountsSql(deptColumn) {
  return `${deptColumn} ~* '^\\s*accounts(?![a-z])'`;
}
function notInAgeingSql({ grnNumber, unitKey, location }) {
  return `NOT EXISTS (
    SELECT 1 FROM vendor_ageing na
     WHERE na.grn_number_key = ${grnNumber}
       AND ${ageingIsGrnsSql({ divisionCode: 'na.division_code', grnNumber, unitKey, location })}
  )`;
}
const BPAD_AT_ACCOUNTS = atAccountsSql('b.pending_with_dept');
const BPAD_NOT_IN_AGEING = notInAgeingSql({ grnNumber: 'b.grn_no_key', unitKey: 'b.unit_key', location: 'g.location' });

/** Whether the request asks for the Not Integrated rows only (`notIntegrated=1`). */
function notIntegratedParam(req) {
  return String(req.query.notIntegrated ?? '').trim() === '1';
}

/** The `accountsFrom` query parameter as sent, trimmed, or '' for none. */
function accountsFromValue(req) {
  return String(req.query.accountsFrom ?? '').trim();
}

/**
 * Whether `value` is a real calendar day, `yyyy-MM-dd`, that Postgres will
 * take as a DATE: round-tripped through Date to catch a 31st of February (the
 * same check asIso makes in services/normalize.js), and year 0000 refused,
 * which Date accepts and Postgres does not.
 */
function isIsoDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * The Accounts Received Date the Not Integrated card's rows count from, as
 * `yyyy-MM-dd`, or '' for every date.
 *
 * Refused when it is not a real calendar day rather than ignored, the way an
 * unknown supply type is: ignoring it would quietly widen the card's rows to
 * every date, and passing it on would have Postgres reject it with a 500.
 * Only ever read while those rows are asked for (see bpadRows), so a bad date
 * can never cost the rest of the register its table or its export.
 */
function accountsFromParam(req) {
  const value = accountsFromValue(req);
  if (!value) return '';
  if (!isIsoDay(value)) {
    const err = new Error(`Unknown Accounts received date "${value}".`);
    err.status = 400;
    throw err;
  }
  return value;
}

/**
 * The Not Integrated rows as SQL, or null when they were not asked for.
 *
 * `from` narrows them to the bills Accounts received on or after that day --
 * the date picker beside the card. No upper bound: "from that date to the
 * latest" is every received date since. It narrows this card's rows only, not
 * the tab, so a bill at a desk with no Accounts Received Date at all (every
 * one at STORES) is not dropped from the rest of the register by it.
 */
function bpadNotIntegratedFilter(on, from, params) {
  if (!on) return null;
  const clauses = [BPAD_AT_ACCOUNTS, BPAD_NOT_IN_AGEING];
  if (from) {
    params.push(from);
    clauses.push(`b.accounts_received_date >= $${params.length}`);
  }
  return `(${clauses.join(' AND ')})`;
}

/**
 * The relation the BPAD queries read from -- the table, plainly.
 *
 * This used to fold the table down to one row per GRN with a DISTINCT ON for
 * the combined view, the way DEDUPED_RESULTS still does for the reconciliation
 * one. It no longer has to: an upload replaces the rows for the GRNs it is
 * about instead of stacking a fresh generation on top of them (see
 * clearBpadRecordsFor in services/ingest.js), so the table already holds one
 * generation per GRN and there is nothing left to fold away.
 *
 * Removed rather than kept as a harmless safety net, because it was not a
 * harmless one. DISTINCT ON (grn_no_key) also collapsed the register's own
 * repeats of a GRN across a split invoice -- rows the tab means to show, and
 * which every per-upload view did show -- so the combined view was quietly the
 * only place they went missing.
 */
const BPAD_JOINS = `
  FROM bpad_records b
  ${BPAD_GRN_JOIN}
`;

/**
 * Ageing: days from the GRN date to the date the bill reached the desk it is
 * pending with, for the desks that date is known for.
 *
 * - ACCOUNTS  -- to Accounts Received Date
 * - STORES    -- to today; the bill has not left the stores, so it has no
 *                received date anywhere and is still ageing
 * - every other desk (AUDIT, CIVIL DEPARTMENT, PURCHASE DEPARTMENT, ...)
 *                -- to BPAD Received Date
 *
 * A date missing on either end is null. Worked out on read
 * rather than stored, so the STORES figure is true on the day it is looked at.
 * CURRENT_DATE is in the database's timezone, the same local day ::date casts
 * use elsewhere in this file.
 *
 * This is the API's answer, as of today. The BPAD tab and its Excel sheet
 * work the same rule out in the browser instead (bpadAgeDays in
 * client/src/services/ageing.js), so STORES can count to the "Age as of" date
 * the reader picks; keep the desks in step.
 */
const BPAD_REGISTER_AGE_COLUMNS = {
  dept: 'b.pending_with_dept',
  accountsReceived: 'b.accounts_received_date',
  bpadReceived: 'b.bpad_received_date',
  grnDate: 'b.grn_date',
};
const BPAD_AGEING_SQL = bpadAgeingSql(BPAD_REGISTER_AGE_COLUMNS, 'CURRENT_DATE');

/**
 * The BPAD tab's sortable age columns, by the name the client asks for each
 * under, as SQL off the register row -- `asOf` the bound date:
 *
 *  - bpadAge:          Age from GRN Date, by the desk rule above (bpadAgeDays);
 *  - notIntegratedAge: the Not Integrated in Accounts card's Ageing, shown in
 *                      its place while that card is pressed -- Accounts
 *                      Received Date to `asOf` (notIntegratedAgeDays).
 */
const BPAD_AGE_SQL = {
  bpadAge: (asOf) => bpadAgeingSql(BPAD_REGISTER_AGE_COLUMNS, asOf),
  notIntegratedAge: (asOf) => `(${asOf} - b.accounts_received_date)`,
};

const BPAD_COLUMNS_SQL = `
  SELECT b.id,
         b.sl_no, b.location, b.warehouse,
         b.vendor_code, b.vendor_name,
         b.inv_no, b.inv_date,
         b.grn_no, b.grn_date, b.grn_amount,
         b.po_number, b.po_date,
         b.pending_with_dept, b.bpad_received_date, b.accounts_received_date,
         b.pending_with_user, b.pend_reason,
         ${BPAD_AGEING_SQL} AS ageing,
         ${BPAD_BRANCH_DIVISION_CODE} AS branch_division_code,
         ${vendorColumns('b.vendor_code')}
`;

/**
 * Narrow the BPAD tab to one upload, or null for every upload.
 *
 * Not `b.batch_id = $n`, though it reads as though it ought to be. A BPAD row
 * is one generation per GRN rather than one per upload -- a re-uploaded
 * register replaces the rows for the GRNs it covers, see clearBpadRecordsFor
 * in services/ingest.js -- so a row's batch_id records which upload last spoke
 * about that GRN, not which upload the row belongs to. Filtering on it would
 * empty this tab for every batch but the most recent, including the batch
 * whose GRN report the rows were matched against in the first place.
 *
 * What the tab means by "this upload" is that upload's GRNs, so that is what
 * it asks for: the rows for the GRNs whose stored row this upload brought. A
 * GRN row is replaced by the next report that carries it, the same way (see
 * saveBatch in services/ingest.js), so an upload whose GRNs have all come
 * round again since has none left and shows nothing -- the same answer the
 * results views give for it (batchFilter). Where the upload carried no GRN
 * report at all -- a register uploaded on its own, which is ordinary -- every
 * row, because there is no report here to take the question from. Which is the
 * same either/or grnMatchKeys applies in routes/batches.js when it decides
 * which GRNs to keep the register's rows for, and it has to be: a row kept
 * under one rule and hidden under the other would be stored and then never
 * shown.
 *
 * Only the API offers one upload at a time; the screens always ask for all.
 *
 * The first half reads grn_transactions by (batch_id, dpr_no_key), which is
 * idx_grn_batch_key exactly, and then the Location the row was matched under.
 */
function bpadBatchFilter(scope, params) {
  if (scope.all) return null;
  params.push(scope.id);
  const batch = `$${params.length}`;
  return `(
    EXISTS (
      SELECT 1 FROM grn_transactions bg
      WHERE bg.batch_id = ${batch} AND bg.dpr_no_key = b.grn_no_key AND bg.unit_key = b.unit_key
    )
    OR EXISTS (SELECT 1 FROM upload_batches ub WHERE ub.id = ${batch} AND ub.grn_file_name IS NULL)
  )`;
}

/**
 * The register's rows in its own Sl.No order.
 *
 * The GRNs the register had no entry for used to lead, ahead of it -- they
 * carry no Sl.No to sort by. They are no longer on this tab at all (see
 * BPAD_IN_REGISTER), so the register's order is the whole of it.
 *
 * Sl.No is the register's own and restarts per upload, so more than one batch
 * in scope groups by batch first -- same as rowOrder.
 */
function bpadOrder(scope, lead = '') {
  const keys = scope.all ? 'b.batch_id, b.sl_no NULLS LAST, b.id' : 'b.sl_no NULLS LAST, b.id';
  return `ORDER BY ${lead ? `${lead}, ` : ''}${keys}`;
}

function mapBpadRow(r) {
  return {
    // The register repeats a GRN across a split invoice, so the GRN number is
    // not a key on this tab the way it is on the others -- the row's own id is.
    id: r.id,
    slNo: r.sl_no,
    // The register's own site code ("HTC"), as it wrote it -- not the branch.
    // The GRN report's longer Location string is what the configuration screen
    // holds branches under, and it is what BPAD_GRN_JOIN above filters on;
    // branchDivisionCode below is that lookup's answer, and the column the tab
    // actually shows as Division.
    location: r.location,
    branchDivisionCode: r.branch_division_code ?? null,
    warehouse: r.warehouse,
    vendorCode: r.vendor_code,
    vendorName: r.vendor_name,
    // The vendor's MSME No, MSME Status, Inter and Supply Type -- see
    // services/vendorMsme.js. The register's vendor codes are HIS's, the same
    // as the GRN report's.
    ...vendorFields(r),
    invNo: r.inv_no,
    invDate: r.inv_date,
    grnNo: r.grn_no,
    grnDate: r.grn_date,
    grnAmount: r.grn_amount,
    poNumber: r.po_number,
    poDate: r.po_date,
    pendingWithDept: r.pending_with_dept,
    // The two dates the register exists to report. Null on a bill that has not
    // reached that desk, which is the answer rather than missing data.
    bpadReceivedDate: r.bpad_received_date,
    accountsReceivedDate: r.accounts_received_date,
    pendingWithUser: r.pending_with_user,
    pendReason: r.pend_reason,
    // Days from GRN date, per desk -- see BPAD_AGEING_SQL. Null where it does
    // not apply.
    ageing: r.ageing ?? null,
  };
}

/**
 * How many BPAD records are in scope, and what they come to.
 *
 * Its own small query rather than a bucket of the summary's main one: the
 * register is a different table with a different population, and folding it
 * into a GROUP BY over reconciliation_results would have it counted against
 * statuses it has none of.
 *
 * Only the summary asks. The BPAD tab counts its own rows (see bpadRows), and
 * this reports the register's whole coverage of the upload, the same way the
 * other cards ignore the Status dropdown standing beside them.
 */
async function bpadSummary(req, scope, search) {
  const params = [];
  // The search box narrows the figures below but not `onFile`, so it is a
  // FILTER on each of them rather than a clause of the WHERE.
  const where = whereFrom([
    bpadBatchFilter(scope, params),
    BPAD_BRANCH_SCOPE,
    ...bpadBranchClauses(req, params),
  ]);
  const matches = bpadSearchFilter(search, params) ?? 'TRUE';
  const { rows } = await query(
    `SELECT (COUNT(*) FILTER (WHERE ${matches}))::int AS count,
            COALESCE(SUM(b.grn_amount) FILTER (WHERE ${matches}), 0) AS amount,
            (COUNT(*) FILTER (WHERE ${matches} AND NOT b.in_register))::int AS missing,
            (COUNT(*) FILTER (WHERE ${matches} AND b.in_register))::int AS in_register_count,
            COALESCE(SUM(b.grn_amount) FILTER (WHERE ${matches} AND b.in_register), 0) AS in_register_amount,
            COUNT(*)::int AS on_file
     ${BPAD_JOINS}
     ${where}`,
    params,
  );
  return {
    /*
     * Every row stored for the GRNs in scope that the search matches: the
     * register's own entries and the rows written for the GRNs it had no entry
     * for, together. Not what the BPAD tab shows -- that is `inRegister` below
     * (see BPAD_IN_REGISTER).
     */
    count: rows[0]?.count ?? 0,
    amount: Number(rows[0]?.amount ?? 0),
    /*
     * The same, whatever the search box says: what the results page reads to
     * tell whether a register has been uploaded for these GRNs at all. An
     * upload writes a row for every GRN in scope, so it is above zero once one
     * has, even a register that turned out to know none of them.
     *
     * Not `count`, which follows the search. The register and the GRN report
     * are searched by their own columns (BPAD_SEARCH_COLUMNS, SEARCH_COLUMNS),
     * so a search can match pending GRNs and no register row -- and read off
     * `count`, typing it would turn Pending GRNs at BPAD back into plain
     * Pending GRNs mid-word, its BPAD columns and GRN Store split with it.
     */
    onFile: rows[0]?.on_file ?? 0,
    /*
     * The register's own entries alone -- `count` less the GRNs it had no entry
     * for, with the value to match.
     *
     * This is what the BPAD card reports and exactly the rows the BPAD tab
     * lists, and it is the figure that answers the label on the card: "how
     * many records are in the BPAD register" is a question about the register,
     * not about how many GRNs were lined up against it. The amount is filtered
     * the same way for the same reason -- a card counting 3,392 records while
     * summing 3,402 rows' worth of value would be two different populations in
     * one card.
     */
    inRegister: {
      count: rows[0]?.in_register_count ?? 0,
      amount: Number(rows[0]?.in_register_amount ?? 0),
    },
    /*
     * The other side of it: the GRNs the register had no entry for. Nothing on
     * screen reads it -- the Pending GRNs at GRN Store card counts from the
     * Pending breakdown instead (see bpadMissing in the summary route), and the
     * BPAD tab does not show these rows at all.
     */
    notInRegister: {
      count: rows[0]?.missing ?? 0,
      amount: Number(rows[0]?.amount ?? 0) - Number(rows[0]?.in_register_amount ?? 0),
    },
  };
}

/**
 * The values the Pending With Dept. column actually holds, for the dropdown.
 *
 * Built from the rows rather than from a fixed list, because the departments a
 * bill can be sitting at are the register's business and not this system's --
 * a new desk appears in the dropdown the upload after it appears in the file,
 * with no edit here.
 *
 * Scoped by the batch and the branch, and deliberately not by the search box
 * or by the department already chosen. A list that collapsed to the one value
 * already picked could never be used to pick a second, and one that reshuffled
 * itself as a search was typed would move the option under the pointer.
 *
 * Blank is left out: an option reading "(none)" names no desk to narrow to.
 * The GRNs the register had no entry for carry no department either, and are
 * left out on their own account as well -- they are not on this tab at all
 * (see BPAD_IN_REGISTER).
 */
async function bpadDepartments(req, scope) {
  const params = [];
  const where = whereFrom([
    bpadBatchFilter(scope, params),
    BPAD_IN_REGISTER,
    BPAD_BRANCH_SCOPE,
    ...bpadBranchClauses(req, params),
    `COALESCE(${deskKey('b.pending_with_dept')}, '') <> ''`,
  ]);
  // Grouped by deskKey, not the raw text -- see there -- so each desk is one
  // option and one card however many spellings of it the register holds.
  const { rows } = await query(
    `SELECT ${deskKey('b.pending_with_dept')} AS dept,
            COUNT(*)::int AS count,
            COALESCE(SUM(b.grn_amount), 0) AS amount
     ${BPAD_JOINS}
     ${where}
     GROUP BY 1
     ORDER BY 1`,
    params,
  );
  // The value as well as the count, because each of these is a card on the
  // results screen now as well as an option in the dropdown, and every other
  // card in that row carries both. From b.grn_amount, the same column the BPAD
  // card itself sums -- a card measuring value a different way from the card
  // beside it would not add up.
  return rows.map((r) => ({ dept: r.dept, count: r.count, amount: Number(r.amount) }));
}

/**
 * The Not Integrated in Accounts card's figure: how many of the register's
 * Accounts bills the Vendor Ageing report has no GRN for, counted from `from`
 * (see bpadNotIntegratedFilter).
 *
 * Follows the search box as well as the branch and MSME scope, unlike the desk
 * list above: that list is a dropdown's options, which must not reshuffle as a
 * search is typed, where this is a card whose number has to be the rows that
 * pressing it shows. Never narrowed by the desk or Not Integrated filters
 * themselves, so the card keeps its count whichever card is pressed.
 *
 * `grns` beside `count` because the register repeats a GRN across a split
 * invoice: the table lists rows, and the question asked of this card is how
 * many GRNs. The two are the same unless a GRN repeats.
 */
async function bpadNotIntegratedSummary(req, scope, from) {
  const params = [];
  const where = whereFrom([
    bpadBatchFilter(scope, params),
    bpadSearchFilter(req.query.q, params),
    bpadNotIntegratedFilter(true, from, params),
    BPAD_IN_REGISTER,
    BPAD_BRANCH_SCOPE,
    ...bpadBranchClauses(req, params),
  ]);
  const { rows } = await query(
    `SELECT COUNT(*)::int AS count,
            COUNT(DISTINCT (b.grn_no_key, b.unit_key))::int AS grns,
            COALESCE(SUM(b.grn_amount), 0) AS amount
     ${BPAD_JOINS}
     ${where}`,
    params,
  );
  return {
    count: rows[0]?.count ?? 0,
    grns: rows[0]?.grns ?? 0,
    amount: Number(rows[0]?.amount ?? 0),
    // Which date the figure was counted from, so the card can say so.
    accountsFrom: from || null,
  };
}

/**
 * Every BPAD row in scope, for the tab and for its sheet in the export -- the
 * register's own entries only (see BPAD_IN_REGISTER).
 *
 * `all` drops the pagination, which is what the export asks for.
 *
 * The department filter is read off the request like the search box is, so it
 * narrows whatever asks for these rows. In practice that is the tab only: the
 * export sends the search and the branch and nothing else, the same way it
 * leaves the other tabs' own dropdowns out of the workbook.
 *
 * The Not Integrated filter too -- the card's rows, from its date -- which the
 * export does send, for that card's own sheet.
 */
async function bpadRows(req, scope, { page, pageSize, all = false } = {}) {
  // The date is read only while the Not Integrated rows are asked for: it is
  // that card's, and the rest of the register must not depend on it.
  const notIntegrated = notIntegratedParam(req);
  const accountsFrom = notIntegrated ? accountsFromParam(req) : '';
  const params = [];
  const where = whereFrom([
    bpadBatchFilter(scope, params),
    bpadSearchFilter(req.query.q, params),
    bpadDeptFilter(req.query.dept, params),
    bpadNotIntegratedFilter(notIntegrated, accountsFrom, params),
    BPAD_IN_REGISTER,
    BPAD_BRANCH_SCOPE,
    ...bpadBranchClauses(req, params),
  ]);

  if (all) {
    const { rows } = await query(
      `${BPAD_COLUMNS_SQL} ${BPAD_JOINS} ${where} ${bpadOrder(scope)}`,
      params,
    );
    return { total: rows.length, rows: rows.map(mapBpadRow) };
  }

  // The tab's age header, pressed -- Age from GRN Date, or the Not Integrated
  // card's Ageing: the rows in that column's order, to the "Age as of" date the
  // page counts it to. The table only -- the export keeps the register's order.
  const sort = ageSortParam(req, Object.keys(BPAD_AGE_SQL));
  const rowParams = [...params];
  const lead = ageSortLead(sort, rowParams, (asOf) => BPAD_AGE_SQL[sort.key](asOf));

  // The count and the page of rows, sent together rather than one after the
  // other -- neither reads the other's answer.
  const [{ rows: countRows }, { rows }] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total ${BPAD_JOINS} ${where}`, params),
    query(
      `${BPAD_COLUMNS_SQL} ${BPAD_JOINS} ${where} ${bpadOrder(scope, lead)}
       LIMIT $${rowParams.length + 1} OFFSET $${rowParams.length + 2}`,
      [...rowParams, pageSize, (page - 1) * pageSize],
    ),
  ]);
  const total = countRows[0].total;

  return { total, rows: rows.map(mapBpadRow) };
}

/**
 * GET /api/batches/:id/bpad?page=&pageSize=&q=&location=&dept=&notIntegrated=&accountsFrom=&sort=&dir=&asOf=
 *
 * `sort=bpadAge` with `dir=asc|desc` and `asOf` orders the rows by Age from
 * GRN Date to that date, and `sort=notIntegratedAge` by the Not Integrated
 * card's Ageing, Accounts Received Date to that date -- see BPAD_AGE_SQL and
 * ageSortParam.
 *
 * The BPAD register's rows for the GRNs in scope. No status filter: every row
 * here is in the register because it matched a GRN, and the register's own
 * verdict on a bill is `pendingWithDept` rather than anything this system
 * decided -- which is what `dept` narrows the tab by. The GRNs the register
 * had no entry for are not rows here at all -- see BPAD_IN_REGISTER.
 *
 * `notIntegrated=1` narrows it to the Not Integrated in Accounts card's
 * rows, and `accountsFrom` is the date that card counts from. The date is read
 * whether or not the card is pressed, because the card's figure comes back
 * with every response (`notIntegrated` below).
 */
resultsRouter.get(
  '/:id/bpad',
  asyncHandler(async (req, res) => {
    const scope = await resolveScope(req.params.id);

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize) || 50));

    // The Not Integrated in Accounts card, from the date picked beside it.
    // Here rather than in the summary because only this view shows it, and
    // moving the date then re-counts one card rather than the whole page.
    //
    // A date it cannot count from costs the card its figure (null) and
    // nothing else: the register's rows and desks are answered as if no date
    // had been sent, the way they were before the card existed.
    const accountsFrom = accountsFromValue(req);

    // The rows with their count, the desks and the card: three independent
    // reads of the register, sent together rather than one after another.
    const [{ total, rows }, departments, notIntegrated] = await Promise.all([
      bpadRows(req, scope, { page, pageSize }),
      // Every department in scope, not only the ones on this page -- the
      // dropdown is built from it, and one rebuilt per page of rows would
      // offer a different set of choices as the reader paged through.
      bpadDepartments(req, scope),
      !accountsFrom || isIsoDay(accountsFrom) ? bpadNotIntegratedSummary(req, scope, accountsFrom) : null,
    ]);

    return res.json({
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      departments,
      notIntegrated,
      rows,
    });
  }),
);

/* ==========================================================================
   Turnaround: how many days a bill spends at each step.
   ========================================================================== */

/**
 * Which GRNs the GRN age view measures: the card pressed over it on the
 * results screen, as the `section` query parameter spells it -- Total GRNS
 * (ALL), BPAD, Accounts (VALID) or Pending. Accounts unless said, which is what
 * the Accounts Department's GRN age view asks for, having no cards to press.
 *
 * Refused (400) when it is none of the four, so a typo cannot quietly measure
 * some other set of GRNs.
 */
const AGE_SECTIONS = new Set([ALL_STATUSES, VALID, STATUS.PENDING, BPAD]);

function ageSectionParam(req) {
  const section = String(req.query.section ?? '').trim().toUpperCase();
  if (!section) return VALID;
  if (!AGE_SECTIONS.has(section)) {
    const err = new Error(`Unknown section "${req.query.section}".`);
    err.status = 400;
    throw err;
  }
  return section;
}

/**
 * A section's GRNs, as a clause over the turnaround joins -- or null for Total
 * GRNS, which narrows nothing.
 *
 * Accounts and Pending are told apart by the ageing row itself: a GRN has one
 * or it does not. That is the reconciliation's own split -- an upload sets a
 * result's status and its matched ageing row together, from the one verdict
 * (see services/ingest.js) -- so these are the GRNs the Accounts and Pending
 * cards count, and Accounts is exactly what this report measured before it
 * had cards. Not through statusFilter, which says the same thing in words the
 * planner cannot weigh: under the every-upload dedup (DEDUPED_RESULTS) a test
 * of r.status is a guess -- 747 of 74,748 rows for Accounts, where 70,243 is
 * true -- and believing it, the planner dropped the cache over the bank
 * statement lookup and ran it per row, 85 seconds against 2 (measured
 * 2026-11-10). The ageing row is a join it has real counts for. The two can
 * only disagree for a GRN whose ageing row went with a deleted upload, until
 * the next upload reconciles it again: it is measured with Pending then, which
 * is also where its empty dates belong.
 *
 * BPAD is the register's: the GRNs it has an entry of its own for
 * (in_register, as the BPAD tab lists -- see BPAD_IN_REGISTER), found by the
 * GRN's number and Location, as its register rows were stored against it. One
 * row per GRN, where the BPAD card counts the register's entries: a GRN the
 * register repeats across a split invoice is one row here and two there.
 */
function ageSectionFilter(section) {
  if (section === VALID) return 'a.id IS NOT NULL';
  if (section === STATUS.PENDING) return 'a.id IS NULL';
  if (section === BPAD) {
    return `EXISTS (
      SELECT 1 FROM bpad_records be
       WHERE be.grn_no_key = g.dpr_no_key AND be.unit_key = g.unit_key AND be.in_register
    )`;
  }
  return null;
}

/**
 * What every GRN age query is narrowed by, in order: the upload, the search,
 * the section's GRNs, the register's desk where one is asked for (`dept` --
 * IN_BPAD, which makes Pending the Pending GRNs at BPAD its card counts once a
 * register is on file; see pendingDeptFilter), and the branch scope and
 * pickers. `deptJoin` is the register row that desk is read off
 * (PENDING_DEPT_JOIN), carried only while one is asked for.
 */
function turnaroundFilters(req, scope, section, params) {
  const dept = String(req.query.dept || '');
  return {
    clauses: [
      batchFilter(scope, params),
      searchFilter(req.query.q, params),
      ageSectionFilter(section),
      pendingDeptFilter(dept, params),
      BRANCH_SCOPE,
      ...branchClauses(req, params),
    ],
    deptJoin: dept ? PENDING_DEPT_JOIN : '',
  };
}

/**
 * The CSD handover's four stamps, cast to plain dates.
 *
 * They are stored as timestamps -- the moment a button was pressed -- but the
 * turnaround report measures in whole days against the ageing report's DATE
 * columns, so they are reduced to the same shape here. `::date` resolves in the
 * database's own timezone, which is the local day the action happened on.
 */
const CSD_DATES = `
         c.id                          AS csd_id,
         c.sent_at::date               AS sent_to_csd,
         c.received_at::date           AS csd_received,
         c.approved_at::date           AS csd_approved,
         c.rejected_at::date           AS csd_rejected,
         c.moved_to_accounts_at::date  AS moved_to_accounts_date,
         c.accounts_received_at::date  AS accounts_received_date,
         c.forwarded_at::date          AS forwarded_action_date,
         c.stage                       AS csd_stage`;

/**
 * The CSD handover for a GRN, if it has been sent. LEFT, and on the GRN --
 * dpr_no_key and unit_key, unique together -- so it neither drops a row that
 * was never sent nor duplicates one that was.
 */
const CSD_JOIN = 'LEFT JOIN csd_dispatches c ON c.dpr_no_key = g.dpr_no_key AND c.unit_key = g.unit_key';

/*
 * A GRN with no ageing row -- Pending, or a BPAD GRN not yet in accounts --
 * reads its Bill No and Division where the results table reads them for such a
 * row: the GRN report's Bill No, and the branch code the configuration screen
 * resolves from its Location (branchDivisionCode, beside the ageing report's
 * own DivisionCode, as mapRow carries it). A GRN in accounts keeps the ageing
 * report's Bill No, as it always has. Its checkpoints are not filled in from
 * anywhere else -- see turnaroundJoins.
 */
const TURNAROUND_COLUMNS = `
  SELECT r.status,
         a.id AS ageing_id,
         g.dpr_no, g.bill_date, g.vendor_name, g.vendor_code, g.location,
         g.bill_amount, g.transport_amount, g.add_amount, g.ded_amount,
         a.division_code,
         ${BRANCH_DIVISION_CODE} AS branch_division_code,
         a.net_amt, a.adj_pur_return, a.adjusted_jv, a.tds_jv,
         ${PAYABLE_AMOUNT} AS payable_amount,
         a.grn_no,
         CASE WHEN a.id IS NULL THEN g.bill_no ELSE a.bill_no END AS bill_no,
         a.indent_date, a.po_date, a.security_date, a.grn_date,
         a.bill_to_audit, a.bill_handover_to_acc, a.chq_date,
         a.cheque_no, a.payment_doc_no,
         ${CHEQUE_COLUMNS},
         ${CSD_DATES},
         ${VENDOR_COLUMNS}
`;

const turnaroundSelect = (scope, deptJoin = '') => `
  ${TURNAROUND_COLUMNS}
  ${turnaroundJoins(scope, deptJoin)}
`;

/**
 * The turnaround joins, for the page of rows and for the statistics query: the
 * result, its GRN row, and the ageing row, CSD handover and bank statement the
 * dates are read off -- plus `deptJoin` where turnaroundFilters asks for it.
 *
 * LEFT to the ageing row. Which GRNs are measured is the section's to say (see
 * ageSectionFilter), and Total GRNS, BPAD and Pending all hold GRNs the ageing
 * report does not have yet. Those keep their row, with every date the ageing
 * report would have given -- PR to Cheque, and the Cheque Clearance matched on
 * its cheque -- empty, and their day counts with them. Nothing is filled in
 * from the GRN report or the register instead: one checkpoint read from two
 * files would be two definitions of it under one heading (see TURNAROUND_DATES
 * in routes/phResults.js). A GRN that repeats across payment rows is still one
 * row -- reconcile() already picked one ageing row per GRN.
 */
const turnaroundJoins = (scope, deptJoin = '') => `
  FROM ${resultsFrom(scope)} r
  JOIN grn_transactions g ON g.id = r.grn_transaction_id
  LEFT JOIN vendor_ageing a ON a.id = r.matched_ageing_id
  ${CSD_JOIN}
  ${CHEQUE_MATCH}
  ${deptJoin}
`;

/**
 * Field names here must match the `from`/`to` fields in services/turnaround.js
 * STAGES -- `gapsFor` reads them straight off this object. Note the capital `O`
 * in billHandOverToAcc, which follows the source column and the parser rather
 * than mapRow's spelling above.
 *
 * `chain` is the run the gaps are measured over -- see turnaroundChain.
 */
function mapTurnaroundRow(r, chain = HOSPITAL_CHAIN) {
  const row = {
    status: r.status,
    // The row the dates are stored on, so a correction knows what to write to.
    ageingId: r.ageing_id,
    // What the table keys a row by: a GRN is its number and its Location, and
    // two branches' GRNs of one number are two rows (see "What a GRN is known
    // by" in services/ingest.js).
    rowKey: `${r.dpr_no}|${r.location ?? ''}`,
    dprNo: r.dpr_no,
    grnNo: r.grn_no,
    billNo: r.bill_no,
    // The GRN report's own Bill Date -- not one of the seven checkpoints, just
    // an identifying fact about the bill, alongside Bill No beside it.
    billDate: r.bill_date,
    divisionCode: r.division_code,
    // The branch's configured code, for a GRN with no ageing row to read a
    // DivisionCode off -- as mapRow carries it, and the table and the export
    // fall back to it the same way.
    branchDivisionCode: r.branch_division_code ?? null,
    vendorName: r.vendor_name,
    vendorCode: r.vendor_code,
    // The vendor's MSME No, MSME Status, Inter and Supply Type -- see
    // services/vendorMsme.js.
    ...vendorFields(r),
    location: r.location,
    // The GRN report's own amount breakdown, ahead of PayableAmount -- the
    // ageing report's own figure, which they add up to on the stores' side.
    billAmount: r.bill_amount,
    transportAmount: r.transport_amount,
    addAmount: r.add_amount,
    dedAmount: r.ded_amount,
    // The ageing report's own amount breakdown -- NetAmt through PayableAmount,
    // the same four columns and order as the CSD and Valid GRNs tabs.
    netAmt: r.net_amt,
    adjPurReturn: r.adj_pur_return,
    adjustedJv: r.adjusted_jv,
    tdsJv: r.tds_jv,
    payableAmount: r.payable_amount,
    indentDate: r.indent_date,
    poDate: r.po_date,
    securityDate: r.security_date,
    grnDate: r.grn_date,
    billToAudit: r.bill_to_audit,
    billHandOverToAcc: r.bill_handover_to_acc,
    chqDate: r.chq_date,
    chequeNo: r.cheque_no,
    // The ageing report's payment document number, off the cheque it belongs
    // to -- sits right after it for the same reason Cheque No sits after
    // PayableAmount: it is the next answer once a cheque exists at all.
    paymentDocNo: r.payment_doc_no,
    // From the bank statement, not from the ageing report's own
    // Cheque_ClearanceDate column: the statement is the record of what the bank
    // actually did, and it is the only side that shows a cheque coming back.
    chequeClearanceDate: r.cheque_cleared_on ?? null,
    chequeStatus: r.cheque_status ?? null,
    // The CSD handover. Null on every row that has not been sent, which is what
    // leaves the three CSD stages blank rather than zero.
    // The dispatch these stamps live on, so a correction knows what to write
    // to. Null on a GRN that was never sent, which is what leaves its CSD dates
    // uneditable -- there is no record to correct.
    csdId: r.csd_id,
    sentToCsd: r.sent_to_csd,
    csdReceived: r.csd_received,
    csdApproved: r.csd_approved,
    csdRejected: r.csd_rejected,
    // Accounts' side of the hand-back: when CSD returned it, when Accounts
    // acknowledged that, and when Accounts sent it on to Bank/Vendor/Others.
    // All three are null until the button behind them has been pressed.
    movedToAccountsAt: r.moved_to_accounts_date,
    accountsReceivedAt: r.accounts_received_date,
    forwardedAt: r.forwarded_action_date,
    csdStage: r.csd_stage,
  };
  return { ...row, gaps: gapsFor(row, chain) };
}

/**
 * The chain the hospitals' ageing report measures: every stage, or -- with
 * their CSD steps switched off -- the run without the three only CSD could
 * record (HOSPITAL_DIRECT_CHAIN in services/turnaround.js). `on` is
 * csdSteps().hospital.
 */
function turnaroundChain(on) {
  return on ? HOSPITAL_CHAIN : HOSPITAL_DIRECT_CHAIN;
}

/**
 * Every date column in scope, for statistics computed over all rows.
 *
 * The search filter and the section apply here too (turnaroundFilters): a
 * median taken over rows the table is not showing would contradict the rows it
 * is.
 *
 * In the table's own order, with each row's GRN id and PayableAmount: the
 * day-range tabs count and add up their rows off this population, and a range
 * pressed pages through its rows in that order (see the route below).
 */
async function turnaroundPopulation(req, scope, section) {
  const params = [];
  const { clauses, deptJoin } = turnaroundFilters(req, scope, section, params);
  const { rows } = await query(
    `SELECT a.grn_no, g.id AS grn_id,
            ${PAYABLE_AMOUNT} AS payable_amount,
            a.indent_date, a.po_date, a.security_date, a.grn_date,
            a.bill_to_audit, a.bill_handover_to_acc, a.chq_date,
            ${CHEQUE_COLUMNS},
            ${CSD_DATES}
     ${turnaroundJoins(scope, deptJoin)}
     ${whereFrom(clauses)}
     ${rowOrder(scope)}`,
    params,
  );
  return rows.map((r) => ({
    grnNo: r.grn_no,
    grnId: r.grn_id,
    payableAmount: r.payable_amount,
    indentDate: r.indent_date,
    poDate: r.po_date,
    securityDate: r.security_date,
    grnDate: r.grn_date,
    billToAudit: r.bill_to_audit,
    billHandOverToAcc: r.bill_handover_to_acc,
    chqDate: r.chq_date,
    chequeClearanceDate: r.cheque_cleared_on,
    sentToCsd: r.sent_to_csd,
    csdReceived: r.csd_received,
    csdApproved: r.csd_approved,
    csdRejected: r.csd_rejected,
    movedToAccountsAt: r.moved_to_accounts_date,
    accountsReceivedAt: r.accounts_received_date,
    forwardedAt: r.forwarded_action_date,
  }));
}

/**
 * GET /api/batches/:id/turnaround?page=&pageSize=&section=&dept=&spanFrom=&spanTo=&ageBucket=
 *
 * Per-stage statistics over every in-scope row, plus one page of the rows
 * themselves. The statistics deliberately do not follow the pagination -- a
 * median of the fifty rows on screen would be meaningless.
 *
 * `section` is which GRNs: ALL, BPAD, VALID or PENDING, the card pressed over
 * the view -- Accounts (VALID) when not sent. `dept` narrows them to the
 * register's desks, as on the rows endpoint: IN_BPAD is the Pending GRNs at
 * BPAD. See ageSectionParam and turnaroundFilters.
 *
 * `spanFrom` and `spanTo` are the one span picked on the screen, if exactly one
 * is: the answer then carries the day-range tabs' figures for it (`ageBuckets`,
 * over every row in scope). `ageBucket` is a tab pressed: the page of rows, and
 * `total`, are then that range's alone. See ageSpanParams in
 * services/turnaround.js.
 */
resultsRouter.get(
  '/:id/turnaround',
  asyncHandler(async (req, res) => {
    // Checked before anything is read, so a section this does not know costs
    // the database nothing.
    const section = ageSectionParam(req);
    // With the CSD steps switch, which decides the stages measured.
    const [scope, steps] = await Promise.all([resolveScope(req.params.id), csdSteps()]);
    const chain = turnaroundChain(steps.hospital);
    const { span, bucket } = ageSpanParams(req.query, chain);

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.pageSize) || 50));

    const params = [];
    const { clauses, deptJoin } = turnaroundFilters(req, scope, section, params);
    const where = whereFrom(clauses);

    let population;
    let rows;
    let total;
    if (bucket) {
      // A range pressed: its rows are known only once every row's dates are in,
      // so the page is read after the population -- the ids of the range's rows
      // for this page, in the table's order, then those rows whole.
      population = await turnaroundPopulation(req, scope, section);
      const matching = population.filter((row) => inAgeBucket(row, span, bucket));
      total = matching.length;
      const ids = matching.slice((page - 1) * pageSize, page * pageSize).map((row) => row.grnId);
      rows =
        ids.length === 0
          ? []
          : (
              await query(
                `${turnaroundSelect(scope, deptJoin)}
                 ${whereFrom([...clauses, `g.id = ANY($${params.length + 1}::int[])`])}
                 ${rowOrder(scope)}`,
                [...params, ids],
              )
            ).rows;
    } else {
      // The statistics' population and the page of rows, sent together rather
      // than one after the other -- neither reads the other's answer.
      [population, { rows }] = await Promise.all([
        turnaroundPopulation(req, scope, section),
        query(
          `${turnaroundSelect(scope, deptJoin)} ${where} ${rowOrder(scope)}
           LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
          [...params, pageSize, (page - 1) * pageSize],
        ),
      ]);
      total = population.length;
    }
    const { stages, overall } = summarise(population, chain);
    const { era, impossible, backwards } = dataQuality(population, { chain });

    return res.json({
      batchId: scope.id,
      name: scope.name,
      // Which GRNs these are, as the day-range tabs' span is said below: the
      // screen draws the last card's answer while a newly pressed card's is on
      // its way, and has to know which one it is holding.
      section,
      stages,
      overall,
      quality: {
        era,
        impossible: impossible.length,
        backwards: backwards.length,
        impossibleGrns: impossible.map((r) => r.grnNo),
      },
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      rows: rows.map((r) => mapTurnaroundRow(r, chain)),
      // The day-range tabs, for the one span asked about: what they count,
      // over every row in scope, and which of them the rows are narrowed to.
      ...(span ? { ageSpan: span, ageBucket: bucket, ageBuckets: ageBuckets(population, span) } : {}),
      // Said only once the CSD steps are off: the table then draws the
      // checkpoints of the shorter run, to match the stages above.
      ...stepsEcho(steps.hospital),
    });
  }),
);


// cheque_edits is added by a migration; until it has been run, the page of
// rows above fails on it. Say so -- as the ph_ routers do -- rather than
// "Something went wrong".
resultsRouter.use(tablesNotMigrated('The cheque details tables'));

/* ==========================================================================
   Correcting a stage date.

   The seven checkpoints are transcribed by hand into the source system, and
   the data-quality check on the turnaround tab exists because some of them
   arrive wrong -- a mistyped year puts a bill decades out, and a security date
   before its PO makes a stage read negative. Rather than re-uploading a
   corrected workbook, the dates are editable in place.

   Only these eight columns can be written. Everything else on an ageing row is
   the report's own data and stays exactly as it was uploaded.

   The eighth is not a report column at all: cheque_clearance_override holds a
   correction to the date derived from the bank statement, and emptying it puts
   the statement's own answer back.

   PATCH /:id/cheque below writes three more -- Cheque No, ChqDate and
   PaymentDocNo -- from the Accounts screens, behind a tick box of its own, and
   keeps what they replaced (cheque_edits). Those three are also the only
   corrections the next upload keeps: see carryChequeEditsFor in
   services/ingest.js.
   ========================================================================== */

export const ageingRouter = express.Router();

ageingRouter.use(requireAuth, requireScreen('results', 'accounts-department'));

/** The editable checkpoints: the name on the wire, and the column behind it. */
const EDITABLE_DATES = {
  indentDate: 'indent_date',
  poDate: 'po_date',
  securityDate: 'security_date',
  grnDate: 'grn_date',
  billToAudit: 'bill_to_audit',
  billHandOverToAcc: 'bill_handover_to_acc',
  chqDate: 'chq_date',
  // Not a checkpoint off the report: a correction to the clearance date the
  // bank statement produced. Null means "no correction", not "never cleared".
  chequeClearanceDate: 'cheque_clearance_override',
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A real calendar date in yyyy-MM-dd.
 *
 * The pattern alone would accept 2026-02-31, which Postgres then rejects with
 * an error the user cannot act on. Round-tripping it through Date catches that
 * here instead, with a message naming the field.
 */
function isCalendarDate(value) {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * PATCH /api/ageing/:id/dates
 *
 * Body: any subset of the eight columns above -- the seven checkpoints and
 * chequeClearanceDate -- each a yyyy-MM-dd string, or null to clear one.
 * Absent fields are left alone.
 *
 * The day counts are not stored -- they are computed from the dates on every
 * read -- so correcting a date here is all it takes for the row's gaps, the
 * stage medians and both exports to follow.
 */
ageingRouter.patch(
  '/:id/dates',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const ageingId = Number(req.params.id);
    if (!Number.isInteger(ageingId)) {
      return res.status(400).json({ error: 'Unknown row.' });
    }

    const assignments = [];
    const params = [];

    for (const [field, column] of Object.entries(EDITABLE_DATES)) {
      if (!(field in req.body)) continue;

      const raw = req.body[field];
      // '' and null both mean "no date recorded", which is a legitimate state:
      // a bill that has not reached that checkpoint yet has none.
      const value = raw === '' || raw === null || raw === undefined ? null : String(raw);

      if (value !== null && !isCalendarDate(value)) {
        return res.status(400).json({ error: `"${field}" must be a real date, or empty to clear it.` });
      }

      params.push(value);
      assignments.push(`${column} = $${params.length}`);
    }

    if (assignments.length === 0) {
      return res.status(400).json({ error: 'No date was given to change.' });
    }

    // The dates as they stood, so the activity log can say what changed.
    const { rows: before } = await query(
      `SELECT grn_number, grn_no, ${Object.values(EDITABLE_DATES).join(', ')}
         FROM vendor_ageing WHERE id = $1`,
      [ageingId],
    );

    params.push(ageingId);
    const { rows } = await query(
      `UPDATE vendor_ageing
       SET ${assignments.join(', ')}
       WHERE id = $${params.length}
       RETURNING id, indent_date, po_date, security_date, grn_date,
                 bill_to_audit, bill_handover_to_acc, chq_date`,
      params,
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'That row no longer exists.' });
    }

    const r = rows[0];
    const dates = {
      indentDate: r.indent_date,
      poDate: r.po_date,
      securityDate: r.security_date,
      grnDate: r.grn_date,
      billToAudit: r.bill_to_audit,
      billHandOverToAcc: r.bill_handover_to_acc,
      chqDate: r.chq_date,
    };

    const old = before[0] ?? {};
    const changes = {};
    for (const [field, column] of Object.entries(EDITABLE_DATES)) {
      if (!(field in req.body)) continue;
      const from = old[column] ?? null;
      const to = req.body[field] === '' || req.body[field] == null ? null : String(req.body[field]);
      if (from !== to) changes[field] = { from, to };
    }
    const grnNo = old.grn_number || old.grn_no || `ageing row ${ageingId}`;
    const changed = Object.keys(changes).length;
    if (changed > 0) {
      logActivity(req, {
        action: 'AGEING_DATES',
        target: grnNo,
        summary: `Corrected ${changed} stage date${changed === 1 ? '' : 's'} on GRN ${grnNo}`,
        details: { ageingId, changes },
      });
    }

    return res.json({ id: r.id, dates, gaps: gapsFor(dates) });
  }),
);

/**
 * PATCH /api/ageing/:id/cheque
 *
 * Body: any of chequeNo, chqDate (yyyy-MM-dd) and paymentDocNo; '' or null
 * blanks one; fields left out are not touched. Behind the Edit cheque details
 * tick box as well as the router's two screens: the screens read the rows, the
 * tick box is what lets an account write these three (config/screens.js) --
 * an administrator holds it as every key.
 *
 * For a Cheque Prepared GRN only (isChequePrepared in services/chequeEdits.js):
 * a row with none of the three is refused (409), and so is a save that would
 * blank all three (400). The tables offer the pencil on those rows alone.
 *
 * Written into the report's own columns -- see services/chequeEdits.js for
 * why -- in one transaction with the history row that keeps what they
 * replaced, and with CSD's snapshot of the cheque (csd_dispatches), so the CS
 * Department screen shows the correction too. The row is locked while the
 * three are read and written, so two people correcting it at once cannot both
 * record the same "before". The table is taken in ROW EXCLUSIVE mode first,
 * which an upload's SHARE ROW EXCLUSIVE lock (lockUploadTables in
 * services/ingest.js) excludes: a write arriving while an upload runs waits
 * for it, then finds the row replaced -- gone, which answers 404 -- and an
 * upload arriving while a write runs waits the fraction of a second it takes.
 * Without that lock the row lock below would be granted under the upload's
 * table lock, the UPDATE would then wait on the upload, and the upload's
 * DELETE of the row would wait on the row lock: a deadlock, which Postgres
 * resolves by aborting one of the two -- the upload, likelier than not.
 *
 * The row is found by id alone: like the other writes off these tables (POST
 * /api/csd, POST /api/records), this does not carry the account's branch grant
 * (branchFor). The screens only ever offer rows the grant lets the account
 * see, so the id it sends is one of those.
 *
 * Answers the three values as they now stand and the history row written, or
 * `edit: null` when the body changed nothing -- then nothing is written or
 * logged.
 */
ageingRouter.patch(
  '/:id/cheque',
  requireScreen('accounts-cheque-edit'),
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
      await client.query('LOCK TABLE vendor_ageing IN ROW EXCLUSIVE MODE');
      const { rows: found } = await client.query(
        `SELECT id, grn_number_key, division_key, grn_number, grn_no, cheque_no, chq_date, payment_doc_no
           FROM vendor_ageing WHERE id = $1 FOR UPDATE`,
        [ageingId],
      );
      if (found.length === 0) return null;
      const row = found[0];
      // The row a GRN in Accounts is paired with -- the one the screens show,
      // and the one the next upload carries a correction onto. Any other (a
      // GRN's second cheque row, an id sent by hand) is refused: its history
      // would be carried onto the paired row at the next upload.
      const { rowCount: paired } = await client.query(
        'SELECT 1 FROM reconciliation_results WHERE matched_ageing_id = $1 LIMIT 1',
        [ageingId],
      );
      if (paired === 0) return { refused: { status: 409, error: NOT_IN_ACCOUNTS } };
      const before = chequeSnapshot(row);
      // The Cheque Prepared GRNs alone, before the save and after it -- see
      // isChequePrepared. Nothing has been written yet, so refusing here
      // leaves the row exactly as it was.
      if (!isChequePrepared(before)) return { refused: { status: 409, error: NOT_PREPARED } };
      const after = { ...before, ...given };
      if (!isChequePrepared(after)) return { refused: { status: 400, error: KEEP_ONE } };
      const changes = chequeChanges(before, after);
      if (!changes) return { row, after, changes: null, edit: null };

      await client.query(
        `UPDATE vendor_ageing SET cheque_no = $2, chq_date = $3, payment_doc_no = $4 WHERE id = $1`,
        [ageingId, after.chequeNo, after.chqDate, after.paymentDocNo],
      );
      const { rows: kept } = await client.query(
        `INSERT INTO cheque_edits
           (grn_number_key, division_key, cheque_no_from, chq_date_from, payment_doc_no_from,
            cheque_no_to, chq_date_to, payment_doc_no_to, edited_by, edited_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          row.grn_number_key ?? '',
          // With the number, what the row is known by -- see division_key on
          // cheque_edits in db/schema.sql.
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
      // CSD's copy of the cheque, on the GRN's handover if it has one. The GRN
      // is the one whose result is paired with this row (checked above), and
      // its handover is keyed on its number and Location -- so another
      // branch's GRN of the same number keeps its own cheque.
      await client.query(
        `UPDATE csd_dispatches c SET cheque_no = $2, chq_date = $3, payment_doc_no = $4
           FROM reconciliation_results r
           JOIN grn_transactions g ON g.id = r.grn_transaction_id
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
        action: 'CHEQUE_EDIT',
        target: grnNo,
        summary: `Edited cheque details on GRN ${grnNo}: ${describeChequeChanges(outcome.changes)}`,
        details: { ageingId, changes: outcome.changes },
      });
    }
    return res.json({ id: ageingId, ...outcome.after, edit: outcome.edit });
  }),
);

// cheque_edits is added by a migration. Until it has been run, say so -- as
// the ph_ routers do -- rather than "Something went wrong".
ageingRouter.use(tablesNotMigrated('The cheque details tables'));

/* ==========================================================================
   Handed to Records
   --------------------------------------------------------------------------
   The second destination on the Valid GRNs row, beside Send to CSD.

   It is a note, not a queue. CSD has a screen, four stages, stamps for each and
   a report measuring the time between them; Records has none of that -- the row
   simply says "Sent to Records" from then on. So this is one route to send and
   one to take back, and they live here rather than in a routes/records.js of
   their own because there is nothing else for such a file to hold.

   Gated on the results screen, not on a screen of its own: the control is on
   the results table, and anyone who can work that table can use it. That is the
   difference from CSD, which is gated on the CSD screen because sending there
   puts work on that team's queue.
   ========================================================================== */

export const recordsRouter = express.Router();

recordsRouter.use(requireAuth, requireScreen('results', 'accounts-department'));

/** Only a GRN that reached accounts has anything to file. */
const FILEABLE = new Set([STATUS.MATCHED, STATUS.MATCHED_WITH_DIFF]);

/**
 * POST /api/records
 *
 * Body: one Valid GRNs row, as the table holds it -- the same shape POST /csd
 * takes, so the two destinations are called the same way. Only dprNo, its
 * location and batchId are kept: a GRN is its number and its Location, so
 * Secunderabad's GBMW0000780 and HITECH City's are filed separately.
 *
 * Sending a GRN already filed refreshes its timestamp rather than failing:
 * pressing twice, or sending the same GRN again from a newer upload, is a
 * re-send and not an error.
 */
recordsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body || {};

    const dprNo = String(body.dprNo ?? '').trim();
    if (!dprNo) {
      return res.status(400).json({ error: 'A GRN number is required to send to Records.' });
    }

    // The same normKey the reconciliation matches on, so "236/25-26" and
    // "236 25 26" are one GRN here as well as there.
    const key = normKey(dprNo);
    if (!key) {
      return res.status(400).json({ error: `"${dprNo}" is not a usable GRN number.` });
    }

    const status = String(body.status ?? '').trim();
    if (status && !FILEABLE.has(status)) {
      return res
        .status(400)
        .json({ error: 'Only GRNs found in the ageing report can go to Records.' });
    }

    /*
     * Which upload it came from, or null for none.
     *
     * `> 0` is the whole of it, and it is not decoration: the screens send
     * `batchId: null` -- their scope is every upload, so there is no one batch
     * to name -- and Number(null) is 0, which is an integer. Without the
     * guard every send from those screens reached the INSERT with batch_id 0,
     * which is no row in upload_batches, and the foreign key turned the whole
     * thing into a 500. The column is nullable precisely so that "no
     * particular upload" is sayable; 0 is not how to say it.
     *
     * Same expression as the CSD route's (see POST /csd in routes/csd.js),
     * which takes the same body from the same table and had the guard from the
     * start.
     */
    const batchId =
      Number.isInteger(Number(body.batchId)) && Number(body.batchId) > 0
        ? Number(body.batchId)
        : null;

    const location = String(body.location ?? '').trim() || null;
    const { rows } = await query(
      `INSERT INTO record_dispatches (dpr_no_key, unit_key, dpr_no, location, batch_id, sent_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (dpr_no_key, unit_key) DO UPDATE SET
         dpr_no = EXCLUDED.dpr_no,
         location = EXCLUDED.location,
         batch_id = EXCLUDED.batch_id,
         sent_by = EXCLUDED.sent_by,
         sent_at = NOW()
       RETURNING id, dpr_no, sent_at`,
      [key, normKey(location), dprNo, location, batchId, req.user.id],
    );

    logActivity(req, {
      action: 'RECORDS_SEND',
      target: rows[0].dpr_no,
      summary: `Sent GRN ${rows[0].dpr_no}${location ? ` (${location})` : ''} to Records`,
      details: {
        recordId: rows[0].id,
        location,
        chequeNo: String(body.chequeNo ?? '').trim() || null,
        vendorName: String(body.vendorName ?? '').trim() || null,
      },
    });

    return res.status(201).json({
      record: { id: rows[0].id, dprNo: rows[0].dpr_no, sentAt: rows[0].sent_at },
    });
  }),
);

/**
 * DELETE /api/records/:id
 *
 * Take a GRN back from Records -- the undo for one filed by mistake, the same
 * as DELETE /api/csd/:id is on the other side. The Send picker on the results
 * tab reads `recordsSent` from this table rather than from the result, so once
 * the row is gone the GRN is back with Accounts as one that has not been sent
 * anywhere, and can be sent to either destination again.
 *
 * No stage check, unlike the CSD take-back: Records has no stages and nobody
 * acts on a filed GRN, so there is no answer of anyone's for this to erase.
 */
recordsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Unknown row.' });
    }

    const { rows } = await query(
      'DELETE FROM record_dispatches WHERE id = $1 RETURNING dpr_no, sent_at',
      [id],
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'That GRN is no longer in Records.' });
    }

    logActivity(req, {
      action: 'RECORDS_TAKE_BACK',
      target: rows[0].dpr_no,
      summary: `Took GRN ${rows[0].dpr_no} back from Records`,
      details: { recordId: id, sentAt: rows[0].sent_at },
    });
    return res.status(204).end();
  }),
);

/* ==========================================================================
   Returned from CSD
   --------------------------------------------------------------------------
   A GRN CSD marks MOVED_TO_ACCOUNTS on their own queue (see routes/csd.js) is
   acknowledged and disposed of here -- Accounts' own two moves once it lands
   back with them. `accounts_stage` starts QUEUED the moment CSD hands it
   back; /receive moves it to RECEIVED; /forward then records where it went on
   from there (Bank, Vendor, or Others) and, for Vendor, who took it.

   With the hospitals' CSD steps switched off (services/csdSteps.js) there is
   no hand-back to wait for: /receive takes a handover straight from CSD, at
   whatever stage short of a rejection, and leaves it exactly where the full
   flow would -- so /forward, and everything below, is unchanged.

   No listing of its own -- the results table already shows every such row
   (Action column offers Received then the forwarding choice, Status column
   reads the answer; see csdAccountsStage/csdForwardedTo in mapRow above and
   their handling in ResultsTable.jsx). These are only the writes that table's
   dropdowns make.

   Gated on the results screen, the same as Records: this is a control on the
   Accounts side of the app, not a CSD one, and anyone who can work the results
   table can act on it.
   ========================================================================== */

const ACCOUNTS_RETURN_COLUMNS = `
  SELECT c.id, c.dpr_no, c.division_code, c.bill_no, c.bill_date,
         c.vendor_code, c.vendor_name, c.payable_amount,
         c.cheque_no, c.chq_date, c.payment_doc_no,
         c.moved_to_accounts_at, c.accounts_stage, c.accounts_received_at,
         c.forwarded_to, c.forwarded_route, c.forwarded_name, c.forwarded_mobile,
         c.forwarded_date, c.forwarded_courier_name, c.forwarded_docket_no,
         c.forwarded_remarks, c.forwarded_at,
         au.full_name AS accounts_received_by_name,
         au.username  AS accounts_received_by_username,
         fu.full_name AS forwarded_by_name,
         fu.username  AS forwarded_by_username
  FROM csd_dispatches c
  LEFT JOIN users au ON au.id = c.accounts_received_by
  LEFT JOIN users fu ON fu.id = c.forwarded_by
`;

function mapAccountsReturn(r) {
  return {
    id: r.id,
    dprNo: r.dpr_no,
    divisionCode: r.division_code,
    billNo: r.bill_no,
    billDate: r.bill_date,
    vendorCode: r.vendor_code,
    vendorName: r.vendor_name,
    payableAmount: r.payable_amount,
    chequeNo: r.cheque_no,
    chqDate: r.chq_date,
    paymentDocNo: r.payment_doc_no,
    movedToAccountsAt: r.moved_to_accounts_at,
    accountsStage: r.accounts_stage,
    accountsReceivedAt: r.accounts_received_at,
    accountsReceivedBy: r.accounts_received_by_name || r.accounts_received_by_username || null,
    forwardedTo: r.forwarded_to,
    forwardedRoute: r.forwarded_route,
    forwardedName: r.forwarded_name,
    forwardedMobile: r.forwarded_mobile,
    forwardedDate: r.forwarded_date,
    forwardedCourierName: r.forwarded_courier_name,
    forwardedDocketNo: r.forwarded_docket_no,
    forwardedRemarks: r.forwarded_remarks,
    forwardedAt: r.forwarded_at,
    forwardedBy: r.forwarded_by_name || r.forwarded_by_username || null,
  };
}

/** BANK carries nothing further; VENDOR/OTHERS need name+mobile+date; COURIER needs its own two fields. */
const FORWARD_DESTINATIONS = new Set(['BANK', 'VENDOR', 'OTHERS', 'COURIER']);
const FORWARD_ROUTES = new Set(['VENDOR', 'PURCHASE_DEPT']);

const FORWARD_ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date in yyyy-MM-dd -- see the same check in routes/csd.js. */
function isForwardCalendarDate(value) {
  if (!FORWARD_ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const accountsReturnsRouter = express.Router();

accountsReturnsRouter.use(requireAuth, requireScreen('results', 'accounts-department'));

/**
 * PATCH /api/accounts-returns/:id/receive
 *
 * Accounts' one move: acknowledge a hand-back. Only from QUEUED, and only on a
 * dispatch CSD has actually handed back -- the same guarded, one-statement
 * update pattern as the CSD stage move, so two people acknowledging the same
 * row at once cannot both succeed.
 *
 * With the hospitals' CSD steps switched off there is no hand-back to wait for:
 * the same move then takes a handover straight from wherever it stands at CSD,
 * short of one they rejected, and leaves it where this one does -- see
 * receiveDirectSql in services/csdSteps.js. Which of the two it is is read off
 * the switch here, never off the request.
 */
accountsReturnsRouter.patch(
  '/:id/receive',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Unknown row.' });
    }

    const stepsOn = (await csdSteps()).hospital;
    const { rows } = await query(
      stepsOn
        ? `UPDATE csd_dispatches
       SET accounts_stage = 'RECEIVED', accounts_received_at = NOW(), accounts_received_by = $1
       WHERE id = $2 AND stage = 'MOVED_TO_ACCOUNTS' AND accounts_stage = 'QUEUED'
       RETURNING id`
        : receiveDirectSql('csd_dispatches'),
      [req.user.id, id],
    );

    if (rows.length > 0) {
      const { rows: full } = await query(`${ACCOUNTS_RETURN_COLUMNS} WHERE c.id = $1`, [id]);
      const accountsReturn = mapAccountsReturn(full[0]);
      // Received without CSD ever handing it back: said in the log, with the
      // stage it was taken from, since the handover's own stamps will not say.
      const direct = !stepsOn && rows[0].direct === true;
      logActivity(req, {
        action: 'ACCOUNTS_RECEIVE',
        target: accountsReturn.dprNo,
        summary:
          (direct
            ? `Accounts received GRN ${accountsReturn.dprNo} directly — CSD steps off`
            : `Accounts received GRN ${accountsReturn.dprNo} back from CSD`) +
          (accountsReturn.chequeNo ? ` (cheque ${accountsReturn.chequeNo})` : ''),
        details: {
          dispatchId: id,
          chequeNo: accountsReturn.chequeNo,
          ...(direct ? { direct: true, from: rows[0].was_stage } : {}),
        },
      });
      return res.json({ accountsReturn });
    }

    const { rows: current } = await query(
      "SELECT stage, accounts_stage FROM csd_dispatches WHERE id = $1",
      [id],
    );
    if (current.length === 0) {
      return res.status(404).json({ error: 'That GRN is no longer in the CSD queue.' });
    }
    // Steps off, the only handovers the move turns away are one CSD rejected
    // and one already received -- "not moved to accounts" is no longer a
    // reason, since being moved there is what the click itself now does.
    if (!stepsOn) {
      return res.status(409).json({
        error:
          current[0].stage === 'REJECTED'
            ? RECEIVE_REJECTED
            : 'This GRN has already been received by accounts.',
      });
    }
    if (current[0].stage !== 'MOVED_TO_ACCOUNTS') {
      return res.status(409).json({ error: 'This GRN has not been moved to accounts.' });
    }
    return res.status(409).json({ error: 'This GRN has already been received by accounts.' });
  }),
);

/**
 * PATCH /api/accounts-returns/:id/forward
 *
 * Body: { to, route, name, mobile, date, courierName, docketNo, remarks }.
 * Accounts' last move on a GRN: where the paperwork goes once they have it --
 * Bank needs nothing further, Vendor and Others both need who took it, on
 * what number, on what day, and Vendor additionally needs the door it went
 * out of (the vendor itself or the purchase department). Others carries a
 * remark on top of that, since there is no vendor record or purchase-
 * department door behind an arbitrary destination to explain it otherwise.
 * Courier hands the GRN to a service, not a person -- so it carries its own
 * pair in place of name/mobile: which courier, and the docket number it went
 * out under -- but still records the day, the same as every other
 * destination but Bank.
 *
 * A one-shot write, same as /receive: only from a dispatch Accounts has
 * actually received, and only once -- there is nowhere for a second forward to
 * go, so it is refused rather than silently overwriting the first.
 */
accountsReturnsRouter.patch(
  '/:id/forward',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Unknown row.' });
    }

    const to = String(req.body?.to || '').toUpperCase();
    if (!FORWARD_DESTINATIONS.has(to)) {
      return res.status(400).json({
        error: `"${req.body?.to ?? ''}" is not a destination. Expected Bank, Vendor, Others or Courier.`,
      });
    }

    let route = null;
    let name = null;
    let mobile = null;
    let date = null;
    let courierName = null;
    let docketNo = null;
    let remarks = null;

    if (to === 'VENDOR') {
      route = String(req.body?.route || '').toUpperCase();
      if (!FORWARD_ROUTES.has(route)) {
        return res
          .status(400)
          .json({ error: 'Choose whether this goes to the vendor directly or to the purchase department.' });
      }
    }

    // Vendor and Others both hand the GRN to a person, so both need who took
    // it, on what number, on what day. Bank does not -- there is no one
    // person on that side to record -- so it alone skips this and stays with
    // nothing more than the fact and the day it was sent.
    if (to === 'VENDOR' || to === 'OTHERS') {
      name = String(req.body?.name || '').trim();
      if (!name) {
        return res.status(400).json({ error: 'A name is required for this hand-off.' });
      }

      mobile = String(req.body?.mobile || '').trim();
      if (!mobile) {
        return res.status(400).json({ error: 'A mobile number is required for this hand-off.' });
      }

      date = String(req.body?.date || '');
      if (!isForwardCalendarDate(date)) {
        return res.status(400).json({ error: 'A real date is required for this hand-off.' });
      }
    }

    // Others alone carries a remark: it is the door with no vendor record and
    // no purchase-department option behind it, so a free-text note is what
    // says what it actually was.
    if (to === 'OTHERS') {
      remarks = String(req.body?.remarks || '').trim();
      if (!remarks) {
        return res.status(400).json({ error: 'A remark is required for this hand-off.' });
      }
    }

    // Courier hands the GRN to a service, not a person -- which courier, and
    // the docket number it went out under, in place of name/mobile -- and the
    // day it was handed over, same as every other destination but Bank.
    if (to === 'COURIER') {
      courierName = String(req.body?.courierName || '').trim();
      if (!courierName) {
        return res.status(400).json({ error: 'A courier name is required for this hand-off.' });
      }

      docketNo = String(req.body?.docketNo || '').trim();
      if (!docketNo) {
        return res.status(400).json({ error: 'A docket number is required for this hand-off.' });
      }

      date = String(req.body?.date || '');
      if (!isForwardCalendarDate(date)) {
        return res.status(400).json({ error: 'A real date is required for this hand-off.' });
      }
    }

    const { rows } = await query(
      `UPDATE csd_dispatches
       SET forwarded_to = $1, forwarded_route = $2, forwarded_name = $3,
           forwarded_mobile = $4, forwarded_date = $5, forwarded_courier_name = $6,
           forwarded_docket_no = $7, forwarded_remarks = $8,
           forwarded_at = NOW(), forwarded_by = $9
       WHERE id = $10 AND stage = 'MOVED_TO_ACCOUNTS' AND accounts_stage = 'RECEIVED'
             AND forwarded_to IS NULL
       RETURNING id`,
      [to, route, name, mobile, date, courierName, docketNo, remarks, req.user.id, id],
    );

    if (rows.length > 0) {
      const { rows: full } = await query(`${ACCOUNTS_RETURN_COLUMNS} WHERE c.id = $1`, [id]);
      const accountsReturn = mapAccountsReturn(full[0]);
      const where =
        to === 'VENDOR' && route === 'PURCHASE_DEPT'
          ? 'Purchase Dept'
          : to.charAt(0) + to.slice(1).toLowerCase();
      logActivity(req, {
        action: 'ACCOUNTS_FORWARD',
        target: accountsReturn.dprNo,
        summary:
          `Sent GRN ${accountsReturn.dprNo} to ${where}` +
          (name ? ` — handed to ${name}` : '') +
          (courierName ? ` — ${courierName}, docket ${docketNo}` : ''),
        details: {
          dispatchId: id,
          chequeNo: accountsReturn.chequeNo,
          to,
          ...(route ? { route } : {}),
          ...(name ? { name, mobile } : {}),
          ...(courierName ? { courierName, docketNo } : {}),
          ...(date ? { date } : {}),
          ...(remarks ? { remarks } : {}),
        },
      });
      return res.json({ accountsReturn });
    }

    const { rows: current } = await query(
      'SELECT stage, accounts_stage, forwarded_to FROM csd_dispatches WHERE id = $1',
      [id],
    );
    if (current.length === 0) {
      return res.status(404).json({ error: 'That GRN is no longer in the CSD queue.' });
    }
    if (current[0].stage !== 'MOVED_TO_ACCOUNTS' || current[0].accounts_stage !== 'RECEIVED') {
      return res.status(409).json({ error: 'Accounts has not received this GRN yet.' });
    }
    return res.status(409).json({ error: 'This GRN has already been forwarded.' });
  }),
);
