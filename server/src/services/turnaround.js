/**
 * Stage-by-stage cycle time: how many days a bill spends at each step.
 *
 * A bill passes through seven dated checkpoints, so there are six gaps between
 * them. Every date comes from the Vendor Ageing report; the GRN report has no
 * counterpart for any of them, which is why a GRN that has not reached accounts
 * yet has no turnaround at all.
 *
 * The ageing report ships its own pre-computed gap columns (IndentToPO,
 * POToSeurity [sic], ...) and this module deliberately ignores them. Measured
 * across all 3,200 April rows they are the ABSOLUTE value of the gap, with zero
 * written as blank -- so a SecurityDate that falls before its PO is reported as
 * a positive number, and 573 out-of-order rows read as normal ones. Computing
 * from the dates keeps the sign, and the sign is the interesting part.
 */
import { daysBetween } from './normalize.js';

/**
 * The gaps, in process order. `from`/`to` name fields on a parsed ageing row.
 *
 * No display names here: what a stage is called is the client's business (see
 * client/src/services/stages.js), and it is keyed by `key`. This module owns the
 * order, the two dates each stage measures between, and the arithmetic.
 *
 * The first six run on the ageing report's own hand-entered checkpoints. The
 * rest cover the CSD handover and what Accounts does with it afterwards,
 * whose dates are all stamps this application wrote when someone pressed a
 * button -- Send to CSD, then the status dropdown, then Received / Send to
 * Bank / Send to Vendor / Others on the Accounts side.
 *
 * chequeToCsd is the join between the two: it is the only CSD stage with one
 * foot in the ageing report, measuring from the cheque to the day the GRN was
 * handed on. The rest are stamp-to-stamp.
 *
 * `csd: true` marks every stamp-to-stamp stage. Their end cannot carry a typo
 * -- there is no source to correct it in -- so dataQuality below leaves them
 * out of its checks.
 */
export const STAGES = [
  { key: 'prToPo', from: 'indentDate', to: 'poDate' },
  { key: 'poToSecurity', from: 'poDate', to: 'securityDate' },
  { key: 'securityToGrn', from: 'securityDate', to: 'grnDate' },
  { key: 'grnToAudit', from: 'grnDate', to: 'billToAudit' },
  { key: 'auditToAccounts', from: 'billToAudit', to: 'billHandOverToAcc' },
  { key: 'accountsToCheque', from: 'billHandOverToAcc', to: 'chqDate' },
  { key: 'chequeToCsd', from: 'chqDate', to: 'sentToCsd', csd: true },
  { key: 'csdToReceived', from: 'sentToCsd', to: 'csdReceived', csd: true },
  { key: 'receivedToApproved', from: 'csdReceived', to: 'csdApproved', csd: true },
  // CSD's approval to the day it was handed back to Accounts.
  { key: 'approvedToMovedToAccounts', from: 'csdApproved', to: 'movedToAccountsAt', csd: true },
  // The queue wait: handed back to Accounts, to Accounts acknowledging it.
  { key: 'movedToAccountsToReceived', from: 'movedToAccountsAt', to: 'accountsReceivedAt', csd: true },
  // Accounts' acknowledgement to whichever of Bank / Vendor / Others it was
  // sent on to -- the last stamp this application writes on a GRN.
  { key: 'receivedToForwarded', from: 'accountsReceivedAt', to: 'forwardedAt', csd: true },
  // The last leg, and the one that closes the loop: from CSD's approval to the
  // day the bank actually parted with the money.
  //
  // Measured from csdApproved rather than from the cheque date, so it answers
  // "once CSD cleared it, how long until the vendor was really paid" rather
  // than how long the cheque sat in the banking system. That makes it the only
  // stage spanning both records -- CSD's own stamp at one end, the bank
  // statement at the other. It runs alongside the Accounts hand-back rather
  // than after it -- the bank can clear a cheque before or after Accounts
  // finishes with the paperwork -- so it still measures from csdApproved
  // rather than from forwardedAt.
  //
  // Null unless BOTH ends exist: a GRN CSD have not approved has no start, and
  // one whose cheque bounced or is in no statement has no end. A returned
  // cheque never cleared, so there is nothing to measure.
  { key: 'approvedToClearance', from: 'csdApproved', to: 'chequeClearanceDate', derived: true },
];

/**
 * The stages whose dates come off the source report, and so are the only ones
 * worth checking for transcription mistakes. The CSD stamps are written by this
 * application and the clearance date is read off the bank statement; neither
 * can be corrected at source, because neither has one.
 */
