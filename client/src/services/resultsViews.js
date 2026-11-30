/**
 * What the results screen and the Accounts Department both have to agree on.
 *
 * Two screens now show the Accounts view and the PR-to-Bank ageing: the
 * results screen, where they are two of five views, and the Accounts Department,
 * where they are the only two. They read the same rows from the same endpoints
 * and they have to read them under the same wording -- a stage renamed on one
 * and not the other is the same GRN reported two ways -- so the declarations
 * neither page owns alone live here rather than in whichever page was written
 * first.
 *
 * Everything in this file is a declaration or a pure predicate over one row.
 * The state, the handlers and the layout belong to each page, because that is
 * where the two genuinely differ.
 */
import { chequePrepared } from './cheque.js';
import { awaitsAccounts, stepsOnIn } from './csdSteps.js';
import { titleForStatus } from './exporter.js';
import { AGE_BUCKETS } from './stages.js';

/**
 * The GRNs the ageing report has picked up. Both matched statuses at once: a
 * GRN found there has reached accounts even when the bill number differs, so
 * those rows are counted as valid rather than held in a separate "needs
 * review" bucket. The difference is still stored per row (`discrepancyNotes`),
 * for anyone reading it off the API directly, though neither screen nor export
 * shows it any more.
 */
export const VALID = 'VALID';

/**
 * How long each step took, per GRN -- indent to PO to GRN, through audit and
 * accounts, to the cheque and the bank.
 *
 * The one view that is not a bucket: every other names a population with a
 * count and a value, which is what a stat card shows, and this measures
 * elapsed time over one of those populations -- on the results screen,
 * whichever of the four counts over it is pressed; on the Accounts
 * Department, Accounts. Hence `card: false` on its tab below -- it belongs in
 * the view dropdown but not in the row of cards.
 */
export const TURNAROUND = 'TURNAROUND';

/**
 * Every GRN in scope, pending and valid together -- the upload as it arrived,
 * before the reconciliation splits it in two. The server knows the name and
 * treats it as no filter at all.
 */
export const ALL_GRNS = 'ALL';

/**
 * The BPAD register's own view. It reads a different table from the three
 * reconciliation views -- so its rows come from the register rather than from
 * /results, and the toolbar's status filters have nothing to ask it.
 */
export const BPAD = 'BPAD';

/**
 * The Pending GRNs at GRN Store card's id: the pending GRNs the BPAD register
 * has no entry for. They are not in BPAD, so the card stands on the Total GRNS
 * row and narrows those rows by NOT_IN_BPAD below -- the BPAD view does not
 * list them at all (see BPAD_IN_REGISTER in routes/results.js).
 */
export const MISSING = 'missing';

/**
 * The bucket the Pending breakdown puts the GRNs it cannot place in -- the
 * register has no entry for them at all, or it has one with Pending With
 * Dept. left blank. Both mean the same to whoever is reading the card, so
 * they are one bucket.
 *
 * Spelled exactly as the server spells it (NOT_IN_BPAD in routes/results.js),
 * because the card hands it straight back as the filter value.
 */
export const NOT_IN_BPAD = '__not_in_bpad__';

/**
 * The other side of it: every GRN the register DOES place at a desk, which is
 * what the Pending figure counts once a register has been uploaded (see
 * bucketFigure in Results.jsx). Spelled as the server spells it -- IN_BPAD in
 * routes/results.js -- because it travels as the same `dept` filter value.
 */
export const IN_BPAD = '__in_bpad__';

/**
 * A desk's name the way a label should read, not the way the register stores
 * it: "PURCHASE DEPARTMENT" -> "Purchase Department".
 *
 * The BPAD workbook is typed in capitals throughout, which is fine in a
 * spreadsheet column and wrong on a card -- a row of cards is read at a glance,
 * and four of them shouting makes the one that matters no easier to find.
 *
 * Word by word over the letter runs, so a desk written "STORES/MAIN" comes back
 * "Stores/Main" rather than losing its separator. Two things are deliberately
 * left alone: a word that is not all capitals already (a register that writes
 * "Purchase Dept." keeps its own spelling rather than being re-cased around
 * it), and an all-capitals word of three letters or fewer, which is an
 * initialism -- IT, HR, MD, GM -- and reads as a typo once it becomes "It".
 */
function deptCase(name) {
  return String(name).replace(/[A-Za-z]+/g, (word) => {
    if (word !== word.toUpperCase()) return word;
    if (word.length <= 3) return word;
    return word.charAt(0) + word.slice(1).toLowerCase();
  });
}

/**
 * What a desk is called on screen -- and, through sectionSheets below, on its
 * sheet in the workbook, so the two cannot disagree.
 *
 * The bucket for the GRNs the register cannot place has wording of its own and
 * keeps it: it is not a desk, and "Not In BPAD" is not what anybody calls it.
 */
export function deptLabel(dept) {
  return dept === NOT_IN_BPAD ? 'Not in BPAD' : deptCase(dept);
}

/**
 * Whether a desk the register names is the Accounts department.
 *
 * Pending With Dept. is free text out of somebody else's workbook -- the
 * values on file are ACCOUNTS, AUDIT, STORES, PURCHASE DEPARTMENT and CIVIL
 * DEPARTMENT -- so this matches the word rather than one exact spelling, and a
 * file that starts writing "Accounts Dept." keeps working with no edit here.
 *
 * Anchored at the start, so a desk that merely mentions accounts further along
 * its name is not swept in with it; and no letter may follow, so the word has
 * to end there. That end is a lookahead rather than `\b` on purpose: a `\b`
 * here was once saved into this file as a literal backspace character, which
 * matched nothing at all and quietly turned the Accounts card into a plain
 * filter card.
 *
 * It is the one desk this system has a screen of its own for, which is what
 * the card on the BPAD row does with the answer -- see the deptAccounts card
 * in Results.jsx.
 */
export function isAccountsDept(dept) {
  return typeof dept === 'string' && /^accounts(?![a-z])/i.test(dept.trim());
}

/**
 * Not Integrated in Accounts: the bills the BPAD register has at Accounts
 * -- Pending With Dept. is Accounts, matched as isAccountsDept above matches it
 * -- that the Vendor Ageing report has no GRN for. BPAD says Accounts received
 * them; the Accounts system has not picked them up.
 *
 * The last card on the BPAD row, after every desk -- a share of the Accounts
 * desk's bills, though it does not stand beside that card. Pressing
 * it narrows the register's table to those bills and shows the "Accounts
 * received from" date in the toolbar, which counts them from that day's
 * Accounts Received Date to the latest. Its figure comes back with the BPAD rows (see
 * bpadNotIntegratedSummary in routes/results.js), not with the summary.
 *
 * `id` is its key on the page's CARD_BY_ID, unlike any status, desk or
 * progress key there.
 */
export const NOT_INTEGRATED_CARD = {
  id: 'NOT_INTEGRATED',
  kind: 'notIntegrated',
  label: 'Not Integrated in Accounts',
  hint: 'At Accounts in BPAD, not in the Vendor Ageing report',
};

/** `yyyy-MM-dd` as the screens write a date, `dd-MM-yyyy`. */
function dayMonthYear(iso) {
  const [y, m, d] = String(iso).split('-');
  return d ? `${d}-${m}-${y}` : String(iso);
}

/** What the Not Integrated card says it counts from: a date, or every date. */
export function notIntegratedSince(accountsFrom) {
  return accountsFrom ? `Accounts received from ${dayMonthYear(accountsFrom)}` : 'Every Accounts received date';
}

