/**
 * The activity log: who did what, and when.
 *
 * Every route that changes something calls logActivity once the change has
 * gone through. The log is for monitoring, not part of the action, so writing
 * it can never fail the request: errors are caught here and printed, and the
 * write is not awaited by the response.
 *
 * Read by the Activity logs screen through routes/logs.js.
 */
import { query } from '../db/pool.js';

/** How long an entry is kept before purgeOldLogs removes it. */
export const RETENTION_DAYS = 90;

/** The groups the screen's cards and category filter divide the log into. */
export const CATEGORIES = [
  { key: 'UPLOAD', label: 'Uploads' },
  { key: 'CSD', label: 'CSD' },
  { key: 'ACCOUNTS', label: 'Accounts' },
  { key: 'RECORDS', label: 'Records' },
  { key: 'DATES', label: 'Date corrections' },
  { key: 'USERS', label: 'Users' },
  { key: 'CONFIG', label: 'Configuration' },
  { key: 'MSME', label: 'HIS vs FOCUS Reco' },
  { key: 'VENDOR_MASTER', label: 'Vendor Master' },
];

/**
 * Every action the log records, with the wording the screen shows and the
 * category it is filed under. The one list both the writer and the screen read.
 *
 * `pharmacy` marks OP Pharmacy's own actions, which the screen's Select View
 * shows as a log of their own -- see PHARMACY_ACTIONS below.
 */
export const ACTIONS = {
  UPLOAD: { label: 'Uploaded reports', category: 'UPLOAD' },
  // No longer written -- uploads and their files cannot be deleted now -- but
  // kept so the entries logged while they could still read as what they were.
  UPLOAD_DELETE: { label: 'Deleted upload', category: 'UPLOAD' },
  UPLOAD_FILE_DELETE: { label: 'Deleted uploaded file', category: 'UPLOAD' },
  CSD_SEND: { label: 'Sent to CSD', category: 'CSD' },
  CSD_STAGE: { label: 'Moved CSD stage', category: 'CSD' },
  CSD_TAKE_BACK: { label: 'Took back from CSD', category: 'CSD' },
  CSD_DELETE: { label: 'Deleted CSD record', category: 'CSD' },
  RECORDS_SEND: { label: 'Sent to Records', category: 'RECORDS' },
  RECORDS_TAKE_BACK: { label: 'Took back from Records', category: 'RECORDS' },
  ACCOUNTS_RECEIVE: { label: 'Accounts received', category: 'ACCOUNTS' },
  ACCOUNTS_FORWARD: { label: 'Accounts forwarded', category: 'ACCOUNTS' },
  CSD_DATES: { label: 'Corrected CSD dates', category: 'DATES' },
  AGEING_DATES: { label: 'Corrected stage dates', category: 'DATES' },
  // Cheque No, Cheque Date or PaymentDocNo typed over on an Accounts row --
  // PATCH /api/ageing/:id/cheque in routes/results.js.
  CHEQUE_EDIT: { label: 'Edited cheque details', category: 'DATES' },
  USER_CREATE: { label: 'Created user', category: 'USERS' },
  USER_UPDATE: { label: 'Updated user', category: 'USERS' },
  USER_PASSWORD: { label: 'Reset password', category: 'USERS' },
  USER_DELETE: { label: 'Deleted user', category: 'USERS' },
  BRANCH_CREATE: { label: 'Added branch', category: 'CONFIG' },
  BRANCH_UPDATE: { label: 'Updated branch', category: 'CONFIG' },
  BRANCH_DELETE: { label: 'Deleted branch', category: 'CONFIG' },
  // The CSD steps switch on the Configuration screen -- services/csdSteps.js.
  CSD_STEPS_UPDATE: { label: 'Switched CSD steps', category: 'CONFIG' },
  // OP Pharmacy's own upload and branches -- routes/phBatches.js and
  // routes/phConfig.js. Filed under the same two categories as the hospitals',
  // told apart by their wording, and marked `pharmacy` so the screen can show
  // them as OP Pharmacy's log.
  PH_UPLOAD: { label: 'Uploaded pharmacy reports', category: 'UPLOAD', pharmacy: true },
  PH_BRANCH_CREATE: { label: 'Added pharmacy branch', category: 'CONFIG', pharmacy: true },
  PH_BRANCH_UPDATE: { label: 'Updated pharmacy branch', category: 'CONFIG', pharmacy: true },
  PH_BRANCH_DELETE: { label: 'Deleted pharmacy branch', category: 'CONFIG', pharmacy: true },
  // ...and OP Pharmacy's own CSD steps switch, on Ph-Configuration.
  PH_CSD_STEPS_UPDATE: { label: 'Switched pharmacy CSD steps', category: 'CONFIG', pharmacy: true },
  // OP Pharmacy's own CSD queue -- routes/phCsd.js. Filed under CSD with the
  // hospitals', and told apart by their wording.
  PH_CSD_SEND: { label: 'Sent pharmacy GRN to CSD', category: 'CSD', pharmacy: true },
  PH_CSD_STAGE: { label: 'Moved pharmacy CSD stage', category: 'CSD', pharmacy: true },
  PH_CSD_TAKE_BACK: { label: 'Took pharmacy GRN back from CSD', category: 'CSD', pharmacy: true },
  PH_CSD_DELETE: { label: 'Deleted pharmacy CSD record', category: 'CSD', pharmacy: true },
  // ...and a stamp's day put right from the pharmacy GRN age report.
  PH_CSD_DATES: { label: 'Corrected pharmacy CSD dates', category: 'DATES', pharmacy: true },
  // ...and its cheque details typed over on Ph-Accounts -- routes/phAgeing.js.
  PH_CHEQUE_EDIT: { label: 'Edited pharmacy cheque details', category: 'DATES', pharmacy: true },
  // ...and its Records filing -- routes/phRecords.js.
  PH_RECORDS_SEND: { label: 'Sent pharmacy GRN to Records', category: 'RECORDS', pharmacy: true },
  PH_RECORDS_TAKE_BACK: { label: 'Took pharmacy GRN back from Records', category: 'RECORDS', pharmacy: true },
  // ...and Accounts' two moves once CSD hand one back -- routes/phAccountsReturns.js.
  PH_ACCOUNTS_RECEIVE: { label: 'Accounts received pharmacy GRN', category: 'ACCOUNTS', pharmacy: true },
  PH_ACCOUNTS_FORWARD: { label: 'Accounts forwarded pharmacy GRN', category: 'ACCOUNTS', pharmacy: true },
  MSME_RECO_RUN: { label: 'Ran HIS vs FOCUS reco', category: 'MSME' },
  // One file uploaded with nothing on file for the other side to reconcile it
  // against: kept for when it comes, and an HIS file applied to the Vendor Master.
  MSME_FILE_KEPT: { label: 'Uploaded HIS vs FOCUS file', category: 'MSME' },
  // No longer written -- a reco run cannot be deleted now -- but kept so the
  // entries logged while it could still read as what they were.
  MSME_RECO_DELETE: { label: 'Deleted HIS vs FOCUS reco', category: 'MSME' },
  // Anything changed on the Vendor Master screen: Supply Type or Inter picked,
  // the Address saved, or a row's values edited -- one entry per save.
  VENDOR_UPDATE: { label: 'Updated vendor', category: 'VENDOR_MASTER' },
  // No longer written -- VENDOR_UPDATE covers Supply Type now, with Inter --
  // but kept so the entries logged before it read as what they were.
  VENDOR_SUPPLY_TYPE: { label: 'Set vendor supply type', category: 'VENDOR_MASTER' },
};