const sourceStages = (stages) => stages.filter((stage) => !stage.csd && !stage.derived);

/**
 * The whole run, first checkpoint to last.
 *
 * Still PR to Cheque, not PR to Approved: this is the payment cycle, and it is
 * complete when the vendor is paid. The CSD handover is what happens to the
 * paperwork afterwards, and stretching the headline figure over it would move a
 * number people already read against a target.
 */
export const END_TO_END = { key: 'prToCheque', from: 'indentDate', to: 'chqDate' };

/**
 * The seven source checkpoints, for the era check.
 *
 * The three CSD stamps are deliberately absent. They are recorded when the
 * button is pressed -- always now -- so on a report run over an older month
 * they would sit years outside the batch's era and every sent row would be
 * flagged as a mistyped date.
 */
export const STAGE_DATES = [
  'indentDate', 'poDate', 'securityDate', 'grnDate', 'billToAudit', 'billHandOverToAcc', 'chqDate',
];

/** The four CSD checkpoints, for the per-row table. */
export const CSD_DATES = ['sentToCsd', 'csdReceived', 'csdApproved', 'csdRejected'];

/**
 * A chain: the stages a bill runs through, the figure that sums the run up, and
 * the checkpoints the era check reads.
 *
 * The hospitals' is the three lists above, and it is what every function below
 * measures unless it is handed another -- so a caller that names none gets
 * exactly what it always did.
 */
export const HOSPITAL_CHAIN = { stages: STAGES, endToEnd: END_TO_END, stageDates: STAGE_DATES };

/** The three stages ahead of the GRN, which a pharmacy purchase does not have. */
const BEFORE_GRN = new Set(['prToPo', 'poToSecurity', 'securityToGrn']);

/**
 * The OP Pharmacies' chain: the hospitals' from the GRN onward.
 *
 * A pharmacy purchase has no purchase request, purchase order or security gate
 * to date, so its run starts at the GRN -- and the headline figure with it, GRN
 * to Cheque. The stages kept are the very objects above rather than copies, so
 * the two chains cannot drift apart on what a stage measures between.
 *
 * Where each date comes from is routes/phResults.js's business (see
 * TURNAROUND_DATES there); this only names the fields.
 */
export const PHARMACY_CHAIN = {
  stages: STAGES.filter((stage) => !BEFORE_GRN.has(stage.key)),
  endToEnd: { key: 'grnToCheque', from: 'grnDate', to: 'chqDate' },
  stageDates: ['grnDate', 'billToAudit', 'billHandOverToAcc', 'chqDate'],
};

/** CSD's own three steps, which a chain has none of once they are switched off. */
const CSD_OWN_STAGES = new Set(['receivedToApproved', 'approvedToMovedToAccounts', 'movedToAccountsToReceived']);

/**
 * What stands in their place: the two stages either side of them, measured to
 * and from the one stamp that is left between sending a GRN to CSD and sending
 * it on -- Accounts receiving it.
 *
 * sentToAccountsReceived is the whole of what CSD's steps used to divide: from
 * the day it was sent to the day Accounts had it back. And the clearance leg
 * starts at that same acknowledgement, since there is no approval to start it
 * from: it is the one thing that now says the cheque is released. Not the
 * cheque date and not forwardedAt, for the reasons approvedToClearance gives
 * above -- neither answers how long the vendor waited once it was cleared to go.
 */
const DIRECT_STAGES = {
  csdToReceived: { key: 'sentToAccountsReceived', from: 'sentToCsd', to: 'accountsReceivedAt', csd: true },
  approvedToClearance: {
    key: 'accountsReceivedToClearance',
    from: 'accountsReceivedAt',
    to: 'chequeClearanceDate',
    derived: true,
  },
};

/**
 * A chain with the CSD steps switched off (services/csdSteps.js): the same run,
 * without the three stages only CSD's own answers could measure, and with the
 * two beside them re-anchored -- each in the place of the stage it replaces, so
 * the report's columns keep their order.
 *
 * A GRN that did go through CSD before the switch was thrown still has those
 * stamps on it; this chain simply does not measure between them. Mirrored in
 * the client's services/stages.js (chainFor), which draws the checkpoints.
 */
export function withoutCsdSteps(chain) {
  return {
    ...chain,
    stages: chain.stages
      .filter((stage) => !CSD_OWN_STAGES.has(stage.key))
      .map((stage) => DIRECT_STAGES[stage.key] ?? stage),
  };
}

