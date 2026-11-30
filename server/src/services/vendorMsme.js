/**
 * A vendor's details off the Vendor Master, for the four columns every GRN
 * table carries beside its vendor -- MSME No, MSME Status, Inter and Supply
 * Type -- on Total GRNS, Pending, Accounts, BPAD, the PR-to-Bank ageing and
 * the CS Department queue, and in their exports.
 *
 * Read off the Vendor Master (vendor_master): every vendor the HIS vendor
 * master has ever listed, with its latest details, filled by each HIS vs FOCUS
 * Reco (services/vendorMaster.js). The HIS vendor master is the correct data,
 * and the vendor master and the GRN report both come out of HIS, so the codes
 * are the same codes -- 437 of the 438 vendors on the GRNs are on it. A vendor
 * a later file leaves out keeps the number and MSME Status it last had, where
 * the latest reco alone would have forgotten them.
 *
 * Looked up on every read, never copied onto a GRN: a new reco, or an Inter or
 * Supply Type changed on the Vendor Master screen, shows on every GRN of that
 * vendor -- stored or still to be uploaded -- with the next request.
 *
 * One definition, used by every route that lists GRNs, so the tables cannot
 * disagree about a vendor.
 */

/**
 * The master's key for the vendor code in `vendorCodeSql`, keyed the way the
 * master keys it (codeKey in services/msmeReco.js): runs of whitespace folded
 * to one space, trimmed, upper-cased. code_key is unique, so each lookup below
 * is one index probe.
 */
function codeKeyOf(vendorCodeSql) {
  return `upper(btrim(regexp_replace(${vendorCodeSql}, '\\s+', ' ', 'g')))`;
}

/**
 * The code the Vendor Master has a pharmacy vendor under, as SQL -- what OP
 * Pharmacy's routes hand every lookup below as `vendorCodeSql`.
 *
 * A pharmacy GRN carries two codes for its vendor: Code, the pharmacy system's
 * own (`codeSql`), and FocusCode, the accounts system's (`focusCodeSql`). Code
 * is the one a vendor is looked up by. The master does not have every vendor
 * under it, though: of the 131 on the April-September 2026 purchase register
 * it has 33 under their Code ("10100087") and nearly all the rest under their
 * Focus code alone ("JAYA000009"), which is HIS's own code for them. So a
 * vendor whose Code the master has no row for is looked up by its Focus code
 * instead, rather than read as a vendor the master does not have. Where the
 * master has both, Code answers.
 *
 * To look a vendor up by its Code and nothing else, return `codeSql` here.
 */
export function phVendorCode(codeSql, focusCodeSql) {
  return `(CASE WHEN EXISTS (SELECT 1 FROM vendor_master vc WHERE vc.code_key = ${codeKeyOf(codeSql)})
                THEN ${codeSql} ELSE ${focusCodeSql} END)`;
}

/**
 * The MSME number lookup, as SQL, for the vendor code in `vendorCodeSql`.
 *
 * NULL when the Vendor Master has no row for the vendor, '' when it has one
 * with no MSME number, and the number otherwise; msmeFields below turns that
 * into what the column says. msme_no is stored cleaned -- a placeholder such as
 * "NA" or "-" is NULL -- so "has a number" means a real one.
 *
 * A scalar subquery rather than a join, for the page: it is not needed to sort
 * or filter, so Postgres evaluates it after the LIMIT, for the rows being
 * returned only -- the way the Account No lookup (branchAccountNo) already
 * works. An export asks for every row and pays one probe each.
 */
export function vendorMsmeNo(vendorCodeSql) {
  return `(
    SELECT COALESCE(vm.msme_no, '')
    FROM vendor_master vm
    WHERE vm.code_key = ${codeKeyOf(vendorCodeSql)}
  )`;
}

/**
 * The vendor's MSME Status, worked out from its ENTERPRISE_TYPE and
 * ENTERPRISE_ACTIVITY (msmeStatusOf in services/vendorMaster.js): one of
 * MSME_STATUS_LABELS' keys, or NULL when the master has no row for the vendor.
 * A scalar subquery for the same reason as vendorMsmeNo.
 */
export function vendorMsmeStatus(vendorCodeSql) {
  return `(SELECT vm.msme_status FROM vendor_master vm WHERE vm.code_key = ${codeKeyOf(vendorCodeSql)})`;
}

/**
 * The vendor's Inter and Supply Type, picked on the Vendor Master screen:
 * NO / YES and REGULAR / STENTS, or NULL when the master has no row for the
 * vendor. Scalar subqueries for the same reason as vendorMsmeNo.
 *
 * vendorInter is exported for the Cheque Not Required card, which counts an
 * Inter vendor's bills as needing no cheque (routes/results.js).
 */
export function vendorInter(vendorCodeSql) {
  return `(SELECT vm.inter FROM vendor_master vm WHERE vm.code_key = ${codeKeyOf(vendorCodeSql)})`;
}

// Exported for the Cheque Not Prepared section's Stents / Regular breakdown
// (routes/results.js), which groups by it.
export function vendorSupplyType(vendorCodeSql) {
  return `(SELECT vm.supply_type FROM vendor_master vm WHERE vm.code_key = ${codeKeyOf(vendorCodeSql)})`;
}