/**
 * Whether a value off a date picker the server reads is a day it will take:
 * `yyyy-MM-dd` with a four-digit year, year 0001 or later, and a real
 * calendar day. The same rule as isIsoDay in routes/results.js. The "Accounts
 * received from" picker, and the "as of" pickers, whose date travels with a
 * sorted ageing column (see selectAgeingAsOf on both pages).
 *
 * A date input reports whatever its year field holds, and with no `max`
 * Chrome's takes six digits -- one stray keystroke is "20266-09-01" -- so the
 * pickers keep only values that pass this, and nothing else ever reaches the
 * server.
 */
export function isAccountsFromDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** The Accounts view, as the view dropdown and the export sheet name it. */
export const ACCOUNTS_TAB = { status: VALID, label: 'Accounts', hint: 'Found in the ageing report' };

/**
 * The Cheque Prepared section: the Accounts GRNs with a cheque drawn up,
 * divided by where each cheque stands with the bank -- Cheque Cleared,
 * Uncleared and Stale (CLEARANCE_CARDS below). Opened by the Cheque Prepared
 * card on the Accounts row, as Cheque Not Prepared opens its own (`opens` on
 * CHEQUE_CARDS), and a view of its own on both screens, so Back returns to
 * Accounts.
 *
 * Its own key, never the API's, for the reason CHEQUE_NOT_PREPARED_VIEW below
 * is: the rows are asked for as `rowStatus` with `progress` -- VALID and
 * CHEQUE_PREPARED, the Cheque Prepared card's own rows -- and so are the
 * export's sheets (see sectionSheets). Unlike that section it reads by cheque
 * as well as by GRN: its bills have a cheque to fold them under.
 */
export const CHEQUE_PREPARED_VIEW = 'CHEQUE_PREPARED_VIEW';
export const CHEQUE_PREPARED_TAB = {
  status: CHEQUE_PREPARED_VIEW,
  label: 'Cheque Prepared',
  hint: 'Accounts GRNs with a cheque drawn up',
  rowStatus: VALID,
  progress: 'CHEQUE_PREPARED',
  tone: 'dept',
};

/**
 * The Cheque Not Prepared section: the Accounts GRNs with something to pay and
 * no cheque drawn up yet, divided by the vendor's Supply Type -- Stents or
 * Regular, as the Vendor Master says. Opened by the Cheque Not Prepared card on
 * the Accounts row (`opens` on CHEQUE_CARDS), and a view of its own on both
 * screens, so Back returns to Accounts.
 *
 * Its own key, never the API's: the server knows no such status. Wherever the
 * page asks for rows, it asks for `rowStatus` with `progress` -- VALID and
 * CHEQUE_NOT_PREPARED, the Cheque Not Prepared card's own rows -- and so do the
 * export's sheets (see sectionSheets). Distinct from that progress key too,
 * which is already the card's id on the Accounts row.
 */
export const CHEQUE_NOT_PREPARED_VIEW = 'CHEQUE_NOT_PREPARED_VIEW';
export const CHEQUE_NOT_PREPARED_TAB = {
  status: CHEQUE_NOT_PREPARED_VIEW,
  label: 'Cheque Not Prepared',
  hint: 'Accounts GRNs with no cheque yet',
  rowStatus: VALID,
  progress: 'CHEQUE_NOT_PREPARED',
  tone: 'dept',
};

/** The views whose rows are Accounts rows: Accounts itself, and the two sections inside it. */
export const isAccountsSection = (status) =>
  status === VALID || status === CHEQUE_PREPARED_VIEW || status === CHEQUE_NOT_PREPARED_VIEW;

/**
 * The section a view is -- Cheque Prepared or Cheque Not Prepared, as its tab
 * above -- or null for Accounts itself and every other view. The pages ask for
 * a section's rows by its `rowStatus` and `progress` in place of their own.
 */
export function accountsSectionTab(status) {
  if (status === CHEQUE_PREPARED_VIEW) return CHEQUE_PREPARED_TAB;
  if (status === CHEQUE_NOT_PREPARED_VIEW) return CHEQUE_NOT_PREPARED_TAB;
  return null;
}

/**
 * A view's count off the summary: its own figure, or -- for a view defined by
 * a progress key, as Cheque Not Prepared is -- that key's.
 */
export function tabFigure(tab, summary) {
  return tab.progress ? summary?.progress?.[tab.progress] : summary?.[tab.countKey ?? tab.status];
}

/**
 * The Cheque Not Prepared section's cards past its own: one per Supply Type,
 * as the Vendor Master stores it (the values the rows endpoint's `supplyType`
 * takes), and one for vendors the master has no row for -- shown only while
 * there are any, so the cards always add up to the section.
 *
 * `id` is the card's key on the page's CARD_BY_ID; prefixed so it cannot meet
 * a status, stage or progress key there.
 */
export const SUPPLY_TYPE_CARDS = [
  { id: 'SUPPLY_STENTS', supplyType: 'STENTS', label: 'Stents', hint: 'Supply Type Stents in the Vendor Master' },
  { id: 'SUPPLY_REGULAR', supplyType: 'REGULAR', label: 'Regular', hint: 'Supply Type Regular in the Vendor Master' },
  {
    id: 'SUPPLY_NONE',
    supplyType: 'NONE',
    label: 'Not in Vendor Master',
    hint: 'Vendor has no Supply Type',
    onlyWhenAny: true,
  },
];

/** The section's row: its own count, then the Supply Type cards. */
export const CHEQUE_NOT_PREPARED_ROW = [CHEQUE_NOT_PREPARED_VIEW, ...SUPPLY_TYPE_CARDS.map((card) => card.id)];

/** A Supply Type card's figure off the summary -- see chequeNotPreparedSupply on the server. */
export function supplyCardFigure(card, summary) {
  return summary?.chequeNotPreparedSupply?.[card.supplyType] ?? { count: 0, amount: 0 };
}

/**
 * Whether a card belongs on the row as the summary stands (see `onlyWhenAny`).
 *
 * `selected` is the Supply Type the page is narrowed to: that card stays, even
 * at zero -- a search or the MSME filter can empty it -- or the filter would
 * go on emptying the table with nothing on screen saying so.
 */
export function cardShown(card, summary, selected = '') {
  if (card?.kind !== 'supplyType' || !card.onlyWhenAny) return true;
  return card.supplyType === selected || supplyCardFigure(card, summary).count > 0;
}

/**
 * The Cheque Prepared section's cards past its own: where each cheque stands
 * with the bank, as the Status column (Bank on the pharmacy tables) says it --
 * chequeClearance in services/cheque.js:
 *
 *   Cheque Cleared  the bank statement shows it paid, or a hand correction
 *                   says so.
 *   Uncleared       not cleared, and Accounts have sent it on -- to the bank,
 *                   the vendor, the purchase department, others or a courier.
 *   Stale           not cleared, and its Cheque Date is more than 90 days
 *                   before the "Ageing as of" date. Ahead of Uncleared where
 *                   both apply, as in the column, so no GRN is in two.
 *
 * They used to be options of the Action dropdown. As cards they narrow the
 * section the way the Supply Type cards narrow Cheque Not Prepared, and the
 * Action dropdown narrows on top. Each is one value of the rows endpoint's
 * `clearance` parameter, and its figure comes from the cheque-clearance
 * endpoint, counted to the page's "Ageing as of" date -- so moving that date
 * moves Stale and Uncleared, on the cards as in the column.
 *
 * They do not add up to the section: a cheque still in the building, neither
 * cleared nor stale, is in none of them, and its Status says nothing about the
 * bank either.
 *
 * Coloured as the Status column's pills are -- cleared green, uncleared amber,
 * stale red. `id` is the card's key on the pages' CARD_BY_ID, prefixed so it
 * cannot meet a status, stage or progress key there.
 */