export const HOSPITAL_DIRECT_CHAIN = withoutCsdSteps(HOSPITAL_CHAIN);
export const PHARMACY_DIRECT_CHAIN = withoutCsdSteps(PHARMACY_CHAIN);

/**
 * Day count for every stage of one row: `{ prToPo: 1, poToSecurity: -9, ... }`.
 * Includes the three CSD stages, which are null until the GRN has been sent.
 * A stage whose start or end date is missing is null, not zero -- "we do not
 * know" and "it took no time" are different answers.
 */
export function gapsFor(row, chain = HOSPITAL_CHAIN) {
  const gaps = {};
  for (const stage of chain.stages) gaps[stage.key] = daysBetween(row[stage.from], row[stage.to]);
  return gaps;
}

/**
 * Nearest-rank percentile over a sorted array. Deterministic and always an
 * actual observed value, so a median of day counts stays a whole number of days
 * rather than landing on x.5 between two rows.
 */
function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/**
 * Descriptive statistics for one stage across many rows.
 *
 * Median leads, not average. Two April rows carry a typo'd year (2006 for 2026)
 * which produces a 7,300-day gap, and that single row drags the Security-to-GRN
 * average from 1 day to 10.5. The median does not move. Average and p90 are
 * still reported, beside it, so the spread stays visible.
 */
function describe(values, total) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n: values.length,
    missing: total - values.length,
    backwards: values.filter((v) => v < 0).length,
    median: percentile(sorted, 0.5),
    average: values.length ? Number((values.reduce((a, c) => a + c, 0) / values.length).toFixed(1)) : null,
    p90: percentile(sorted, 0.9),
    min: sorted.length ? sorted[0] : null,
    max: sorted.length ? sorted[sorted.length - 1] : null,
  };
}

/**
 * Summarise a set of ageing rows into per-stage statistics plus the end-to-end
 * figure.
 *
 * @param {Array} rows parsed ageing rows (or DB rows with the same field names)
 * @param {object} [chain] the chain they run through; the hospitals' unless said
 * @returns {{stages: Array, overall: object}}
 */
export function summarise(rows, chain = HOSPITAL_CHAIN) {
  const total = rows.length;

  const stages = chain.stages.map((stage) => ({
    key: stage.key,
    ...describe(
      rows.map((r) => daysBetween(r[stage.from], r[stage.to])).filter((v) => v !== null),
      total,
    ),
  }));

  const endToEnd = rows
    .map((r) => daysBetween(r[chain.endToEnd.from], r[chain.endToEnd.to]))
    .filter((v) => v !== null);

  return {
    stages,
    overall: { key: chain.endToEnd.key, rows: total, ...describe(endToEnd, total) },
  };
}

const year = (iso) => (iso ? Number(String(iso).slice(0, 4)) : null);

/**
 * Rows worth correcting at source: a date so far outside the reporting era that
 * it can only be a mistyped year, or a stage that runs backwards.
 *
 * The era is derived from the data rather than hardcoded, so this keeps working
 * for any month: GRN_Date is present on every row, so its median year is the
 * year the batch belongs to. April 2026 has two rows carrying "09-04-2006" and
 * "07-04-2006" -- a slipped 2 -- which produce 7,300-day gaps.
 *
 * A row is reported once, under the worse of the two problems: an impossible
 * date is the cause of the backwards stage it produces, so listing it twice
 * would double-count the same mistake.
 */
export function dataQuality(rows, { tolerance = 2, chain = HOSPITAL_CHAIN } = {}) {
  const years = rows.map((r) => year(r.grnDate)).filter((y) => y !== null).sort((a, b) => a - b);
  const era = percentile(years, 0.5);
  const checked = sourceStages(chain.stages);

  const impossible = [];
  const backwards = [];

  for (const row of rows) {
    const outOfEra =
      era !== null &&
      chain.stageDates.some((f) => {
        const y = year(row[f]);
        return y !== null && Math.abs(y - era) > tolerance;
      });

    // Source stages only. A cheque dated after the day someone pressed Send to
    // CSD makes chequeToCsd negative, and that is an ordinary thing rather than
    // a mistake to go and correct -- the CSD stamps are recorded by this
    // application, not transcribed from a report, so there is no source to fix.
    const runsBackwards = checked.some((stage) => {
      const days = daysBetween(row[stage.from], row[stage.to]);
      return days !== null && days < 0;
    });

    if (outOfEra) impossible.push(row);
    else if (runsBackwards) backwards.push(row);
  }

  return { era, impossible, backwards };
}

