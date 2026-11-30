import { useEffect, useId, useRef, useState } from 'react';
import { IconChevronDown, IconDownload } from './icons.jsx';

/**
 * Export Excel, as a dropdown of the sheets the page can write.
 *
 * Every page's export used to be one button and one fixed workbook: the view
 * on screen, then a sheet per card (or the one view, on the pages with a
 * single sheet). That made the file as wide as the row of cards whether the
 * reader wanted one of them or all eleven. Now the button opens the list of
 * those same sheets, each with a tick box, and Download writes a workbook of
 * the ticked ones alone -- the same sheets, built the same way, just the ones
 * asked for.
 *
 * The list is the page's own and follows it: change the view, press a card
 * that adds or removes one, switch logs, and the next time the menu opens it
 * lists what that page would write now. `sheets` is `[{ key, label, hint? }]`
 * in the order the page shows them (keyedSheets below gives the keys), and the
 * workbook keeps that order, whatever order the boxes were ticked in.
 *
 * What is ticked when it opens is `defaultKeys` -- the page's own word for
 * "what is on screen", so opening it and pressing Download hands back the
 * view being looked at, as the button used to on most pages. A list of one
 * sheet opens with that one ticked, since there is no choosing to do. Select
 * all ticks every one: the whole workbook the button used to write.
 *
 * A popover rather than a dialog over the page: it is a short list beside the
 * button that opened it, and it goes away the way a menu does -- clicking
 * anywhere else, tabbing out of it, or Escape, which hands the focus back to
 * the button. Download closes it too and calls `onExport` with the ticked
 * keys; the page does the fetching and owns `busy`, which reads "Preparing…"
 * on the button meanwhile.
 */
