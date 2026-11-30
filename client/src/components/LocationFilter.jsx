import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { IconChevronDown } from './icons.jsx';

/** Whether a Location choice narrows nothing: All locations, no branch ticked. */
export function allLocations(value) {
  return !value || value.length === 0;
}

/** The branches ticked, for a sentence: "SECUNDERABAD, HITECH CITY". */
export function locationsText(value) {
  return [].concat(value ?? []).join(', ');
}

/**
 * The Location picker, on the results and CSD screens.
 *
 * Its options are the branches from the configuration screen, not the raw
 * Location text of any report. The GRN report writes a branch inside a longer
 * string -- "YASHODA HEALTHCARE SERVICES LIMITED, SECUNDERABAD" -- and the
 * ageing report does not write it at all, filing rows under a DivisionCode
 * instead; the configuration is the one place those two spellings are written
 * down as the same place. So the picker offers the place, and the server
 * turns the name back into both spellings (see branchPick).
 *
 * One branch or several: a tick box for each in a list under the control, and
 * the page shows the rows of every branch ticked -- a row is in if any one of
 * them claims it. `value` is the names ticked, in the list's order, and
 * `onChange` is handed the next list; [] is All locations, nothing narrowed,
 * which is where every screen starts. Each tick applies at once, as choosing
 * an option of the dropdown this replaced did, so the figures behind the list
 * follow it while it stays open.
 *
 * A popover of tick boxes rather than a native <select multiple>, which takes
 * Ctrl held down to add a second branch and is drawn as a box of rows rather
 * than a dropdown. It goes away the way Export Excel's list does (see
 * ExportMenu.jsx): a press outside it, the focus tabbing out of it, or Escape,
 * which hands the focus back to the control.
 *
 * Only the ticked branches are offered while any are ticked on the
 * configuration screen. Ticking there is what scopes these screens, so an
 * unticked branch has no rows on them at all, and offering it would be
 * offering a guaranteed empty table. With nothing ticked nothing is scoped, and
 * every configured branch is a real choice.
 *
 * The list is fetched here rather than passed in, because every screen wants
 * the same list and none has any other use for it. It is small, cached by the
 * browser like any other GET, and a failure to load it is not worth an error
 * banner on a page whose figures are fine -- the control simply goes quiet.
 *
 * An account confined to one branch gets that branch and nothing else, with no
 * "All locations" to go back to. The confinement is enforced on the server --
 * every query behind these screens carries it, whatever the picker says -- so
 * this is not the guard; it is the control telling the truth about what the
 * screen can show, rather than offering choices that would all return the same
 * rows.
 *
 * `load` is which configuration the branches are read from, and `screen` what
 * that screen is called: the hospitals' by default. The CS Department screen
 * passes the pharmacies' while it is showing their queue, whose branches are
 * Ph-Configuration's and are chosen by their Unit name.
 */
