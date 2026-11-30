/**
 * Documentation: how every screen works, and what each column of its tables
 * means -- in the app, beside the screens it describes, rather than in a file
 * kept somewhere else that goes out of date on its own.
 *
 * Static: the text is services/docs.js, so the page asks the API for nothing
 * and opens for every signed-in account. Every screen is described whether or
 * not this account holds it -- someone waiting to be given a screen is the
 * person most likely to want to read what it does -- and each section says
 * whether the screen is on this account's menu, and if not, which tick box on
 * User management puts it there.
 *
 * The search narrows the page to what matches: a whole section when its title
 * does, otherwise only the paragraphs, list items and table rows that do -- so
 * "Ageing" finds the column in every table that has one.
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { DOC_GROUPS, DOCS } from '../services/docs.js';

/** A section's element id, and the address hash that opens the page on it. */
const anchor = (key) => `doc-${key}`;

/** `**words**` in the text set in bold; everything else as written. */
function Rich({ text }) {
  const parts = String(text ?? '').split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>;
}

/** The words of a piece of text as the search reads them: no bold marks, any case. */
const plain = (text) => String(text ?? '').replace(/\*\*/g, '').toLowerCase();

/**
 * A section cut down to what matches `q`, or null when nothing in it does.
 *
 * Its title (or menu) matching keeps all of it. Its lead matching does not:
 * nearly every lead names the reports, and a search for a word in one would
 * otherwise bring back every section whole. A lead that matches with nothing
 * under it that does stands alone, the section's head and its sentence.
 *
 * A heading is kept only when something under it is -- a heading over nothing
 * reads as a part of the page that failed to load. A table whose title matches
 * is kept whole; otherwise only its matching rows, under its own header.
 */
function narrow(section, q) {
  if (!q) return section;
  const hit = (text) => plain(text).includes(q);
  if (hit(section.title) || hit(section.where)) return section;

  /** One block cut down to what matches, or null. */
  const cut = (block) => {
    if (block.p) return hit(block.p) ? block : null;
    if (block.note) return hit(block.note) ? block : null;
    if (block.steps || block.list) {
      const items = (block.steps || block.list).filter(hit);
      if (items.length === 0) return null;
      return block.steps ? { steps: items } : { list: items };
    }
    if (block.table) {
      const t = block.table;
      if (hit(t.title) || hit(t.intro)) return block;
      const rows = t.rows.filter((row) => row.some(hit));
      return rows.length > 0 ? { table: { ...t, rows } } : null;
    }
    return null;
  };

  // The body in runs, each a heading (or none, before the first) and the
  // blocks under it. A heading that matches keeps its whole run.
  const runs = [];
  for (const block of section.blocks) {
    if (block.h || runs.length === 0) runs.push({ heading: block.h ? block : null, blocks: [] });
    if (!block.h) runs.at(-1).blocks.push(block);
  }
  const blocks = runs.flatMap(({ heading, blocks: under }) => {
    if (heading && hit(heading.h)) return [heading, ...under];
    const kept = under.map(cut).filter(Boolean);
    if (kept.length === 0) return [];
    return heading ? [heading, ...kept] : kept;
  });
  return blocks.length > 0 || hit(section.lead) ? { ...section, blocks } : null;
}

/** One block of a section's body. */
function Block({ block }) {
  if (block.h) return <h4 className="docs__h">{block.h}</h4>;
  if (block.p) {
    return (
      <p className="docs__p">
        <Rich text={block.p} />
      </p>
    );
  }
  if (block.note) {
    return (
      <p className="docs__note">
        <Rich text={block.note} />
      </p>
    );
  }
  if (block.steps) {
    return (
      <ol className="docs__steps">
        {block.steps.map((item) => (
          <li key={item}>
            <Rich text={item} />
          </li>
        ))}
      </ol>
    );
  }
  if (block.list) {
    return (
      <ul className="docs__list">
        {block.list.map((item) => (
          <li key={item}>
            <Rich text={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (block.table) {
    const { title, intro, head, rows } = block.table;
    return (
      <div className="docs__table">
        {title && <div className="docs__table-title">{title}</div>}
        {intro && (
          <p className="docs__p docs__p--quiet">
            <Rich text={intro} />
          </p>
        )}
        <div className="table-wrap">
          <table className="table docs-table">
            <thead>
              <tr>
                {head.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.join('|')}>
                  {row.map((cell, i) => (
                    // The first cell names the row -- a column, a status, a
                    // field -- and is what a reader runs an eye down.
                    <td key={i} className={i === 0 ? 'docs-table__key' : undefined}>
                      <Rich text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  return null;
}

/** One screen's section: where it is, whether this account has it, then its body. */
function Section({ section }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const held = section.screen ? can(section.screen) : null;

  return (
    <section className="card docs__section" id={anchor(section.key)}>
      <header className="docs__head">
        <div className="docs__head-text">
          {section.where && <div className="docs__where">{section.where}</div>}
          <h3 className="docs__title">{section.title}</h3>
        </div>
        {held === true && section.path && (
          <button type="button" className="ghost ghost--sm" onClick={() => navigate(section.path)}>
            Open {section.title}
          </button>
        )}
      </header>
      {section.lead && (
        <p className="docs__lead">
          <Rich text={section.lead} />
        </p>
      )}
      {held === false && section.grant && (
        <p className="docs__access">
          Not on your menu. It opens with the <strong>{section.grant}</strong> tick box on User management; ask an
          administrator if you need it.
        </p>
      )}
      {section.blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </section>
  );
}

export default function Documentation() {
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const q = plain(search.trim());

  const shown = useMemo(() => DOCS.map((s) => narrow(s, q)).filter(Boolean), [q]);
  const groups = DOC_GROUPS.map((g) => ({ ...g, sections: shown.filter((s) => s.group === g.key) })).filter(
    (g) => g.sections.length > 0,
  );

  // Arriving with a section in the address -- a link from another screen, a
  // bookmark -- lands on it. Once, on arrival: the page is drawn by then, but
  // the browser's own jump to the hash came before it was.
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A contents link: to its section, and into the address so it can be shared. */
  function jump(event, key) {
    event.preventDefault();
    document.getElementById(anchor(key))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    navigate({ hash: anchor(key) }, { replace: true });
  }

  return (
    <>
      <div className="page__head page__head--row">
        <div>
          <h2 className="page__title">Documentation</h2>
          <p className="page__lead">
            How each screen works, step by step, and what every column of its tables shows. Search for a screen, a
            column or a status to narrow the page to it.
          </p>
        </div>
        <div className="page__actions">
          <input
            className="field__input search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search: a screen, a column, a status…"
            aria-label="Search the documentation"
          />
        </div>
      </div>

      <div className="docs">
        <nav className="docs__toc" aria-label="Contents">
          {groups.map((g) => (
            <div key={g.key} className="docs__toc-group">
              <div className="docs__toc-label">{g.label}</div>
              {g.sections.map((s) => (
                <a
                  key={s.key}
                  href={`#${anchor(s.key)}`}
                  className={`docs__toc-link${location.hash === `#${anchor(s.key)}` ? ' is-active' : ''}`}
                  onClick={(e) => jump(e, s.key)}
                >
                  {s.title}
                </a>
              ))}
            </div>
          ))}
        </nav>

        <div className="docs__body">
          {shown.length === 0 ? (
            <div className="empty empty--page">
              <h2>Nothing matches “{search.trim()}”</h2>
              <p>Try a shorter word, or a column name as it reads on its screen.</p>
            </div>
          ) : (
            shown.map((s) => <Section key={s.key} section={s} />)
          )}
        </div>
      </div>
    </>
  );
}
