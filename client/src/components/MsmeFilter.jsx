/**
 * The MSME dropdown, first in the toolbar above the table on every GRN screen
 * -- the results screen's sections, the Accounts Department and the CS
 * Department queue -- just ahead of each view's own filter dropdown, and drawn
 * the same compact way. The Vendor Master screen has it too.
 *
 * Unlike the dropdown beside it, which is about one view, it is a scope: it
 * narrows the rows, the cards and their counts, and the Excel export together.
 * The server does the narrowing (msmeFilter in services/vendorMsme.js), off the
 * same stored status the MSME Status column reads, so choosing MSME - Eligible
 * keeps exactly the rows that column calls MSME - Eligible.
 *
 * The status is worked out from the vendor's ENTERPRISE_TYPE and
 * ENTERPRISE_ACTIVITY in the Vendor Master (msmeStatusOf in
 * services/vendorMaster.js on the server). A vendor the Vendor Master has no
 * row for has none -- its MSME Status reads as a dash -- so it shows under All
 * vendors only.
 *
 * `value` is '' for every vendor, or one of the keys below; they are the values
 * the server's `msme` parameter takes, and the labels are the ones the MSME
 * Status column shows.
 */
export const MSME_OPTIONS = [
  { value: 'ELIGIBLE', label: 'MSME - Eligible' },
  { value: 'NOT_ELIGIBLE', label: 'MSME - Not Eligible' },
  { value: 'NON_MSME', label: 'Non-MSME' },
];

export default function MsmeFilter({ value, onChange }) {
  return (
    <select
      className="field__input stage-filter"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Filter by MSME status"
      title="Show the vendors of one MSME Status only, by their ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY in the Vendor Master"
    >
      <option value="">All vendors</option>
      {MSME_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