export default function ExportMenu({
  sheets,
  defaultKeys = [],
  onExport,
  busy = false,
  disabled = false,
  title,
  label = 'Export Excel',
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(() => new Set());
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const firstBoxRef = useRef(null);
  const allRef = useRef(null);
  const panelId = useId();

  const keys = sheets.map((s) => s.key);
  const keySig = keys.join('\u0000');

  /** Open on the page's default ticks -- or the lone sheet, where there is only one. */
  function openMenu() {
    const start = keys.length === 1 ? keys : defaultKeys.filter((key) => keys.includes(key));
    setChosen(new Set(start));
    setOpen(true);
  }

  function close({ refocus = false } = {}) {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }

  /**
   * Whether the focus is the menu's to hand back: in the menu (its button or
   * its panel), or nowhere -- dropped to the page by a press on the panel's
   * own background.
   */
  const focusInside = () => {
    const active = document.activeElement;
    return !active || active === document.body || Boolean(wrapRef.current?.contains(active));
  };

  // Closed by what closes a menu, listened for only while it is open:
  //  - a press outside it. A mouse's mousedown, which a finger's tap is also
  //    followed by -- but a finger dragging the page to scroll is not, so a
  //    scroll on a phone, to reach Download say, keeps the list and its ticks;
  //  - the focus moving out, tabbed past Download or back past the button,
  //    which would otherwise leave the panel over the control it landed on.
  //    The focus stays where it went;
  //  - Escape, which hands the focus back to the button -- when it was in the
  //    menu. Pressed with the focus elsewhere it closes the panel and leaves
  //    the focus be.
  useEffect(() => {
    if (!open) return undefined;
    const outside = (target) => Boolean(wrapRef.current && !wrapRef.current.contains(target));
    const onPress = (e) => {
      if (outside(e.target)) close();
    };
    const onFocus = (e) => {
      if (outside(e.target)) close();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close({ refocus: focusInside() });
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

  // The page's sheets can change while the menu is open -- a summary landing
  // adds a card, a view changes. A tick on a sheet no longer listed goes.
  useEffect(() => {
    setChosen((prev) => {
      const next = new Set([...prev].filter((key) => keys.includes(key)));
      return next.size === prev.size ? prev : next;
    });
    // keySig is `keys`, as a value the effect can compare.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig]);

  // Pressed mid-download, or with nothing to write: nothing to show. The focus,
  // if it was in the panel, goes back to the button rather than to nowhere.
  useEffect(() => {
    if (open && (busy || disabled || keys.length === 0)) close({ refocus: focusInside() });
    // Only these going on closes it -- not the menu opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, disabled, keys.length]);

  const count = keys.filter((key) => chosen.has(key)).length;
  const every = keys.length > 0 && count === keys.length;
  const partly = count > 0 && !every;

  // Select all reads as a dash while only some are ticked -- a property, not
  // an attribute, so it is set on the element.
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = partly;
  }, [partly, open]);

  function toggle(key) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleEvery() {
    setChosen(every ? new Set() : new Set(keys));
  }

  function download() {
    // The page's order, not the order the boxes were ticked in.
    const picked = keys.filter((key) => chosen.has(key));
    if (picked.length === 0) return;
    // The focus back on the button, which Download's going with the panel
    // would otherwise drop to nowhere -- see `busy` below for why it can hold
    // it through "Preparing…".
    close({ refocus: true });
    onExport(picked);
  }

  // Nothing to write: the button is off. Mid-download it only reads as off --
  // aria-disabled, and a press does nothing -- rather than being disabled,
  // which would take the focus off it (the browser drops the focus of a
  // control that turns disabled) just after Download handed it there.
  const unavailable = disabled || keys.length === 0;

  return (
    <div className="export-menu" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`ghost export-menu__toggle${open ? ' is-open' : ''}${busy ? ' is-busy' : ''}`}
        onClick={() => {
          if (busy) return;
          if (open) close();
          else openMenu();
        }}
        disabled={unavailable}
        aria-disabled={busy || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={title}
      >
        {busy ? 'Preparing…' : label}
        {!busy && <IconChevronDown size={14} />}
      </button>

      {open && (
        <div className="export-menu__panel" id={panelId} role="dialog" aria-label="Choose the sheets to download">
          <div className="export-menu__head">
            <span className="export-menu__title">Sheets to download</span>
            {keys.length > 1 && (
              <label className="export-menu__all">
                <input ref={allRef} type="checkbox" checked={every} onChange={toggleEvery} />
                Select all
              </label>
            )}
          </div>

          <ul className="export-menu__list">
            {sheets.map((sheet, i) => {
              const on = chosen.has(sheet.key);
              return (
                <li key={sheet.key}>
                  <label className={`export-menu__item${on ? ' is-on' : ''}`}>
                    <input
                      ref={i === 0 ? firstBoxRef : undefined}
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(sheet.key)}
                    />
                    <span className="export-menu__text">
                      <span className="export-menu__label">{sheet.label}</span>
                      {sheet.hint && <span className="export-menu__hint">{sheet.hint}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          <div className="export-menu__foot">
            <span className="export-menu__count">
              {count === 0 ? 'Tick a sheet to download' : `${count} of ${keys.length} ticked`}
            </span>
            <button type="button" className="primary export-menu__go" onClick={download} disabled={count === 0}>
              <IconDownload size={14} />
              Download
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The page's sheets as ExportMenu's options: each with a key unique in the
 * list, made from its label -- a second sheet of the same name is
 * "Name (2)", as the workbook itself names it -- and the page's own entry
 * (`item`) kept alongside, for the page to map the ticked keys back with.
 *
 * Keyed by name rather than by position, so a card appearing or going while
 * the menu is open leaves the other ticks where they were.
 */
export function keyedSheets(items, labelOf, hintOf = () => undefined) {
  const used = new Set();
  return items.map((item) => {
    const label = labelOf(item);
    // The next free number -- a sheet already named "Name (2)" takes that key
    // first, so the repeat skips to "Name (3)".
    let key = label;
    for (let n = 2; used.has(key); n += 1) key = `${label} (${n})`;
    used.add(key);
    return { key, label, hint: hintOf(item), item };
  });
}

/** The page's entries for the ticked keys, in the list's own order. */
export function pickedItems(options, keys) {
  const wanted = new Set(keys);
  return options.filter((option) => wanted.has(option.key)).map((option) => option.item);
}
