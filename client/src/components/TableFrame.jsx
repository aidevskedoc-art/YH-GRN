/**
 * A table's scroll box -- `.table-wrap` -- with a loader over it while its rows
 * are being asked for again.
 *
 * A screen shows the Loading pill in the middle of the window only until its
 * first rows arrive. After that, a filter, a card, a page or a sort asks again
 * with the old rows left up, so the table does not blink empty on every press
 * -- and with nothing else on screen changing, a slow answer read as the press
 * having done nothing. So while `loading`, the table says so itself: the rows
 * on hand dim and stop taking clicks, since they are about to be replaced; a
 * bar sweeps along its top edge; and "Loading…" stands in the middle of the
 * box. See .table-frame in styles.css, which holds it back a beat so an answer
 * that comes at once does not flash it.
 *
 * Drawn over the box rather than inside it: the box is what scrolls (see
 * .table-wrap--sticky), and a loader inside would scroll away with the rows.
 *
 * `sticky` is .table-wrap--sticky -- the box that scrolls inside itself under a
 * header that stays put, which every long table has. `className` adds to the
 * box's own classes.
 */
export default function TableFrame({ loading = false, sticky = true, className = '', children }) {
  const wrapClass = ['table-wrap', sticky && 'table-wrap--sticky', className].filter(Boolean).join(' ');
  return (
    <div className={`table-frame${loading ? ' is-loading' : ''}`} aria-busy={loading || undefined}>
      <div className={wrapClass}>{children}</div>
      {loading && (
        <div className="table-loader" role="status">
          <span className="table-loader__pill">Loading…</span>
        </div>
      )}
    </div>
  );
}