export const CLEARANCE_CARDS = [
  {
    id: 'CLEARANCE_CLEARED',
    clearance: 'CLEARED',
    label: 'Cheque Cleared',
    hint: 'Paid, as the bank statement shows',
    tone: 'approved',
  },
  {
    id: 'CLEARANCE_UNCLEARED',
    clearance: 'UNCLEARED',
    label: 'Uncleared',
    hint: 'Sent on, not cleared yet',
    tone: 'queued',
  },
  {
    id: 'CLEARANCE_STALE',
    clearance: 'STALE',
    label: 'Stale',
    hint: 'Over 90 days from the Cheque Date, not cleared',
    tone: 'rejected',
  },
];

/** The section's row: its own count, then the three cards above. */
export const CHEQUE_PREPARED_ROW = [CHEQUE_PREPARED_VIEW, ...CLEARANCE_CARDS.map((card) => card.id)];

/** The three values of `clearance`, as CLEARANCE_CARDS spells them. */
export const CLEARANCE_KEYS = CLEARANCE_CARDS.map((card) => card.clearance);

/**
 * A Cheque Prepared card's figures, `{ count, cheques, amount }`, off the
 * cheque-clearance answer (`figures`) -- zeros until it arrives.
 */
export function clearanceCardFigure(card, figures) {
  return figures?.[card.clearance] ?? { count: 0, cheques: 0, amount: 0 };
}

/**
 * The Accounts Department's two ways of reading its Accounts table.
 *
 * GRN view is a row per GRN, as the results screen shows it, with the cheque's
 * number, date and payment document but not its Account No; its cards lead
 * with GRN counts. Cheque view is a row
 * per cheque -- the bills one cheque pays folded together, their PayableAmount
 * summed into a Cheque Amount -- and its cards lead with cheque counts.
 *
 * The values are what the rows endpoint's `view` parameter takes.
 */
export const ACCOUNTS_GRN_VIEW = 'grn';
export const ACCOUNTS_CHEQUE_VIEW = 'cheque';

/**
 * A card's two counts, arranged for the view: on Cheque view the cheque count
 * is the headline and the GRNs it covers read on the line below; on GRN view
 * the other way round. `sub` is that line's count and noun ("12 cheques"),
 * for the caller to finish with its own wording.
 */
export function leadFigures({ grns = 0, cheques = 0 }, byCheque) {
  const [value, n, noun] = byCheque ? [cheques, grns, 'GRN'] : [grns, cheques, 'cheque'];
  return { value, sub: `${n.toLocaleString('en-IN')} ${noun}${n === 1 ? '' : 's'}` };
}

/**
 * A summary card's tooltip. The cards are compact chips now (.cards--tabs in
 * styles.css) with no line for the hint -- on the cheque and CSD cards, the
 * second count -- so it leads the tooltip, ahead of whatever the press does.
 * Shared by the results screen, the Accounts Department and the CS
 * Department, which draw the same chips.
 */
export function tabTitle(hint, title) {
  return [hint, title].filter(Boolean).join(' — ') || undefined;
}

/** The ageing view, same. See TURNAROUND above for the `card: false`. */
export const TURNAROUND_TAB = {
  status: TURNAROUND,
  label: 'GRN age from PR to Bank',
  hint: 'Days at each step',
  card: false,
};

/**
 * The CSD stages, as cards on the Accounts row.
 *
 * Cheques big, GRNs small. A cheque pays a group of bills and is what actually
 * gets handed to CSD, so "how many cheques are sitting at this stage" is the
 * figure being looked for; how many GRNs those cheques cover is the supporting
 * detail, and it reads on the line below. The two are a long way apart -- one
 * cheque here covers twenty-five bills -- so leading with the GRN count
 * answered a question nobody on this row was asking.
 *
 * `note` rather than `hint`, because the hint line is built at render time out
 * of the GRN count and this wording together. Pressing the card still filters
 * the table to the GRNs, which is the smaller of the two numbers printed on
 * it -- worth knowing, and the reason the GRN count stays on the card at all.
 *
 * The four figures do not add up to anything: a cheque whose bills sit at two
 * stages at once is counted at both. See the csd query in routes/results.js.
 */
export const CSD_CARDS = [
  { stage: 'QUEUED', label: 'CSD Pending', note: 'awaiting CSD', tone: 'queued' },
  { stage: 'RECEIVED', label: 'CSD Received', note: 'CSD have them', tone: 'received' },
  { stage: 'APPROVED', label: 'CSD Approved', note: 'cleared by CSD', tone: 'approved' },
  { stage: 'REJECTED', label: 'CSD Rejected', note: 'sent back', tone: 'rejected' },
];

/**
 * Where each Accounts bill stands on its cheque, as four answers following the
 * Accounts count -- the last two sharing one card on the row, NOT_REQUIRED_PAIR
 * below: a cheque drawn up, one still to come, none meant for it (an
 * Inter vendor's bill, or a cash bill), or none needed because there is
 * nothing left to pay (a PayableAmount of zero or under a rupee). The four are
 * exhaustive over that row -- every Accounts GRN is in exactly one -- so they
 * sum to the Accounts count, which the CSD four do not. See CHEQUE_PREPARED in
 * routes/results.js for where the lines are drawn.
 *
 * They read a `progress` key rather than a CSD stage, so `kind: 'progress'`
 * where the CSD cards are `kind: 'csd'`. Both set the same filter, which is
 * what keeps every card on this row mutually exclusive.
 *
 * Neutral, where the CSD four run warn / info / ok / danger. There are no
 * colours left in that ladder, and borrowing from it would put the same amber
 * on "awaiting CSD" and "no cheque yet" -- two unrelated answers side by side.
 */
export const CHEQUE_CARDS = [
  {
    progress: 'CHEQUE_PREPARED',
    label: 'Cheque Prepared',
    /*
     * Cheques big, GRNs small -- the one card on this row whose headline is
     * not the number of rows below it. One cheque pays a group of GRNs, so the
     * two figures are a long way apart: 349 cheques cover 1,370 bills, and the
     * biggest single cheque covers twenty-five of them.
     *
     * Both stay on the card, which matters because pressing it still filters
     * the table to the GRNs -- the smaller of the two numbers printed on it.
     *
     * Functions rather than strings, since both need the summary. The card
     * beside this one stays plain: there is no second figure to give for the
     * GRNs nobody has written a cheque for.
     */
    value: (summary) => summary?.chequesPrepared ?? 0,
    hint: (summary) => {
      const grns = summary?.progress?.CHEQUE_PREPARED?.count ?? 0;
      return `For ${grns.toLocaleString('en-IN')} GRN${grns === 1 ? '' : 's'}`;
    },
    // Opens its own section (CHEQUE_PREPARED_TAB), split by where each cheque
    // stands with the bank, as the card beside it opens Cheque Not Prepared.
    // `splitBy` is how the card's tooltip names that split.
    opens: CHEQUE_PREPARED_VIEW,
    splitBy: 'Cheque Cleared, Uncleared and Stale',
  },
  // Opens its own section (CHEQUE_NOT_PREPARED_TAB), split by Supply Type,
  // rather than narrowing the table in place. Keeps its progress key, so it
  // still counts off the summary and the Accounts workbook still gets its sheet
  // -- as does Cheque Prepared beside it.
  {
    progress: 'CHEQUE_NOT_PREPARED',
    label: 'Cheque Not Prepared',
    hint: 'Open by Stents / Regular',
    opens: CHEQUE_NOT_PREPARED_VIEW,
    splitBy: 'Stents and Regular',
  },
  // The bills no cheque is meant for, whatever they owe: the vendor is marked
  // Inter on the Vendor Master screen, or the BPAD register has the bill in
  // Accounts with "cash" in Pending With User/Status. Taken out of the two
  // cards either side of it -- see CHEQUE_EXEMPT in routes/results.js.
  //
  // `short` is its half's name on the Not Required card -- see
  // NOT_REQUIRED_PAIR below.
  {
    progress: 'CHEQUE_NOT_REQUIRED',
    label: 'Cheque Not Required',
    short: 'Cheque',
    hint: 'Inter vendor, or a cash bill in BPAD',
  },
  // The bills no cheque is coming for: nothing left to pay. Beside Cheque Not
  // Prepared because it is the other half of what that card used to count.
  {
    progress: 'PAYMENT_NOT_REQUIRED',
    label: 'Payment Not Required',
    short: 'Payment',
    hint: 'Payable ₹0 or under ₹1',
  },
];