/* --------------------------------------------------------------------------
   The day-range tabs.

   While exactly one span is picked on the GRN age screen ("Measure … to …"),
   tabs over the table split its rows by how many days that span took --
   0–30, 31–60, 61–90, 91–180, 181–365 and above 365 -- and pressing one lists
   only those rows. The count has to cover every page, not the fifty rows on
   screen, so the rows are bucketed here, over the whole population the
   statistics are taken from, by the same daysBetween the stages use and the
   table's span column reads (spanDays in the client).
   -------------------------------------------------------------------------- */

/**
 * The ranges, in whole days, both ends included. A count below nought (a step
 * that ends before it starts) or a missing date falls in none of them. Kept in
 * step by hand with AGE_BUCKETS in client/src/services/stages.js, which names
 * them and buckets the export's rows by the same bounds.
 */
export const AGE_BUCKETS = [
  { key: '0-30', min: 0, max: 30 },
  { key: '31-60', min: 31, max: 60 },
  { key: '61-90', min: 61, max: 90 },
  { key: '91-180', min: 91, max: 180 },
  { key: '181-365', min: 181, max: 365 },
  { key: 'over-365', min: 366, max: Infinity },
];

const AGE_BUCKET_KEYS = new Set(AGE_BUCKETS.map((bucket) => bucket.key));

/** Which range a day count falls in, by its key -- or null for none. */
export function ageBucketOf(days) {
  if (days === null || days === undefined || days < 0) return null;
  return AGE_BUCKETS.find((bucket) => days >= bucket.min && days <= bucket.max)?.key ?? null;
}

/** The checkpoints a chain measures between: the ends a span on its report can have. */
export function chainCheckpoints(chain) {
  return new Set(chain.stages.flatMap((stage) => [stage.from, stage.to]));
}

/** Every checkpoint there is, for telling a mistyped one from one a chain lacks. */
const ALL_CHECKPOINTS = chainCheckpoints(HOSPITAL_CHAIN);

/**
 * The span and range the GRN age request asks for: `spanFrom` and `spanTo`,
 * two checkpoint keys (the span the client's spanDays measures), and
 * `ageBucket`, one AGE_BUCKETS key or nothing for every row.
 *
 * Refused (400) when a value is not one this knows, so a typo cannot quietly
 * list every row. A span the chain does not measure -- one picked before the
 * CSD steps were switched off, ending at a checkpoint the shorter run no longer
 * has -- is dropped instead, as the screen drops it (spansIn): no tabs, then,
 * and no range to narrow by.
 *
 * @param {object} query the request's query, or any object with those three
 * @param {object} chain the run the report is measured over
 * @returns {{ span: {from: string, to: string} | null, bucket: string | null }}
 */
export function ageSpanParams(query, chain) {
  const from = String(query.spanFrom ?? '').trim();
  const to = String(query.spanTo ?? '').trim();
  const bucket = String(query.ageBucket ?? '').trim();
  const fail = (message) => {
    const err = new Error(message);
    err.status = 400;
    throw err;
  };
  if ((from || to) && !(ALL_CHECKPOINTS.has(from) && ALL_CHECKPOINTS.has(to))) {
    fail(`Unknown span "${from}" to "${to}".`);
  }
  if (bucket && !AGE_BUCKET_KEYS.has(bucket)) fail(`Unknown day range "${bucket}".`);
  if (bucket && !from) fail('A day range needs a span to measure.');
  const measured = chainCheckpoints(chain);
  const span = from && measured.has(from) && measured.has(to) ? { from, to } : null;
  return { span, bucket: span && bucket ? bucket : null };
}

/** Whether a row's day count for `span` falls in the range `bucket`. */
export function inAgeBucket(row, span, bucket) {
  return ageBucketOf(daysBetween(row[span.from], row[span.to])) === bucket;
}

/**
 * The tabs' figures for `span` over `rows` (the population): per range, how
 * many rows fall in it and their PayableAmount added up -- and the same over
 * every row, for the All tab. `payableAmount` is read off each row; a row
 * without one adds nothing to the amount.
 */
export function ageBuckets(rows, span) {
  const amountOf = (row) => Number(row.payableAmount ?? 0) || 0;
  const buckets = AGE_BUCKETS.map((bucket) => ({ key: bucket.key, count: 0, amount: 0 }));
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  let amount = 0;
  for (const row of rows) {
    amount += amountOf(row);
    const key = ageBucketOf(daysBetween(row[span.from], row[span.to]));
    if (!key) continue;
    const bucket = byKey.get(key);
    bucket.count += 1;
    bucket.amount += amountOf(row);
  }
  return { all: { count: rows.length, amount }, buckets };
}