/**
 * The deletions the Activity logs screen's Deleted card gathers: uploads and
 * their files, HIS vs FOCUS reco runs, accounts and branches -- each logged with a
 * full record of what was removed. CSD deletions are logged too but are not
 * part of this view.
 */
export const DELETE_ACTIONS = [
  'UPLOAD_DELETE',
  'UPLOAD_FILE_DELETE',
  'MSME_RECO_DELETE',
  'USER_DELETE',
  'BRANCH_DELETE',
  'PH_BRANCH_DELETE',
];

/**
 * OP Pharmacy's own actions: every entry of ACTIONS marked `pharmacy`. What
 * the Activity logs screen's Select View divides the log by -- these are its
 * Pharmacy logs, and every other entry is its Hospital logs: the hospitals'
 * GRN work, and with it the entries that belong to neither side (accounts,
 * the vendor screens), which is where they have always been read.
 *
 * Read off the action rather than stored on the row, so the entries written
 * before the screen had two views fall into the right one with nothing to
 * migrate.
 */
export const PHARMACY_ACTIONS = Object.keys(ACTIONS).filter((key) => ACTIONS[key].pharmacy);

/**
 * Record one action by the signed-in user on `req`.
 *
 * `target` is what was acted on, as a person would search for it -- a GRN
 * number, a username, a branch code, an upload's name. `summary` is one
 * readable sentence. `details` is anything else worth keeping (from/to
 * stages, remarks, changed fields); never a password.
 *
 * Returns nothing and never throws.
 */
export function logActivity(req, { action, target = null, summary, details = null }) {
  const entry = ACTIONS[action];
  if (!entry) {
    console.error(`activity log: unknown action "${action}"`);
    return;
  }
  const user = req.user || {};
  query(
    `INSERT INTO activity_logs (user_id, username, user_name, action, category, target, summary, details, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      user.id ?? null,
      user.username ?? null,
      user.full_name ?? null,
      action,
      entry.category,
      target == null ? null : String(target),
      summary || entry.label,
      details ? JSON.stringify(details) : null,
      req.ip ?? null,
    ],
  ).catch((err) => console.error('activity log: could not write entry:', err.message));
}

/** Delete entries older than RETENTION_DAYS. Never throws. */
export async function purgeOldLogs() {
  try {
    const { rowCount } = await query(
      `DELETE FROM activity_logs WHERE created_at < NOW() - make_interval(days => $1)`,
      [RETENTION_DAYS],
    );
    return rowCount;
  } catch (err) {
    console.error('activity log: purge failed:', err.message);
    return 0;
  }
}

/**
 * Only the fields that actually changed between two plain objects, as
 * `{ field: { from, to } }` -- or null when nothing did. For the "updated"
 * entries, so a log line says what was changed rather than repeating the row.
 */
export function changedFields(before, after, fields) {
  const changes = {};
  for (const field of fields) {
    const from = before?.[field] ?? null;
    const to = after?.[field] ?? null;
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from, to };
  }
  return Object.keys(changes).length > 0 ? changes : null;
}
