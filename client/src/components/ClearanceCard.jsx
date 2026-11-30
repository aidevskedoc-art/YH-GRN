import { CHEQUE_PREPARED_TAB, clearanceCardFigures, tabTitle } from '../services/resultsViews.js';
import { singlePress } from '../services/press.js';
import { formatAmount } from './ResultsTable.jsx';

/**
 * One of the Cheque Prepared section's cards -- Cheque Cleared, Uncleared or
 * Stale (CLEARANCE_CARDS in services/resultsViews.js): where that section's
 * cheques stand with the bank.
 *
 * Pressing it narrows the table to it (`onSelect` with its `clearance`), and
 * pressing it again keeps it there: the section's own card at the head of the
 * row is the way back to every row, as on every other row of cards.
 *
 * `figures` is the cheque-clearance answer, or null until it arrives -- the
 * card reads "…" until then rather than a zero that is not one. Cheques lead
 * on Cheque view and GRNs on GRN view, the other count on the line below, as
 * on the Accounts row (see clearanceCardFigures).
 *
 * Shared by the results screen, the Accounts Department and the OP Pharmacy
 * screens, which show the same section.
 */
export default function ClearanceCard({ card, figures, byCheque, selected, onSelect }) {
  const active = selected === card.clearance;
  const { value, amount, sub } = clearanceCardFigures(card, figures, byCheque);
  return (
    <button
      type="button"
      className={`card stat stat--${card.tone}${active ? ' is-active' : ''}`}
      onClick={singlePress(() => onSelect(card.clearance))}
      aria-pressed={active}
      title={tabTitle(
        figures ? `${card.hint} — ${sub}` : card.hint,
        active
          ? `Showing ${card.label} only — press ${CHEQUE_PREPARED_TAB.label} for every row`
          : `Show only the ${card.label} rows`,
      )}
    >
      <div className="stat__label">{card.label}</div>
      <div className="stat__value">{figures ? value.toLocaleString('en-IN') : '…'}</div>
      <div className="stat__amount">₹ {figures ? formatAmount(amount) : '…'}</div>
      <div className="stat__hint">{figures ? sub : card.hint}</div>
    </button>
  );
}