/**
 * Cheque Not Required and Payment Not Required, on one card: the two answers
 * for a bill no cheque is coming for, side by side with a count and an amount
 * each, rather than two cards of the row.
 *
 * Each half is still its own filter -- pressing one narrows the table to its
 * `progress` key, as its card did -- and still its own sheet in the Accounts
 * workbook (sectionSheets unpacks `parts`). `id` is the card's key on the
 * pages' CARD_BY_ID, unlike any status, stage or progress key there.
 */
const NOT_REQUIRED_PARTS = ['CHEQUE_NOT_REQUIRED', 'PAYMENT_NOT_REQUIRED'];
export const NOT_REQUIRED_PAIR = {
  id: 'NOT_REQUIRED_PAIR',
  label: 'Not Required',
  parts: CHEQUE_CARDS.filter((card) => NOT_REQUIRED_PARTS.includes(card.progress)).map((card) => ({
    kind: 'progress',
    ...card,
  })),
};

/**
 * The Accounts Queue: GRNs CSD has handed back that Accounts has not received
 * yet -- the rows whose Action column still reads Queued. Where a GRN lands
 * once CSD are done with it, so it is the Accounts group's, after the cheque
 * cards (see ACCOUNTS_ROW_GROUPS).
 *
 * With a side's CSD steps switched off there is no hand-back to wait for, and
 * the server counts under this same key every GRN sent to CSD that Accounts
 * have not received yet (FILTERS_OFF in routes/results.js) -- still the rows
 * whose Action column reads Queued, so the card needs no other name.
 *
 * A `progress` card like the cheque pair, reading RETURNED_BY_CSD (see PROGRESS
 * in routes/results.js) -- the same clause as the Action dropdown's "Accounts
 * queue" option. Cheques and GRNs swap with the view, as on Cheque Prepared.
 *
 * Neutral, like the cheque cards it stands beside (see CHEQUE_CARDS). It used
 * to wear the brand orange of its "Handover by CSD" pill, and Accounts Received
 * the green of its own, which set the two apart from those cards as if they
 * were verdicts on the row. The pills in the Status column keep those
 * colours; the cards are filters like their neighbours, so they are drawn
 * like them. The Accounts count that heads the group keeps its green.
 */
export const ACCOUNTS_QUEUE_CARD = {
  progress: 'RETURNED_BY_CSD',
  label: 'Accounts Queue',
  value: (summary) => summary?.accountsQueueCheques ?? 0,
  hint: (summary) => {
    const grns = summary?.progress?.RETURNED_BY_CSD?.count ?? 0;
    return `${grns.toLocaleString('en-IN')} GRN${grns === 1 ? '' : 's'} awaiting Accounts`;
  },
};

/**
 * Accounts Received: the queue's next step. GRNs Accounts has acknowledged
 * from CSD and not yet forwarded on to Bank, Vendor or Courier -- the rows
 * whose Status reads "Accounts received". Last of the Accounts group, after
 * the queue it is taken from.
 *
 * Same shape as the Accounts Queue, reading ACCOUNTS_RECEIVED (see PROGRESS in
 * routes/results.js), and neutral with it -- see the note there.
 */
export const ACCOUNTS_RECEIVED_CARD = {
  progress: 'ACCOUNTS_RECEIVED',
  label: 'Accounts Received',
  value: (summary) => summary?.accountsReceivedCheques ?? 0,
  hint: (summary) => {
    const grns = summary?.progress?.ACCOUNTS_RECEIVED?.count ?? 0;
    return `${grns.toLocaleString('en-IN')} GRN${grns === 1 ? '' : 's'} received by Accounts`;
  },
};

/**
 * What a `progress` card (the cheque cards, the two Accounts cards) prints,
 * for the view. A card with a cheque figure swaps it with the GRN count by view; one
 * without reads the same on both.
 */
export function progressCardFigures(card, summary, byCheque) {
  const grns = summary?.progress?.[card.progress]?.count ?? 0;
  if (typeof card.value !== 'function') {
    return { value: grns, hint: typeof card.hint === 'function' ? card.hint(summary) : card.hint };
  }
  if (byCheque) return { value: card.value(summary), hint: card.hint(summary) };
  return { value: grns, hint: leadFigures({ grns, cheques: card.value(summary) }, false).sub };
}

/**
 * What a section's head card prints, for the view: `{ value, amount, hint }`.
 * Cheque Prepared's leads with its cheque count on Cheque view, as the card on
 * the Accounts row that opens it does (progressCardFigures); every other head
 * -- Accounts, Cheque Not Prepared -- reads its GRN count and its own hint.
 */
export function headCardFigures(tab, summary, byCheque) {
  const figure = tabFigure(tab, summary) ?? { count: 0, amount: 0 };
  const card = tab.progress ? CHEQUE_CARDS.find((c) => c.progress === tab.progress) : null;
  if (card && typeof card.value === 'function') {
    const { value, hint } = progressCardFigures(card, summary, byCheque);
    return { value, amount: figure.amount ?? 0, hint };
  }
  return { value: figure.count ?? 0, amount: figure.amount ?? 0, hint: tab.hint };
}

/**
 * What a Cheque Prepared card prints, for the view: the cheque count leading
 * on Cheque view and the GRN count on GRN view, the other on the line below --
 * as on the Accounts row. `figures` is the cheque-clearance answer.
 */
export function clearanceCardFigures(card, figures, byCheque) {
  const { count = 0, cheques = 0, amount = 0 } = clearanceCardFigure(card, figures);
  const { value, sub } = leadFigures({ grns: count, cheques }, byCheque);
  return { value, amount, sub };
}

/** What a CSD stage card on the Accounts row prints, for the view. */
export function csdCardFigures(card, summary, byCheque) {
  const bucket = summary?.csd?.[card.stage] ?? {};
  const { value, sub } = leadFigures({ grns: bucket.count ?? 0, cheques: bucket.cheques ?? 0 }, byCheque);
  return { value, hint: `${sub} ${card.note}` };
}

/**
 * Whether a card stands on the Accounts row, as far as the CSD steps switch
 * goes (services/csdSteps.js) -- every card but the CSD four, always.
 *
 * Those four are the stages CSD move a handover through. With the steps on
 * they all stand, as they always have. Once the summary says the steps are off
 * (`csdStepsOff`), nothing moves through them any more: the GRNs that were at
 * them are all in the Accounts Queue, which counts everything awaiting
 * Received, and four cards of a ladder nobody climbs would only be in the way.
 *
 * Two are kept even then. CSD Rejected, while any GRN is still rejected: those
 * are waiting on somebody to act and nothing else on the row counts them. And
 * whichever card is the one selected -- a table it is narrowing must not be
 * left with nothing on the row to say what narrowed it.
 *
 * The export reads the same cards, so a card left off the row is a sheet left
 * out of the workbook.
 *
 * `stepsOn` is the switch as the page has it: the summary's own word unless
 * said. A page passes its own where it knows better than a summary that has
 * not arrived yet -- the session's -- so the row is right from the first draw.
 */