export default function LocationFilter({ value, onChange, load = api.listBranches, screen = 'Configuration' }) {
  const { user } = useAuth();
  const confinedTo = user?.branchLocation ?? null;

  const [locations, setLocations] = useState(null);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const firstBoxRef = useRef(null);
  const captionId = useId();
  const buttonId = useId();
  const panelId = useId();

  // The names ticked, blanks dropped -- so a lone '' reads as All locations.
  const picked = [].concat(value ?? []).filter(Boolean);

  useEffect(() => {
    // Nothing to choose from when the account is tied to one branch, so the
    // list is not worth a request.
    if (confinedTo) return undefined;
    let alive = true;
    // The list on hand is the other configuration's once `load` changes.
    setLocations(null);
    load()
      .then(({ branches }) => {
        if (!alive) return;
        const inScope = branches.some((b) => b.isSelected)
          ? branches.filter((b) => b.isSelected)
          : branches;
        // By name, deduplicated: two branch codes can share a location, and the
        // filter means the place rather than either of the codes under it.
        const names = [...new Set(inScope.map((b) => b.location).filter(Boolean))];
        names.sort((a, b) => a.localeCompare(b));
        setLocations(names);
      })
      .catch(() => {
        if (alive) setLocations([]);
      });
    return () => {
      alive = false;
    };
  }, [confinedTo, load]);

  // Closed by what closes Export Excel's list, listened for only while open:
  // a press outside it, the focus moving out of it, and Escape -- which hands
  // the focus back to the control when it was in the list.
  useEffect(() => {
    if (!open) return undefined;
    const outside = (target) => Boolean(wrapRef.current && !wrapRef.current.contains(target));
    const onPress = (e) => {
      if (outside(e.target)) setOpen(false);
    };
    const onFocus = (e) => {
      if (outside(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const active = document.activeElement;
      const inside = !active || active === document.body || Boolean(wrapRef.current?.contains(active));
      setOpen(false);
      if (inside) buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', onPress);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPress);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Into the list as it opens, so the keyboard can tick from there.
  useEffect(() => {
    if (open) firstBoxRef.current?.focus();
  }, [open]);

  const empty = locations !== null && locations.length === 0 && picked.length === 0;

  // No branches to offer: nothing to open.
  useEffect(() => {
    if (empty) setOpen(false);
  }, [empty]);

  if (confinedTo) {
    return (
      <label className="picker">
        <span className="picker__label">Location</span>
        <select
          className="field__input picker__input"
          value={confinedTo}
          disabled
          title={`This account sees ${confinedTo} only.`}
          onChange={() => {}}
        >
          <option value={confinedTo}>{confinedTo}</option>
        </select>
      </label>
    );
  }

  const list = locations ?? [];
  // A location ticked before its branch was unticked or deleted would
  // otherwise vanish from the list while still narrowing the page, which reads
  // as the page having gone wrong. Kept, ticked, at the foot of the list until
  // it is unticked.
  const options = [...list, ...picked.filter((name) => !list.includes(name))];
  const ticked = new Set(picked);

  /** Tick or untick one branch -- the next list in the list's own order, whatever order they were ticked in. */
  function toggle(name) {
    const next = new Set(ticked);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onChange(options.filter((option) => next.has(option)));
  }

  /** All locations: every tick taken off. */
  function clearAll() {
    if (picked.length > 0) onChange([]);
  }

  const shown =
    picked.length === 0 ? 'All locations' : picked.length === 1 ? picked[0] : `${picked.length} locations`;

  return (
    /* A labelled control, not a bare dropdown. It sits in the page head beside
       the upload selector -- the two together are the answer to "what am I
       looking at", which is a question worth naming rather than leaving to be
       inferred from whatever happens to be showing in the box. A div rather
       than the label the other pickers are: the list of tick boxes opens
       inside it, and a label cannot hold labels of its own. */
    <div className="picker">
      <span className="picker__label" id={captionId}>
        Location
      </span>
      <div className="loc-menu" ref={wrapRef}>
        <button
          ref={buttonRef}
          id={buttonId}
          type="button"
          className={`field__input picker__input loc-menu__toggle${open ? ' is-open' : ''}`}
          onClick={() => setOpen((was) => !was)}
          disabled={empty}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-labelledby={`${captionId} ${buttonId}`}
          title={
            empty
              ? `No branches configured yet — add them on the ${screen} screen.`
              : picked.length === 0
                ? 'Show one or more branches only'
                : `Showing ${locationsText(picked)}`
          }
        >
          <span className="loc-menu__value">{shown}</span>
          <IconChevronDown size={14} />
        </button>

        {open && (
          <div className="loc-menu__panel" id={panelId} role="dialog" aria-label="Choose the locations to show">
            <ul className="loc-menu__list">
              <li className="loc-menu__all">
                <label className={`loc-menu__item${picked.length === 0 ? ' is-on' : ''}`}>
                  <input ref={firstBoxRef} type="checkbox" checked={picked.length === 0} onChange={clearAll} />
                  All locations
                </label>
              </li>
              {locations === null && <li className="loc-menu__note">Loading…</li>}
              {options.map((name) => {
                const on = ticked.has(name);
                return (
                  <li key={name}>
                    <label className={`loc-menu__item${on ? ' is-on' : ''}`}>
                      <input type="checkbox" checked={on} onChange={() => toggle(name)} />
                      {name}
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