/**
 * All four lookups as select-list entries, for the vendor code in
 * `vendorCodeSql`, named as vendorFields reads them. The one thing a GRN query
 * adds to carry the four columns.
 */
export function vendorColumns(vendorCodeSql) {
  return `${vendorMsmeNo(vendorCodeSql)} AS vendor_msme_no,
         ${vendorMsmeStatus(vendorCodeSql)} AS vendor_msme_status,
         ${vendorInter(vendorCodeSql)} AS vendor_inter,
         ${vendorSupplyType(vendorCodeSql)} AS vendor_supply_type`;
}

/**
 * The MSME Statuses as vendor_master.msme_status stores them and the MSME
 * dropdown sends them, with how each reads -- the Status column of Accounts'
 * "MSME - category" table.
 */
export const MSME_STATUS_LABELS = {
  ELIGIBLE: 'MSME - Eligible',
  NOT_ELIGIBLE: 'MSME - Not Eligible',
  NON_MSME: 'Non-MSME',
};

/**
 * What the two MSME columns say, from the two lookups' values.
 *
 * MSME No is the number, when the vendor has one. MSME Status goes by the
 * vendor's ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY alone, not by the number.
 * A vendor the Vendor Master has no row for gets null for both -- that says
 * nothing either way, and calling it Non-MSME would be a claim the data does
 * not make.
 */
export function msmeFields(msmeNo, msmeStatus) {
  return {
    msmeNo: msmeNo || null,
    msmeStatus: MSME_STATUS_LABELS[msmeStatus] ?? null,
  };
}

/** How Inter and Supply Type read, as the Vendor Master screen writes them. */
const INTER_LABELS = { NO: 'No', YES: 'Yes' };
const SUPPLY_TYPE_LABELS = { REGULAR: 'Regular', STENTS: 'Stents' };

/**
 * The four columns, from a row carrying vendorColumns: msmeNo, msmeStatus,
 * inter and supplyType, each null for a vendor the Vendor Master has no row
 * for.
 */
export function vendorFields(r) {
  return {
    ...msmeFields(r.vendor_msme_no, r.vendor_msme_status),
    inter: INTER_LABELS[r.vendor_inter] ?? null,
    supplyType: SUPPLY_TYPE_LABELS[r.vendor_supply_type] ?? null,
  };
}

/**
 * The MSME dropdown's choice as the request carries it (`msme`), as one of
 * MSME_STATUS_LABELS' keys -- or null for anything else, which is every
 * vendor. Shared with the Vendor Master screen's own dropdown
 * (routes/vendorMaster.js).
 */
export function msmeChoice(value) {
  const wanted = String(value ?? '').trim().toUpperCase();
  return Object.hasOwn(MSME_STATUS_LABELS, wanted) ? wanted : null;
}

/**
 * The MSME dropdown on every GRN screen, as a WHERE clause -- or null for
 * every vendor.
 *
 * `value` is the dropdown's choice as the request carries it (see msmeChoice):
 * ELIGIBLE, NOT_ELIGIBLE or NON_MSME. It asks exactly what the MSME Status
 * column answers, off the same stored status, so the rows it keeps are the rows
 * that column labels so. A vendor the Vendor Master has no row for has no
 * status, and so is in no choice -- only in "All vendors".
 *
 * EXISTS rather than comparing the scalar lookup, for the planner's estimate --
 * see supplyTypeFilter below. No parameter to push: the value is one of a
 * closed set, checked above.
 */
export function msmeFilter(value, vendorCodeSql) {
  const wanted = msmeChoice(value);
  if (!wanted) return null;
  return `EXISTS (SELECT 1 FROM vendor_master vms
                   WHERE vms.code_key = ${codeKeyOf(vendorCodeSql)} AND vms.msme_status = '${wanted}')`;
}

/**
 * The Supply Type choices a GRN list can be narrowed to -- the Stents and
 * Regular cards on the Cheque Not Prepared section, and NONE for a vendor the
 * Vendor Master has no row for, so the cards can add up to the section.
 */
export const SUPPLY_TYPE_CHOICES = new Set(['STENTS', 'REGULAR', 'NONE']);

/**
 * One of SUPPLY_TYPE_CHOICES as a WHERE clause, for the vendor code in
 * `vendorCodeSql` -- or null for anything else, which narrows nothing. Callers
 * refuse an unknown value first (400), so a typo cannot quietly widen a list.
 *
 * EXISTS rather than `(scalar lookup) = 'STENTS'`: the planner reads the
 * semi-join's selectivity from the table, where it would guess one row in two
 * hundred for the comparison -- the kind of misestimate that once turned a
 * results query into a nested loop (see NO_CHEQUE in routes/results.js).
 *
 * No parameter to push: the value is one of a closed set, spelled here.
 */
export function supplyTypeFilter(value, vendorCodeSql) {
  const wanted = String(value ?? '').trim().toUpperCase();
  const key = codeKeyOf(vendorCodeSql);
  if (wanted === 'NONE') return `NOT EXISTS (SELECT 1 FROM vendor_master vs WHERE vs.code_key = ${key})`;
  if (wanted !== 'STENTS' && wanted !== 'REGULAR') return null;
  return `EXISTS (SELECT 1 FROM vendor_master vs WHERE vs.code_key = ${key} AND vs.supply_type = '${wanted}')`;
}