export function csdCardShown(card, summary, selected = '', stepsOn = stepsOnIn(summary)) {
  if (card.kind !== 'csd' || stepsOn) return true;
  if (card.stage === selected) return true;
  return card.stage === 'REJECTED' && (summary?.csd?.REJECTED?.count ?? 0) > 0;
}

/**
 * The Accounts row, in the order it is shown -- on both screens, which is why
 * it is settled here rather than composed twice.
 *
 * Two groups, each under its own title (see ACCOUNTS_ROW_GROUPS and
 * titledCards): Accounts' own cards, then CSD's. Within Accounts the count
 * leads: how many GRNs are in accounts at all. Then where each stands on its
 * cheque -- drawn up, still to come, or not needed -- which is the first thing
 * that has to happen and is exhaustive over the row: the three sum back to the
 * count standing over them. Then the two Accounts cards for what CSD have
 * handed back. The CSD group is how far through the CSD handover the ones with
 * a cheque have got, which is the part of the row that moves day to day.
 *
 * The count used to be left off, on the reasoning that a figure standing over
 * cards that do not sum to it invites the arithmetic anyway -- and the CSD four
 * do not sum to it. What changed is the order: the cards that DO sum to it
 * now sit directly under it, so the row answers the arithmetic it invites
 * before the CSD stages, which are a different question, are reached. The
 * count is also what the Accounts card has to be pressable for -- it is the
 * "all of them" at the head of a row of filters, the same as the Pending card
 * over its desks.
 *
 * Entries are the ids CARD_BY_ID files each card under on either page -- a
 * reconciliation status for the count, a `progress` key for the cheque cards
 * and the two Accounts cards, a CSD stage for the four.
 *
 * The two Accounts cards, Queue then Received, close the Accounts group: they
 * are where a GRN goes once CSD hand it back. They used to follow the CSD four,
 * in the order the work does; they are Accounts' own steps, so they now stand
 * with Accounts' other cards, under its title.
 *
 * Cheque Not Required and Payment Not Required stand as one card, the Not
 * Required pair, where the two used to be -- last of the cheque cards.
 */
export const ACCOUNTS_ROW_GROUPS = [
  {
    title: 'Accounts',
    ids: [
      VALID,
      ...CHEQUE_CARDS.filter((card) => !NOT_REQUIRED_PARTS.includes(card.progress)).map((card) => card.progress),
      NOT_REQUIRED_PAIR.id,
      ACCOUNTS_QUEUE_CARD.progress,
      ACCOUNTS_RECEIVED_CARD.progress,
    ],
  },
  { title: 'CSD', ids: CSD_CARDS.map((card) => card.stage) },
];

/**
 * The same row as one list -- the groups in order -- which is what CARDS_FOR
 * files it under and what the export's sheet per card follows, so the
 * workbook's sheets run in the order the cards are shown.
 */
export const ACCOUNTS_ROW = ACCOUNTS_ROW_GROUPS.flatMap((group) => group.ids);

/**
 * The id a card is filed under on the pages' CARD_BY_ID -- its view's status
 * for a count, its `progress` key, its CSD stage, or its own `id` (the Not
 * Required pair, and the others that carry one).
 */
function cardId(card) {
  if (card.kind === 'bucket') return card.status;
  if (card.kind === 'csd') return card.stage;
  if (card.kind === 'progress') return card.progress;
  return card.id ?? null;
}

/**
 * A row's cards with each group's title in front of its own cards, for the
 * pages to draw in their one strip of chips: `{ kind: 'groupTitle', title }`
 * items, which take a line of their own there (.card-group__title), so each
 * group's cards start on a line under their title.
 *
 * For drawing only. The export reads the cards themselves (sectionSheets), so
 * a title is never a sheet.
 *
 * `groups` is the row's own (ACCOUNTS_ROW_GROUPS), or null for a row with no
 * titles, which comes back as it is. A group with no card showing is left out,
 * title and all; a card no group names stays on the row, after the rest,
 * rather than going missing.
 */
export function titledCards(cards, groups) {
  if (!groups) return cards;
  const grouped = groups.map(() => []);
  const rest = [];
  for (const card of cards) {
    const at = groups.findIndex((group) => group.ids.includes(cardId(card)));
    (at >= 0 ? grouped[at] : rest).push(card);
  }
  return [
    ...groups.flatMap((group, i) =>
      grouped[i].length > 0 ? [{ kind: 'groupTitle', title: group.title }, ...grouped[i]] : [],
    ),
    ...rest,
  ];
}

/**
 * The Status column's own values, as the Action filter beside the search box
 * names them.
 *
 * Every one of these is something that column says, spelled the way the pill
 * in it spells it -- so picking one asks for the rows showing it rather than
 * for an adjacent idea a reader has to translate. The server owns the meaning
 * of each key (see PROGRESS in routes/results.js); this is the wording and the
 * order they are offered in.
 *
 * The order follows a GRN's life rather than the alphabet: ready to send, out
 * to one of the two destinations, through CSD's answers, back with Accounts
 * and on from there, then paid.
 *
 * They deliberately overlap, because the column does. A GRN whose cheque
 * cleared while it sat at CSD shows both, and is found under both.
 */
export const PROGRESS_LABELS = {
  // The rows whose Send picker offers Send to CSD: gone nowhere yet, with a
  // cheque drawn up to hand over. The Action dropdown's alone: it is what the
  // Action cell offers rather than anything the Status column says, so the
  // server keeps it out of PROGRESS and the Status dropdown never sees it (see
  // ACTIONS in routes/results.js). Plain "not sent" is not offered at all.
  SEND_TO_CSD: 'Send to CSD (ready to send)',
  QUEUED: 'Sent to CSD',
  RECEIVED: 'CSD received',
  APPROVED: 'CSD approved',
  REJECTED: 'CSD rejected',
  // Accounts' own hand-back ladder, once CSD reaches MOVED_TO_ACCOUNTS -- see
  // ACCOUNTS_RETURN_STATES in ResultsTable.jsx for the same two labels.
  // Named for the queue it is, with the Status pill's own wording beside it so
  // the option and the rows it finds are recognisably the same thing.
  RETURNED_BY_CSD: 'Accounts queue (Handover by CSD)',
  ACCOUNTS_RECEIVED: 'Accounts received',
  // Where Accounts forwards a received GRN on to -- see forwardedLabel in
  // ResultsTable.jsx for the same labels.
  BANK: 'Sent to Bank',
  VENDOR: 'Sent to Vendor',
  PURCHASE_DEPT: 'Sent to Purchase Dept',
  OTHERS: 'Sent to Others',
  COURIER: 'Sent to Courier',
  RECORDS: 'Sent to Records',
  // Read off the ageing report's own cheque columns rather than recorded here
  // -- see CHEQUE_PREPARED in routes/results.js. The Status dropdown's.
  CHEQUE_PREPARED: 'Cheque prepared',
  CHEQUE_NOT_PREPARED: 'Cheque not prepared',
  CHEQUE_NOT_REQUIRED: 'Cheque not required',
  PAYMENT_NOT_REQUIRED: 'Payment not required',
  // Where a prepared cheque stands with the bank -- chequeClearance in
  // services/cheque.js. Kept for their wording only: they are the Cheque
  // Prepared section's cards now (CLEARANCE_CARDS), and the Action dropdown no
  // longer offers them (see actionFilterOptions).
  UNCLEARED: 'Uncleared',
  STALE: 'Stale',
  CLEARED: 'Cheque cleared',
};

/** This list's own order -- a GRN's life rather than the alphabet. */
const PROGRESS_ORDER = Object.keys(PROGRESS_LABELS);

/**
 * The Action values that are CSD's own steps -- kept in step by hand with
 * CSD_STEP_ACTIONS in the server's services/csdSteps.js -- which the Action
 * dropdown does not offer once the CSD steps are switched off.
 */
const CSD_STEP_ACTIONS = ['QUEUED', 'RECEIVED', 'APPROVED'];

/**
 * What an Action is called with the CSD steps off, where that differs. Only the
 * Accounts queue: it is then every GRN sent to CSD and awaiting Received, so
 * the pill wording beside its name is the one those rows wear -- "Sent to CSD"
 * -- rather than "Handover by CSD", which no row reads any more.
 */
const STEPS_OFF_LABELS = { RETURNED_BY_CSD: 'Accounts queue (Sent to CSD)' };

/**
 * What one Action is called under the CSD steps switch as it stands -- for a
 * page that has to name the Action in force before any counts have arrived to
 * build the whole list from. Undefined for a key this file has no wording for.
 */
export function actionLabel(key, stepsOn = true) {
  return (!stepsOn && STEPS_OFF_LABELS[key]) || PROGRESS_LABELS[key];
}

/**
 * A status key this list has no wording for yet -- a new value the server
 * started sending -- spelled out on the fly ("IN_TRANSIT" -> "In transit")
 * rather than left off the dropdown until someone edits this file to name it.
 */
function fallbackProgressLabel(key) {
  const words = key.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** PROGRESS_ORDER's order, then arrival for anything it has no wording for. */
function byProgressOrder(a, b) {
  const ia = PROGRESS_ORDER.indexOf(a);
  const ib = PROGRESS_ORDER.indexOf(b);
  if (ia === -1 && ib === -1) return 0;
  if (ia === -1) return 1;
  if (ib === -1) return -1;
  return ia - ib;
}

/** The cheque cards' own keys: the cards' question, not a place a row gets to. */
const CHEQUE_PROGRESS = new Set(CHEQUE_CARDS.map((card) => card.progress));

/**
 * Cheque cleared, Uncleared and Stale: the Cheque Prepared section's cards, so
 * never Action options -- left off even if a server still counts them.
 */
const CLEARANCE_PROGRESS = new Set(CLEARANCE_KEYS);

/** What the other cards setting `progress` are called on the row. */
const CARD_LABELS = Object.fromEntries([
  ...CSD_CARDS.map((card) => [card.stage, card.label]),
  [ACCOUNTS_QUEUE_CARD.progress, ACCOUNTS_QUEUE_CARD.label],
  [ACCOUNTS_RECEIVED_CARD.progress, ACCOUNTS_RECEIVED_CARD.label],
]);

/**
 * The Status dropdown's options: whether a cheque has been drawn up -- the
 * cheque keys the summary carries (see PROGRESS in routes/results.js), in
 * PROGRESS_ORDER. Everything about where a row has got to is the Action
 * dropdown's beside it (see actionFilterOptions), and offering it here as well
 * would put the same question in two places.
 *
 * `selected` is the `progress` the page has set. A CSD or Accounts card sets
 * a value this list does not offer, so while one is chosen it is added under
 * the card's own name -- otherwise the dropdown would read "All statuses"
 * over a table the card is narrowing.
 */
export function progressFilterOptions(summary, selected = '') {
  const options = Object.keys(summary?.progress ?? {})
    .filter((key) => CHEQUE_PROGRESS.has(key))
    .sort(byProgressOrder)
    .map((key) => ({ value: key, label: PROGRESS_LABELS[key] || fallbackProgressLabel(key) }));
  if (selected && !options.some((option) => option.value === selected)) {
    options.push({
      value: selected,
      label: CARD_LABELS[selected] || PROGRESS_LABELS[selected] || fallbackProgressLabel(selected),
    });
  }
  return options;
}

/**
 * The Action dropdown's options: where a row stands in its own journey. Its
 * own dropdown, beside the Status one on the Accounts view.
 *
 * It narrows on top of whichever card or Status value is selected rather than
 * replacing it -- Cheque Prepared on the cards, then CSD received here, is the
 * bills with a cheque that CSD have received. So it offers every Status value
 * but the cheque ones, which are the cards' question: whether a cheque exists
 * (CHEQUE_CARDS), and where a prepared one stands with the bank -- Cheque
 * cleared, Uncleared and Stale, the Cheque Prepared section's cards
 * (CLEARANCE_CARDS), left off here even when the counts carry them.
 *
 * `counts` is the rows response's `actionCounts` (see ACTION_KEYS in
 * routes/results.js): how many rows each option leaves inside the card and
 * search as they stand, so the number beside an option is the number of rows
 * picking it shows. Its keys are the options, so a value added on the server
 * shows up with no edit here; until it arrives, the ones this file knows are
 * offered without a count.
 *
 * `stepsOn` is the CSD steps switch the rows were answered under (stepsOnIn in
 * services/csdSteps.js), on unless said. Off, the three stages only CSD could
 * move a GRN through are not offered -- the server leaves them out of its
 * counts, and this leaves them out of the list offered before any counts have
 * arrived -- CSD rejected is offered only while any GRN is still rejected, and
 * the Accounts queue is named for what it now holds. `selected` is the Action
 * in force, which stays on the list whatever the switch says: a dropdown
 * reading "All actions" over a table an Action is narrowing would be saying the
 * wrong thing.
 *
 * `rejected` is how many GRNs CSD have rejected in the page's scope -- the
 * summary's figure (summary.csd.REJECTED.count), the one the CSD Rejected card
 * stays on the row by (csdCardShown), so the card and the option come and go
 * together. Without it the option goes by its own count, which is taken inside
 * the selected card and is not there at all on a view with no counts.
 */
export function actionFilterOptions(counts, { stepsOn = true, selected = '', rejected } = {}) {
  const known = (counts ? Object.keys(counts) : PROGRESS_ORDER.filter((key) => !CHEQUE_PROGRESS.has(key))).filter(
    (key) => !CLEARANCE_PROGRESS.has(key),
  );
  const rejectedLeft = rejected ?? counts?.REJECTED ?? 0;
  const keys = stepsOn
    ? known
    : known
        .filter((key) => !CSD_STEP_ACTIONS.includes(key))
        .filter((key) => key !== 'REJECTED' || rejectedLeft > 0);
  if (!stepsOn && selected && !keys.includes(selected)) keys.push(selected);
  return keys
    .sort(byProgressOrder)
    .map((key) => ({
      value: key,
      label: (!stepsOn && STEPS_OFF_LABELS[key]) || PROGRESS_LABELS[key] || fallbackProgressLabel(key),
      count: counts?.[key] ?? null,
    }));
}

/*
 * What "Select multiple" can batch, mirroring a row's own journey: sending
 * several to CSD, acknowledging several CSD has handed back to Accounts, and
 * forwarding several Accounts has already received on to Bank, Vendor or
 * Courier. A row only ever qualifies for one of the three at a time -- they
 * are consecutive steps -- so a selection is only ever actioned once every
 * ticked row agrees on which one applies.
 *
 * Kept in step by hand with ResultsTable's own copies of these checks, which
 * decide only whether a row's checkbox is there to tick at all; these decide
 * what ticking it, and the rows it drags in by cheque number, are allowed to
 * do.
 *
 * `canCsd` is the caller's canHandToCsd(can) -- canHandToPhCsd(can) on the
 * pharmacy tables -- and these are predicates rather than hooks.
 */

/**
 * What a hospital results row is known by on the page: its GRN number AND its
 * Location. Branches number some GRN series independently -- Secunderabad and
 * HITECH City each have a GBMW0000780, against different vendors -- so keyed
 * by the number alone, ticking, sending or keying one of the two rows would do
 * it to both. The server knows a GRN the same way (see "What a GRN is known
 * by" in server/src/services/ingest.js).
 */
export function grnKeyOf(row) {
  return `${row.dprNo ?? ''}|${row.location ?? ''}`;
}

/**
 * Whether this account may hand GRNs to CSD, and take them back again.
 *
 * Not the CS Department screen alone: handing over is Accounts' side of the
 * handover, done from the Results and Accounts tables, so either of those
 * screens is enough. CSD's own queue (stage moves and the rest) still needs the
 * CSD screen. Mirrors CSD_HANDOVER in routes/csd.js. `can` is useAuth's.
 *
 * The hospitals' grants: the OP Pharmacy tables ask canHandToPhCsd below.
 */
export function canHandToCsd(can) {
  return can('csd') || can('results') || can('accounts-department');
}

/**
 * The same for OP Pharmacy's queue, asked from Pharmacy Results and Ph-Accounts:
 * its own three grants, since each pharmacy screen is granted apart from its
 * hospital twin. Mirrors CSD_HANDOVER in routes/phCsd.js.
 */
export function canHandToPhCsd(can) {
  return can('ph-csd') || can('ph-results') || can('ph-accounts-department');
}

export function bulkCsdEligible(row, canCsd) {
  return (
    canCsd &&
    row.status !== 'PENDING' &&
    // Nothing to hand over until a cheque has been drawn up -- the same bar the
    // Send picker puts on its CSD option. Only CSD's: filing to Records asks
    // for no cheque, and there is no bulk version of that to gate.
    chequePrepared(row) === true &&
    row.csdStage !== 'MOVED_TO_ACCOUNTS' &&
    !row.csdSent &&
    !row.recordsSent
  );
}

/**
 * `stepsOn` is the CSD steps switch the row was answered under, on unless
 * said: off, a GRN can be received straight from CSD -- see awaitsAccounts.
 */
export function bulkReceiveEligible(row, stepsOn = true) {
  return awaitsAccounts(row, stepsOn);
}

export function bulkForwardEligible(row) {
  return (
    row.csdStage === 'MOVED_TO_ACCOUNTS' && row.csdAccountsStage === 'RECEIVED' && !row.csdForwardedTo
  );
}

/** Which of the three above a row currently qualifies for, or null for none. */
export function bulkCategory(row, canCsd, stepsOn = true) {
  if (bulkCsdEligible(row, canCsd)) return 'CSD';
  if (bulkReceiveEligible(row, stepsOn)) return 'RECEIVE';
  if (bulkForwardEligible(row)) return 'FORWARD';
  return null;
}

/* --- The section on screen, as a workbook --------------------------------
   Export Excel hands back the section somebody is looking at, card by card:
   its own sheet first, then one sheet per card standing over it. A section's
   cards ARE how that section divides up -- Total GRNS into the registers each
   GRN has reached, Accounts into how far through the handover each row has
   got, Pending into the desk each bill is sitting at -- so a sheet per card is
   the reading of it the row already offers, in a file.

   Built here rather than in either page because both pages render their rows
   from the same card declarations above, and a sheet list assembled separately
   from them is a sheet list that goes stale the first time a card is renamed.
   Here it cannot: each sheet takes its name from the card's own label and its
   rows from the filter pressing that card sets. The columns and the workbook
   itself belong to services/exporter.js.
   -------------------------------------------------------------------------- */

/**
 * One card's sheet: its label, and the rows pressing it puts on screen.
 *
 * The filters are exactly the ones each card sets -- `progress` for a CSD
 * stage or a cheque card, `dept` for a desk or the GRN Store card -- so
 * a sheet holds what its card counts, and the two cannot report different
 * populations under one name.
 */
function narrowedSheet(status, label, filters) {
  return {
    status,
    sheetName: label,
    // Which card this is, above the headers. The section's own sheet carries
    // the plain report title; these say which slice of it they are.
    title: `${titleForStatus(status)} — ${label}`,
    ...filters,
  };
}

/**
 * The sheet one card stands for, or null for a card that is not a filter on
 * rows this export can ask for.
 *
 * `kind` is the page's own tag on each card (see CARD_BY_ID on both screens),
 * and every kind is a different question: a bucket card names a whole view, a
 * CSD or cheque card a value of the Status column, a desk card a value of the
 * register's Pending With Dept., and the missing card the Total GRNS rows the
 * register cannot place at a desk.
 */
function cardSheet(card) {
  switch (card.kind) {
    // A view of its own, whole -- so no narrowing, and its own report title.
    //
    // A view defined by a progress key (Cheque Not Prepared) asks for the rows
    // that key selects, under the status they live in -- see
    // CHEQUE_NOT_PREPARED_TAB. The title stays the view's own.
    case 'bucket':
      return {
        status: card.rowStatus ?? card.status,
        ...(card.progress ? { progress: card.progress } : {}),
        sheetName: card.label,
        title: titleForStatus(card.status),
        // BPAD included: its card counts the register's entries and the view
        // lists exactly those, so the sheet needs no narrowing to match it.
      };
    // Both read the Status column, which already knows the four stages and the
    // two cheque answers by name -- see PROGRESS in routes/results.js.
    case 'csd':
      return narrowedSheet(VALID, card.label, { progress: card.stage });
    case 'progress':
      return narrowedSheet(VALID, card.label, { progress: card.progress });
    // The pending half by desk. The GRNs the register cannot place travel
    // under the sentinel, the same value the card hands the table.
    case 'pendingDept':
      return narrowedSheet('PENDING', deptLabel(card.dept), { dept: card.dept });
    // The register's own question: which desk.
    //
    // The Accounts desk is the same sheet as any other. Its card opens the
    // Accounts section rather than narrowing the table, but the sheet reports
    // what the card COUNTS -- the register rows sitting at that desk -- and
    // that is unchanged by where pressing it goes.
    case 'dept':
    case 'deptAccounts':
      return narrowedSheet(BPAD, deptLabel(card.dept), { dept: card.dept });
    // The register's Accounts bills the ageing report has no GRN for, from the
    // date picked beside the card -- which the title names, since the same
    // card counts a different set of bills from a different date. The date
    // their Ageing counts to joins the title in sectionSheets.
    case 'notIntegrated':
      return {
        ...narrowedSheet(BPAD, card.label, {
          notIntegrated: true,
          ...(card.accountsFrom ? { accountsFrom: card.accountsFrom } : {}),
        }),
        title: `${titleForStatus(BPAD)} — ${card.label} (${notIntegratedSince(card.accountsFrom)})`,
      };
    // The GRNs the register has no entry for. Its card stands on the Total
    // GRNS row and narrows those rows by the desk filter's own sentinel, so
    // the sheet is that section's rows narrowed the same way -- not the
    // register's table, which is a different population.
    case 'missing':
      return narrowedSheet(ALL_GRNS, deptLabel(NOT_IN_BPAD), { dept: NOT_IN_BPAD });
    // The Cheque Not Prepared section's Supply Type cards: that section's rows,
    // narrowed by the vendor's Supply Type, under that section's title.
    case 'supplyType':
      return {
        ...narrowedSheet(CHEQUE_NOT_PREPARED_TAB.rowStatus, card.label, {
          progress: CHEQUE_NOT_PREPARED_TAB.progress,
          supplyType: card.supplyType,
        }),
        title: `${titleForStatus(CHEQUE_NOT_PREPARED_VIEW)} — ${card.label}`,
      };
    // The Cheque Prepared section's Cheque Cleared, Uncleared and Stale: that
    // section's rows, narrowed by where the cheque stands with the bank, under
    // that section's title. Stale and Uncleared count to the "Ageing as of"
    // date the export is handed, as the cards do (see exportSection).
    case 'clearance':
      return {
        ...narrowedSheet(CHEQUE_PREPARED_TAB.rowStatus, card.label, {
          progress: CHEQUE_PREPARED_TAB.progress,
          clearance: card.clearance,
        }),
        title: `${titleForStatus(CHEQUE_PREPARED_VIEW)} — ${card.label}`,
      };
    default:
      return null;
  }
}

/**
 * The section's workbook, as a list of sheets for exportSection.
 *
 * `tab` is the view showing, as its own TABS entry -- so the first sheet is
 * that view whole, named the way the View dropdown names it. `cards` is the
 * row on screen, in the order it is shown, which is the order the sheets come
 * in.
 *
 * The view's own bucket card is dropped where the row carries one: on Total
 * GRNS and Pending the count at the head of the row is the section itself, and
 * a workbook that opened with the same rows twice under two names would have a
 * reader checking which of the two to trust. Accounts and BPAD have no such
 * card -- their rows are entirely about how the section divides -- so those
 * get the section's sheet from `tab` and nothing is dropped.
 *
 * The ageing view is the exception to all of it: one sheet, its own. The four
 * counts on that row are the only cards on either screen that do not divide
 * the view they stand over -- they are the reconciliation's populations, and
 * pressing one chooses which of them this view measures. So its sheet is the
 * report over the GRNs of the card pressed (`ageSection` below), titled with
 * that card, and no sheet per card follows it.
 */
export function sectionSheets(tab, cards, options = {}) {
  /*
   * `labelFor` is the page's own wording for a card, where the card on screen
   * is named something the declaration alone does not know -- Pending reads
   * "Pending GRNs at BPAD" once a register is uploaded, and the GRN store card
   * has a name of its own. A sheet named differently from the card it was
   * taken off is a sheet somebody has to match up by hand.
   *
   * `pendingInBpad` is that same register: with one on file, the Pending
   * figure counts the bills it places, so the Pending sheets carry the filter
   * that selects them and hold the rows the card claims.
   *
   * `ageSpan` is the one span the GRN age view's day-range tabs measure
   * (ageTabSpan in services/stages.js), or null while they are hidden: with
   * one, that view's sheet is followed by a sheet per range -- see
   * ageBucketSheets.
   *
   * `ageSection` is the GRNs that view measures, as `{ section, dept, label }`
   * -- the card pressed over it, the register desk its rows are asked with
   * (IN_BPAD for the Pending GRNs at BPAD, or ''), and the card's name -- or
   * null where no card chooses them (the Accounts Department, which measures
   * Accounts). See ageSectionSheet.
   *
   * `ageingAsOf` is the page's "as of" date (yyyy-MM-dd), and the sheets
   * whose rows or figures hang on it say it in their titles: the Cheque
   * Prepared section's Stale and Uncleared, which list different cheques on a
   * different date, and Not Integrated in Accounts, whose Ageing counts to it.
   */
  const { labelFor, pendingInBpad = false, ageSpan = null, ageSection = null, ageingAsOf = '' } = options;
  const rename = (sheet, card) => {
    const label = labelFor?.(card);
    if (!label || label === sheet.sheetName) return sheet;
    return {
      ...sheet,
      sheetName: label,
      // A card's sheet says which card it is above its headers; the section's
      // own sheet carries the plain report title and keeps it.
      title: sheet.title === titleForStatus(sheet.status) ? sheet.title : `${titleForStatus(sheet.status)} — ${label}`,
    };
  };
  const placed = (sheet) =>
    pendingInBpad && sheet.status === 'PENDING' && !sheet.dept ? { ...sheet, dept: IN_BPAD } : sheet;
  const dated = (sheet) => {
    if (!ageingAsOf) return sheet;
    if (sheet.clearance === 'STALE' || sheet.clearance === 'UNCLEARED') {
      return { ...sheet, title: `${sheet.title} (as of ${dayMonthYear(ageingAsOf)})` };
    }
    if (sheet.notIntegrated) return { ...sheet, title: `${sheet.title} — Ageing as of ${dayMonthYear(ageingAsOf)}` };
    return sheet;
  };

  const ownCard = { kind: 'bucket', ...tab };
  // A view defined by a progress key asks for that key's rows under the status
  // they live in -- see CHEQUE_NOT_PREPARED_TAB -- and keeps its own title.
  const own = {
    status: tab.rowStatus ?? tab.status,
    ...(tab.progress ? { progress: tab.progress } : {}),
    sheetName: tab.label,
    title: titleForStatus(tab.status),
  };
  if (tab.status === TURNAROUND) {
    const measured = ageSection ? ageSectionSheet(own, ageSection) : own;
    return [measured, ...ageBucketSheets(measured, ageSpan)];
  }
  const rest = (cards ?? [])
    // A card holding two filters -- the Not Required pair -- is a sheet for
    // each, in the order it shows them.
    .flatMap((card) => (card.kind === 'pair' ? card.parts : [card]))
    .map((card) => {
      const sheet = cardSheet(card);
      return sheet ? { sheet, card } : null;
    })
    .filter(Boolean)
    // The section itself, again: same status and nothing narrowing it.
    // The section itself, again: a count card for the view showing IS that
    // view, whatever narrowing its sheet carries elsewhere.
    .filter(
      ({ sheet, card }) =>
        !(
          sheet.status === own.status &&
          sheet.progress === own.progress &&
          (card.kind === 'bucket' ||
            (!sheet.dept && !sheet.register && !sheet.supplyType && !sheet.notIntegrated && !sheet.clearance))
        ),
    )
    .map(({ sheet, card }) => dated(placed(rename(sheet, card))));
  return [placed(rename(own, ownCard)), ...rest];
}

/**
 * The GRN age view's sheet over the GRNs a card chose (`ageSection`, see
 * sectionSheets): the view's own sheet asking for that section's rows -- and
 * the desk's, where the Pending card counts by one -- titled with the card, so
 * the file says which GRNs it measures and two sections' files are not named
 * alike. The sheet keeps the view's name: it is still that one report.
 */
function ageSectionSheet(viewSheet, { section, dept, label }) {
  return {
    ...viewSheet,
    section,
    ...(dept ? { dept } : {}),
    title: `${viewSheet.title} — ${label}`,
  };
}

/**
 * The GRN age view's day-range tabs as Export Excel sheets, for after the
 * view's own (`viewSheet`): one per range of the one span the tabs measure
 * (`span`) -- none without one, when the tabs are hidden. Each is the view's
 * sheet narrowed to that range (`ageBucket`), which the sheet's loader applies
 * by the range's bounds (sheetRows in services/exporter.js, and Pharmacy
 * Results' own), titled with the range so the file says which it is.
 */
export function ageBucketSheets(viewSheet, span) {
  if (!viewSheet || !span) return [];
  return AGE_BUCKETS.map((bucket) => ({
    ...viewSheet,
    ageBucket: bucket.key,
    sheetName: bucket.label,
    title: `${viewSheet.title} — ${bucket.label}`,
  }));
}
