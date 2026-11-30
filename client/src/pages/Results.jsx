import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { HOSPITAL_CHAIN, ageTabSpan, chainFor } from '../services/stages.js';
import { exportSection } from '../services/exporter.js';
import { nextAgeSort, todayIso } from '../services/ageing.js';
import { singlePress } from '../services/press.js';
import { stepsOnIn } from '../services/csdSteps.js';
import {
  ACCOUNTS_CHEQUE_VIEW,
  ACCOUNTS_GRN_VIEW,
  ACCOUNTS_QUEUE_CARD,
  ACCOUNTS_RECEIVED_CARD,
  ACCOUNTS_ROW,
  ACCOUNTS_ROW_GROUPS,
  ACCOUNTS_TAB,
  ALL_GRNS,
  BPAD,
  CHEQUE_CARDS,
  CHEQUE_NOT_PREPARED_ROW,
  CHEQUE_NOT_PREPARED_TAB,
  CHEQUE_NOT_PREPARED_VIEW,
  CHEQUE_PREPARED_ROW,
  CHEQUE_PREPARED_TAB,
  CHEQUE_PREPARED_VIEW,
  CLEARANCE_CARDS,
  CSD_CARDS,
  IN_BPAD,
  MISSING,
  NOT_IN_BPAD,
  NOT_INTEGRATED_CARD,
  NOT_REQUIRED_PAIR,
  SUPPLY_TYPE_CARDS,
  TURNAROUND,
  TURNAROUND_TAB,
  VALID,
  accountsSectionTab,
  bulkCategory as bulkCategoryOf,
  cardShown,
  csdCardShown,
  headCardFigures,
  isAccountsSection,
  supplyCardFigure,
  tabFigure,
  bulkCsdEligible,
  canHandToCsd,
  bulkForwardEligible,
  bulkReceiveEligible,
  csdCardFigures,
  deptLabel,
  grnKeyOf,
  isAccountsDept,
  isAccountsFromDay,
  notIntegratedSince,
  progressCardFigures,
  actionFilterOptions,
  progressFilterOptions,
  sectionSheets,
  tabTitle,
  titledCards,
} from '../services/resultsViews.js';
import ViewModeRadios from '../components/ViewModeRadios.jsx';
import ExportMenu, { keyedSheets, pickedItems } from '../components/ExportMenu.jsx';
import { expandCheques, resultsChequeBills } from '../services/chequeGroups.js';
import ResultsTable, { formatAmount, ForwardDetailsDialog } from '../components/ResultsTable.jsx';
import TurnaroundView from '../components/TurnaroundView.jsx';
import BpadView from '../components/BpadView.jsx';
import PairCard from '../components/PairCard.jsx';
import ClearanceCard from '../components/ClearanceCard.jsx';
import LocationFilter from '../components/LocationFilter.jsx';
import MsmeFilter from '../components/MsmeFilter.jsx';
import PageSizeSelect, { usePageSize } from '../components/PageSize.jsx';
import { IconArrowRight, IconX } from '../components/icons.jsx';
import BackButton, { useSectionTrail } from '../components/BackButton.jsx';
import Loading from '../components/Loading.jsx';

/** How long the search box waits for the typing to stop before it asks. */
const SEARCH_DELAY_MS = 300;

/*
 * Pending first: it is the answer the report is run to get.
 *
 * VALID and TURNAROUND are imported rather than declared: the Accounts Department
 * screen shows those same two views and has to name them the same way -- see
 * services/resultsViews.js. The two below are this screen's alone.
 */
/*
 * BPAD, ALL_GRNS, MISSING, NOT_IN_BPAD and deptLabel are imported rather than
 * declared here: the export builds a sheet per card (see sectionSheets in
 * services/resultsViews.js) and so has to name the same views, the same
 * GRN Store card and the same "the register cannot place this" bucket that
 * the cards on this page do. One spelling, in the file both read.
 *
 * BPAD has a card, being a population with a count and a value, but reads a
 * different table from the three reconciliation views -- so it fetches its own
 * rows (see BpadView) rather than going through /results, and the toolbar's
 * filters below have nothing to ask it.
 */

const TABS = [
  // First, because it is the whole population the two entries after it divide
  // up: the row of cards then reads as everything, then the half still
  // outstanding, then the half that got through.
  //
  // `countKey` because the summary has no ALL bucket of its own -- the figure
  // it wants is the one it already adds up under `total`.
  { status: ALL_GRNS, label: 'Total GRNS', hint: 'Pending and valid together', countKey: 'total' },
  // The half the reconciliation has not moved on yet. It is a card again now
  // that the view is chosen from a dropdown: the dropdown says which one view
  // is showing and has room for one number at a time, so a count worth seeing
  // beside the others has to be a card to be seen at all.
   { status: BPAD, label: 'BPAD', hint: 'Entries in the register', countKey: 'bpadRegister' },
   ACCOUNTS_TAB,
  // Inside Accounts: its Cheque Prepared and Cheque Not Prepared cards open
  // them. Shared with the Accounts Department screen -- see
  // CHEQUE_PREPARED_TAB and CHEQUE_NOT_PREPARED_TAB.
  CHEQUE_PREPARED_TAB,
  CHEQUE_NOT_PREPARED_TAB,
  { status: 'PENDING', label: 'Pending GRNS', hint: 'Not yet in accounts' },
  // Imported, not spelled out here: the Accounts Department screen offers the same
  // two views and must label them identically.
  
  // After Accounts, because it is the same question asked of a different
  // register: the ageing report says a GRN reached accounts, and BPAD says
  // which desk it is sitting on and how long it has been there.
  //
  // `countKey` because the summary carries it under its own name rather than
  // as a reconciliation bucket -- and `bpadRegister` rather than `bpad`
  // because this card is about the register. The card asks "how many records
  // are in BPAD", so it answers with the records that are in BPAD -- the same
  // rows the tab lists. `bpad` also counts the GRNs the register had no entry
  // for, which are not in BPAD and not on the tab.
 
  TURNAROUND_TAB,
];

const CARD_TABS = TABS.filter((t) => t.card !== false);

/**
 * The Total GRNS tab's own filter: which half of the tab to show.
 *
 * It stands where the CSD stage dropdown stands on every other tab, because on
 * Total GRNS a stage is the wrong question -- only a GRN that reached accounts
 * can have one, so choosing a stage there would quietly discard half the tab.
 * The question that tab does raise, looking at a mixed list, is "just the ones
 * still outstanding" or "just the ones through", and these are those.
 *
 * The values are statuses the server already knows, so this narrows the rows
 * without changing the tab: the table keeps its own wide layout, Match column
 * and all, and the filter travels beside `status` rather than replacing it.
 */
const MATCH_FILTERS = [
  { value: 'PENDING', label: 'Pending' },
  { value: VALID, label: 'Moved to accounts' },
];

/*
 * The Status column's own filter values, their wording and their order, live
 * in services/resultsViews.js: the Accounts Department offers the same dropdown
 * over the same rows, and two copies of this list would be two vocabularies
 * for one column. progressFilterOptions builds the Status dropdown's options
 * from the summary, and actionFilterOptions the Action dropdown's from the
 * counts the rows come back with.
 */

/*
 * The CSD stage cards and the cheque pair that close the Accounts row are in
 * services/resultsViews.js, for the reason the progress labels are: the
 * Accounts Department shows the same row of cards, counting the same GRNs.
 */

/**
 * The four counts, in the order the row shows them -- which is not the order
 * TABS lists the views in, so it is spelled out rather than derived from it.
 *
 * The whole population leads. Then the two registers a GRN can have reached,
 * BPAD and Accounts, and last the half that has reached neither. So the row
 * runs from everything, through where things have got to, to what is still
 * outstanding -- and the figure a reader is usually chasing is the one it ends
 * on rather than one buried mid-row.
 *
 * The GRN age view alone reads this now -- Total GRNS has its own row below.
 * There the four are the choice of which GRNs the report measures: pressing
 * one lists that card's GRNs with their day counts, and opens nothing (see
 * ageSection).
 */
const BUCKET_CARDS = [ALL_GRNS, BPAD, VALID, 'PENDING'];

/**
 * Total GRNS' own row: the whole population, the half still outstanding, then
 * the register that says where those bills are sitting.
 *
 * Accounts is deliberately not on it. That half has a view of its own with a
 * row of its own -- the cheque pair, the CSD stages and the Accounts Queue --
 * and its count is still on the View dropdown beside its option, so nothing
 * became unreachable by dropping the card here.
 *
 * Pending comes before BPAD because it is the question BPAD answers: how many
 * have not reached accounts, then where the register says each one stopped.
 */
const TOTAL_ROW = [ALL_GRNS, MISSING, BPAD, 'PENDING'];

/**
 * Which cards each view shows.
 *
 * A view leads with its own count and then shows whatever divides it up.
 *
 * The row used to open with all four counts everywhere -- how many GRNs there
 * are, how many are still outstanding, how many got through, and how many the
 * BPAD register knows -- on the reasoning that a figure you have to change
 * view to read is a figure nobody reads. What broke that was the views that
 * have something of their own to show. Pending gained five desk cards and
 * Accounts already had four CSD ones, and behind four counts each made a row
 * of nine that had to be read in two halves: four counting different
 * populations, then the rest about one of them.
 *
 * So neither shows the four any more. Each keeps its own count and the cards
 * that divide it: Pending its five desks, Accounts the cheque pair and the
 * four CSD stages. Every dropped figure is a dropdown away and unchanged there
 * -- the view selector carries every count beside its option -- so nothing
 * became unreachable, and each row now describes one population from end to
 * end.
 *
 * Total GRNS keeps the counts that split it -- itself, Pending and BPAD (see
 * TOTAL_ROW) -- and the GRN age view keeps all four, measuring whichever of
 * those populations is pressed rather than dividing one.
 *
 * The two rows are not the same shape behind the count, and deliberately not.
 * Pending's five desks ARE its breakdown: they divide the figure beside them
 * and sum back to it exactly -- with a register on file that figure is the
 * bills it places at a desk, NOT_IN_BPAD being the GRN Store card's (see
 * bucketFigure). On Accounts only the
 * cheque pair does that, which is why it comes first -- see ACCOUNTS_ROW in
 * services/resultsViews.js for that order. The CSD four do not: they go with
 * Accounts because that is where a sent GRN comes from -- only a matched row
 * can be sent, and a pending one has a dash where the Send picker would be --
 * but the summary counts them by the existence of a dispatch, with no
 * reconciliation-status clause at all, and drops the MOVED_TO_ACCOUNTS stage
 * entirely (see the csd query in routes/results.js). They neither sum to
 * Accounts nor sit inside it, so they are read as four separate questions
 * about the same rows rather than as a breakdown of the count at the head of
 * them.
 *
 * BPAD keeps none of the four. It is the one view not about the
 * reconciliation at all -- it reads the register's own table, and how many
 * GRNs are pending or through accounts says nothing about where a bill is
 * sitting. Its row is built entirely at render time: its own BPAD count, then
 * the register's desks, then Not Integrated in Accounts. The GRNs the register
 * has no entry for are not in BPAD and not on this view; their card, Pending
 * GRNs at GRN Store, stands on the Total GRNS row (see TOTAL_ROW).
 *
 * One thing the old arrangement bought that this does not: with the same four
 * cards in the same order everywhere, a press could never move a different
 * card under the pointer. Rows differ per view now, so a second press after a
 * view change lands on whatever the new row put in that position. Every card
 * takes singlePress (services/press.js) so that the second click of a
 * double-click is dropped rather than pressing that card -- worth keeping on
 * anything else added to the row.
 */
const CARDS_FOR = {
  [ALL_GRNS]: TOTAL_ROW,
  // Its own count only -- the desk breakdown appended at render time is the
  // rest of this row. See the note above.
  PENDING: ['PENDING'],
  // Two titled groups: Accounts -- its own count, the cheque cards that
  // divide it, the Accounts Queue and Received -- then the four CSD stages.
  // Imported, because the Accounts Department shows this same row and the two
  // must not drift into different orders. See ACCOUNTS_ROW_GROUPS.
  [VALID]: ACCOUNTS_ROW,
  // Its own count, then Cheque Cleared, Uncleared and Stale.
  [CHEQUE_PREPARED_VIEW]: CHEQUE_PREPARED_ROW,
  // Its own count, then the Supply Type cards that divide it.
  [CHEQUE_NOT_PREPARED_VIEW]: CHEQUE_NOT_PREPARED_ROW,
  [BPAD]: [],
  [TURNAROUND]: BUCKET_CARDS,
};

/**
 * Every card the row can show, under the id CARDS_FOR names it by -- a
 * reconciliation status for the bucket cards, a stage for the CSD ones, a
 * Status-filter key for the cheque pair.
 *
 * `kind` because they are different controls rather than three skins of one:
 * a bucket card opens its view, or clears the row where it heads one; a CSD
 * card and a cheque card each narrow the rows below to themselves, reading
 * their counts from different halves of the summary.
 */
const CARD_BY_ID = Object.fromEntries([
  ...CARD_TABS.map((tab) => [tab.status, { kind: 'bucket', ...tab }]),
  ...CSD_CARDS.map((card) => [card.stage, { kind: 'csd', ...card }]),
  ...CHEQUE_CARDS.map((card) => [card.progress, { kind: 'progress', ...card }]),
  // Cheque Not Required and Payment Not Required on one card, a half each.
  [NOT_REQUIRED_PAIR.id, { kind: 'pair', ...NOT_REQUIRED_PAIR }],
  [ACCOUNTS_QUEUE_CARD.progress, { kind: 'progress', ...ACCOUNTS_QUEUE_CARD }],
  [ACCOUNTS_RECEIVED_CARD.progress, { kind: 'progress', ...ACCOUNTS_RECEIVED_CARD }],
  // The GRNs the register has no entry for -- still at the GRN store rather
  // than pending at a desk. MISSING is only this card's id: pressing it
  // narrows the Total GRNS rows by NOT_IN_BPAD. Named here so the card and its
  // sheet in the workbook cannot drift apart.
  [MISSING, { kind: 'missing', label: 'Pending GRNs at GRN Store' }],
  // The Cheque Not Prepared section's Stents / Regular cards.
  ...SUPPLY_TYPE_CARDS.map((card) => [card.id, { kind: 'supplyType', ...card }]),
  // The Cheque Prepared section's Cheque Cleared / Uncleared / Stale cards.
  ...CLEARANCE_CARDS.map((card) => [card.id, { kind: 'clearance', ...card }]),
]);

/**
 * "All uploads": every batch reconciled together, which is the only scope the
 * page has. It travels where a batch id used to -- the value handed to every
 * API call below -- and the server drops its batch filter when it sees it.
 */
const ALL = 'all';

export default function Results() {
  const { can, csdOn, noteCsdSteps } = useAuth();
  const navigate = useNavigate();
  // `routerLocation`, not `location` -- that name is already this page's branch
  // filter, a few lines down.
  const routerLocation = useLocation();

  /*
   * How many GRNs the upload just made took back off the CSD queue by naming a
   * bill CSD had rejected -- see reopenRejectedFor in services/ingest.js. Those
   * rows read as unsent again and have to be sent afresh, which is not
   * something to let somebody discover by accident.
   *
   * Kept in state rather than read straight off the router, so that dismissing
   * it sticks, and cleared out of the history entry immediately so a reload or
   * a Back does not announce an upload that happened an hour ago.
   */
  const [reopened, setReopened] = useState(routerLocation.state?.reopenedRejections ?? 0);
  useEffect(() => {
    if (routerLocation.state?.reopenedRejections) {
      navigate(routerLocation.pathname, { replace: true, state: null });
    }
  }, [routerLocation.pathname, routerLocation.state, navigate]);

  // Every upload, always. There is no picker any more: the page reports on
  // everything on file, counting a GRN number that repeats across uploads
  // only once (the server deduplicates for this scope).
  const batchId = ALL;

  // Kept only for the header's count and for telling "nothing uploaded yet"
  // apart from "still loading".
  const [batches, setBatches] = useState([]);
  const [summary, setSummary] = useState(null);
  // Bumped after a cheque detail is typed over on the Accounts view, so the
  // cards are counted again: an edit can move a GRN between Cheque Prepared and
  // Cheque Not Prepared. The summary is otherwise only asked for again when a
  // filter changes.
  const [summaryVersion, setSummaryVersion] = useState(0);
  // Total GRNS, always: the whole population is the honest thing to land on --
  // the two halves under it are a narrowing of what is already on screen,
  // rather than a fact the page has to be moved off a half to see.
  const [status, setStatus] = useState(ALL_GRNS);
  // Which Status value the table is narrowed to, or '' for every row.
  // Deliberately not part of `status`: it cuts across the reconciliation
  // buckets rather than being one of them.
  const [progress, setProgress] = useState('');
  // Where the rows have got to -- Sent to CSD, Accounts received, Sent to
  // Bank -- or '' for anywhere: the Action dropdown beside the search box. It
  // narrows on top of the card's `progress` rather than replacing it, so a
  // card and an action together are the rows answering both.
  const [action, setAction] = useState('');
  // How the Accounts view's table is read: a row per GRN, or a row per cheque
  // with its bills' PayableAmount summed -- the same switch as the Accounts
  // Department's. Only the Accounts view has it; everywhere else is by GRN.
  const [accountsView, setAccountsView] = useState(ACCOUNTS_GRN_VIEW);
  // The Cheque Prepared section, opened from its card on the Accounts row.
  const inChequePrepared = status === CHEQUE_PREPARED_VIEW;
  // Accounts and its Cheque Prepared section only: the Cheque Not Prepared
  // section lists bills with no cheque, which a row per cheque can never show,
  // so it is always by GRN.
  const byCheque = (status === VALID || inChequePrepared) && accountsView === ACCOUNTS_CHEQUE_VIEW;
  // The Cheque Not Prepared section, opened from its card on the Accounts row.
  const inChequeNotPrepared = status === CHEQUE_NOT_PREPARED_VIEW;
  // Which Supply Type that section is narrowed to by its cards -- STENTS,
  // REGULAR, NONE -- or '' for all of it. Cleared on the way out, like the
  // Pending desks' pendingDept below.
  const [supplyType, setSupplyType] = useState('');
  // Which of the Cheque Prepared section's cards it is narrowed to --
  // CLEARED, UNCLEARED, STALE (see CLEARANCE_CARDS) -- or '' for all of it.
  // Cleared on the way out, as the Supply Type is.
  const [clearance, setClearance] = useState('');
  // Those cards' figures, `{ CLEARED, UNCLEARED, STALE }` each `{ count,
  // cheques, amount }` -- asked for apart from the summary, since Stale and
  // Uncleared count to the "Ageing as of" date. Null until the first answer.
  const [clearanceFigures, setClearanceFigures] = useState(null);
  // Bumped after an action on the rows, which can move a GRN into Uncleared
  // (sending it on to the bank), so those figures are counted again.
  const [clearanceVersion, setClearanceVersion] = useState(0);
  // The day a bill with no cheque yet counts its Ageing to -- the "Ageing as
  // of" input on the Accounts views, today until changed. The table and the
  // export both read it; see services/ageing.js.
  const [ageingAsOf, setAgeingAsOf] = useState(todayIso);
  // Which half of Total GRNS is showing, or '' for both. Meaningless on the
  // other tabs, and cleared on the way out of this one.
  const [matchFilter, setMatchFilter] = useState('');
  // The branches ticked in the Location picker, by the names the configuration
  // screen gives them -- one or several -- or [] for every branch in scope.
  // Unlike the two filters above it is not about a tab: it narrows the whole
  // page -- rows, cards, option counts and the export -- and it survives
  // moving between tabs, because "the Secunderabad numbers" is a question
  // every tab answers.
  const [location, setLocation] = useState([]);
  // 'ELIGIBLE', 'NOT_ELIGIBLE', 'NON_MSME', or '' for every vendor -- the MSME
  // dropdown. A scope like Location: every tab, card, count and export follows
  // it, and it survives moving between tabs. See MsmeFilter.jsx.
  const [msme, setMsme] = useState('');
  // Which desk the BPAD tab is narrowed to -- one value of the register's own
  // Pending With Dept. column -- or '' for every one of them. It belongs to
  // that tab the way matchFilter belongs to Total GRNS, and `departments` is
  // the list to offer, which only BpadView's own call can know.
  const [dept, setDept] = useState('');
  const [departments, setDepartments] = useState([]);
  // Which desk the PENDING view is narrowed to, set by the breakdown cards
  // under it, or '' for every one of them. Separate state from `dept` above
  // even though both hold a value of the same register column: that one
  // narrows the BPAD tab and this one narrows the reconciliation rows, they
  // are never on screen together, and sharing one would carry a filter from
  // one view into the other the moment the view changed.
  const [pendingDept, setPendingDept] = useState('');
  // The table's sort by an ageing column, `{ key, dir }` -- pressing the
  // column's header sets it (see nextAgeSort) -- or null for the table's usual
  // order. Applied only while its column is on screen (activeAgeSort below),
  // and cleared on the way to another view, as the view's filters are.
  const [ageSort, setAgeSort] = useState(null);
  // Whether the BPAD tab is narrowed to the Not Integrated in Accounts
  // card's bills: at Accounts in the register, with no GRN in the Vendor
  // Ageing report. Its own state rather than a value of `dept`, and never on
  // at the same time as a desk.
  const [notIntegrated, setNotIntegrated] = useState(false);
  // The Accounts Received Date that card counts from, to the latest -- the
  // "Accounts received from" picker, on the BPAD view while that card is
  // pressed -- or '' for every date.
  // Starts empty -- every date -- so the card counts the same bills as the
  // Accounts desk card under Pending GRNs at BPAD, and the oldest bills stuck
  // at Accounts are not the ones a default date hides. Kept across views, like
  // the "as of" date, so a date picked is still set on return.
  const [accountsFrom, setAccountsFrom] = useState('');
  // The card's figure, `{ count, grns, amount, accountsFrom }`, handed up by
  // BpadView from the register's own call -- the same way `departments` is.
  const [notIntegratedFigure, setNotIntegratedFigure] = useState(null);
  // Which stretches of the process the GRNS SPAN tab measures -- `{ from, to }`
  // pairs of checkpoints, empty for every stage. It lives here rather than in
  // the tab because the Export button lives here too, and a file that carried
  // eleven stage columns after the screen had been narrowed to two would be a
  // different report from the one it was taken off.
  const [spans, setSpans] = useState([]);
  // The GRN age view's day-range tab pressed -- an AGE_BUCKETS key (0-30 ...
  // over-365, services/stages.js) -- or '' for every row. The tabs show while
  // exactly one span is picked; held here with the spans, for the export's
  // sheet per range. See TurnaroundView.
  const [ageBucket, setAgeBucket] = useState('');
  // Which GRNs the GRN age view measures: the card pressed over it -- Total
  // GRNS (every GRN), BPAD (the GRNs the register has an entry for), Accounts
  // or Pending. Total GRNS until one is pressed, as the page itself opens on
  // the whole population. A GRN the ageing report does not have yet is listed
  // with its dates and day counts empty. Let go of on the way to another
  // view, as the other cards' narrowings are (see selectStatus).
  const [ageSection, setAgeSection] = useState(ALL_GRNS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Acting on several GRNs paid by the same cheque in one action, instead of
  // one dropdown per row -- sending several to CSD, receiving several back
  // from it, or forwarding several on to Bank, Vendor or Courier. `multiMode`
  // is the checkbox column showing at all; `selected` is which GRN numbers
  // are ticked within it. Both live here rather than in ResultsTable because
  // the toggle and the bulk action controls sit in this page's toolbar,
  // beside the search box.
  const [multiMode, setMultiMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkSending, setBulkSending] = useState(false);
  // Which destination the bulk forward dialog is open for (VENDOR or
  // COURIER), or null -- Bank has nothing further to collect and acts at
  // once, the same as the per-row picker. Its own error stays apart from the
  // table's, same reason ResultsTable keeps forwardFormError apart: a
  // rejected submit has to stay on the dialog where the fields are.
  const [bulkForwardTo, setBulkForwardTo] = useState(null);
  const [bulkForwardError, setBulkForwardError] = useState('');

  // `search` is what is in the box; `q` is what has been asked for. Typing
  // "SRI VENKATESWARA" would otherwise be sixteen round trips.
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  // The batch list is no longer a choice, only a count -- and the one thing
  // that tells an empty database apart from a slow one.
  useEffect(() => {
    api
      .listBatches()
      .then(({ batches: list }) => {
        setBatches(list);
        if (list.length === 0) setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  // `csdOn.hospital` is the session's view of the hospitals' CSD steps switch.
  // The request does not send it, but the summary is counted under that switch
  // -- the Accounts Queue is a wider population with the steps off -- so when
  // the session learns it was thrown, the cards are read again. So are they
  // after a cheque detail is typed over (`summaryVersion`).
  //
  // Only the latest request may answer. A switch thrown while an earlier
  // summary was still on its way would otherwise let that one land last, and
  // leave the cards counted under the setting that had just been left.
  useEffect(() => {
    if (!batchId) return undefined;
    let superseded = false;
    api
      .summary(batchId, { q, location, msme })
      .then(({ summary: s }) => {
        if (!superseded) setSummary(s);
      })
      .catch((err) => {
        if (!superseded) setError(err.message);
      });
    return () => {
      superseded = true;
    };
  }, [batchId, q, location, msme, csdOn.hospital, summaryVersion]);

  // The Cheque Prepared section's cards -- Cheque Cleared, Uncleared, Stale --
  // only while it shows: counted to the "Ageing as of" date, which nothing in
  // the summary is, so moving the date asks for these again and not for the
  // whole summary. `summaryVersion` and `clearanceVersion` are not read: they
  // are bumped once a cheque detail is typed over, or a GRN is acted on, either
  // of which can move a GRN between the cards. Only the latest request may
  // answer, as with the summary.
  useEffect(() => {
    // Out of the section, the figures are let go of: opened again -- perhaps
    // for another branch or date -- the cards read "…" until their own answer
    // lands, rather than the last visit's numbers.
    if (!batchId || !inChequePrepared) {
      setClearanceFigures(null);
      return undefined;
    }
    let superseded = false;
    api
      .chequeClearance(batchId, { q, location, msme, asOf: ageingAsOf })
      .then(({ clearance: figures }) => {
        if (!superseded) setClearanceFigures(figures);
      })
      .catch((err) => {
        if (!superseded) setError(err.message);
      });
    return () => {
      superseded = true;
    };
  }, [batchId, inChequePrepared, q, location, msme, ageingAsOf, summaryVersion, clearanceVersion]);

  // The hospitals' CSD steps switch, as the answers on hand were worked out
  // under it. Each answer says so itself (`csdStepsOff` -- see
  // services/csdSteps.js), and that is what is read here rather than the
  // session's view of the switch: rows have to be drawn, and acted on, by the
  // rule they came back under, and the session can be a request behind.
  //
  // Two, because the cards and the rows are separate requests. `cardsStepsOn`
  // is the summary's. `rowsStepsOn` is the rows' -- what the table, the Action
  // dropdown and the bulk actions go by -- and until any rows are on hand the
  // summary's stands in for it. `data` only ever holds a rows answer: BPAD and
  // the ageing view fetch their own, in their own components.
  //
  // Before the summary has arrived the session's view stands in for it, so the
  // row of cards -- and the workbook taken off it -- is right from the first
  // draw rather than from the first answer.
  const cardsStepsOn = summary ? stepsOnIn(summary) : csdOn.hospital;
  // On BPAD and the ageing view no rows are read here, so `data` is whatever
  // the view before them left behind -- answered, perhaps, before the switch
  // was thrown. There the summary's word stands instead: it is read again
  // whenever the session learns of a change, on every view.
  const rowsOnHand = Boolean(data) && status !== TURNAROUND && status !== BPAD;
  const rowsStepsOn = rowsOnHand ? stepsOnIn(data) : cardsStepsOn;

  // What each of those answers said, passed on to the session -- see
  // noteCsdSteps in context/AuthContext.jsx. The sidebar's CS Department link
  // goes by the session, and this is how it hears of a switch thrown while the
  // tab stayed in front. Nothing is asked of the server unless an answer
  // disagrees with what the session already holds.
  useEffect(() => {
    if (summary) noteCsdSteps('hospital', stepsOnIn(summary));
  }, [summary, noteCsdSteps]);
  // Only rows that are on hand for the view showing: an answer left behind by
  // an earlier view says what was true then, not now.
  useEffect(() => {
    if (rowsOnHand) noteCsdSteps('hospital', stepsOnIn(data));
  }, [data, rowsOnHand, noteCsdSteps]);

  // Which rows to ask for, as against which tab is showing. The two are the
  // same everywhere except Total GRNS with its filter set, where the tab decides
  // the layout and the filter decides the population.
  const rowStatus = status === ALL_GRNS && matchFilter ? matchFilter : status;
  // What the API is asked for. The same as rowStatus and the progress filter
  // everywhere but the Cheque Prepared and Cheque Not Prepared sections, which
  // are no status of the server's: each is the Accounts rows its card selects
  // -- see CHEQUE_PREPARED_TAB and CHEQUE_NOT_PREPARED_TAB.
  const sectionTab = accountsSectionTab(status);
  const apiStatus = sectionTab ? sectionTab.rowStatus : rowStatus;
  const apiProgress = sectionTab ? sectionTab.progress : progress;
  // Whether a BPAD register is on file for these GRNs. With one, the Pending
  // view is "Pending GRNs at BPAD": its card counts the bills the register
  // places at a desk (see bucketFigure), and the GRNs it has no entry for are
  // still at the GRN store -- not in BPAD, and counted by their own card on
  // the Total GRNS row. Whatever the search box says (bpad.onFile, not
  // bpad.count), so typing a search does not turn the view into another one.
  const registerOnFile = summary?.bpad?.onFile > 0;
  // So its rows are those same bills, unless a desk card has narrowed them to
  // one desk. IN_BPAD is the filter the export already gives the Pending
  // sheets (see sectionSheets), so the card, the table and the file agree.
  const apiDept = pendingDept || (rowStatus === 'PENDING' && registerOnFile ? IN_BPAD : '');
  // Those rows carry the register's desk and received dates (the server adds
  // them whenever a `dept` is asked for), so the table shows them -- with Age
  // from GRN Date by the BPAD tab's rule, and the "Age as of" picker for the
  // bills still at Stores. Wherever the Pending GRNs at BPAD rows are on
  // screen: its own view, and Total GRNS narrowed to its pending half, which
  // stands under the same cards and exports the same sheets.
  const showPendingBpad = rowStatus === 'PENDING' && registerOnFile;
  // And the Pending GRNs at GRN Store rows -- Total GRNS narrowed by that card.
  // The register has no entry for them, so there is no desk or received date
  // to show: only Age from GRN Date, counted to the same "Age as of" date as a
  // bill still at Stores, with the picker for it.
  const showGrnStoreAge = status === ALL_GRNS && pendingDept === NOT_IN_BPAD;
  // The Pending card over the GRN age view counts the Pending GRNs at BPAD
  // once a register is on file (see bucketFigure), so pressing it measures
  // those: the IN_BPAD the Pending view's own rows are asked with (apiDept).
  const ageDept = ageSection === 'PENDING' && registerOnFile ? IN_BPAD : '';
  // Which "as of" the toolbar's date picker is, where it shows: the Age from
  // GRN Date's on BPAD, Pending GRNs at BPAD and the GRN Store, the Ageing's
  // on the Accounts views -- and on BPAD with the Not Integrated in Accounts
  // card pressed, the Ageing its bills count from the Accounts Received Date.
  const ageAsOf =
    status === BPAD && notIntegrated
      ? 'notIntegrated'
      : status === BPAD || showPendingBpad
        ? 'bpad'
        : showGrnStoreAge
          ? 'store'
          : 'accounts';
  // Which ageing column the table shows, by the key the server sorts it under
  // -- Ageing on the Accounts views, Age from GRN Date on Pending GRNs at BPAD
  // and the GRN Store -- or '' for none. (BPAD's own sorts in BpadView.)
  const ageColumn = isAccountsSection(status)
    ? 'ageing'
    : showPendingBpad
      ? 'bpadAge'
      : showGrnStoreAge
        ? 'storeAge'
        : '';
  // The sort in force: the one pressed, while its column is on screen. Sent
  // with the "as of" date the column counts to, so the server orders every
  // page by the figures shown -- and asks again when that date moves.
  const activeAgeSort = ageSort && ageSort.key === ageColumn ? ageSort : null;
  const ageSortKey = activeAgeSort?.key ?? '';
  const ageSortDir = activeAgeSort?.dir ?? '';
  const ageSortAsOf = activeAgeSort ? ageingAsOf : '';
  // The date sent with the rows, only where the answer hangs on it: the sort's,
  // and what the Cheque Prepared section's Stale or Uncleared card, pressed,
  // counts to. Nowhere else does the server read it -- the Ageing column and
  // the Status pills are worked out here -- so moving the "Ageing as of" date
  // elsewhere neither asks again nor lets go of a Select multiple selection.
  const datedClearance = inChequePrepared && (clearance === 'STALE' || clearance === 'UNCLEARED');
  const rowsAsOf = ageSortAsOf || (datedClearance ? ageingAsOf : '');
  // Which rows request is the latest -- see loadRows.
  const rowsRequest = useRef(0);

  const loadRows = useCallback(() => {
    if (!batchId) return;
    // Every call supersedes the one before: an answer for a request that is no
    // longer the latest -- the view left before it landed, say, Accounts left
    // for its Cheque Not Prepared section -- is dropped rather than drawn under
    // the view that replaced it.
    const request = ++rowsRequest.current;
    const latest = () => request === rowsRequest.current;
    // Neither Turnaround nor BPAD is a reconciliation status -- /results would
    // reject either as an unknown filter. Both tabs fetch their own data, in
    // TurnaroundView and BpadView.
    if (status === TURNAROUND || status === BPAD) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .results(batchId, {
        status: apiStatus,
        page,
        pageSize,
        q,
        progress: apiProgress,
        action,
        // Only the Accounts views show the Action dropdown, so only they need
        // the counts beside its options.
        actionCounts: isAccountsSection(status),
        location,
        msme,
        dept: apiDept,
        supplyType: inChequeNotPrepared ? supplyType : undefined,
        // Cheque Cleared, Uncleared or Stale, inside the Cheque Prepared section.
        clearance: inChequePrepared ? clearance : undefined,
        view: byCheque ? ACCOUNTS_CHEQUE_VIEW : undefined,
        sort: ageSortKey,
        sortDir: ageSortDir,
        asOf: rowsAsOf,
      })
      .then((result) => {
        if (latest()) setData(result);
      })
      .catch((err) => {
        if (latest()) setError(err.message);
      })
      .finally(() => {
        if (latest()) setLoading(false);
      });
  }, [
    batchId,
    status,
    apiStatus,
    page,
    pageSize,
    q,
    apiProgress,
    action,
    location,
    msme,
    apiDept,
    inChequeNotPrepared,
    supplyType,
    inChequePrepared,
    clearance,
    byCheque,
    ageSortKey,
    ageSortDir,
    rowsAsOf,
    // Not sent with the request: the rows are answered under the hospitals'
    // CSD steps switch, so when the session learns it was thrown they are read
    // again, as the summary is -- and the table follows the switch at once
    // rather than at the next filter.
    csdOn.hospital,
  ]);

  useEffect(loadRows, [loadRows]);

  // A ticked GRN belongs to the page of rows it was ticked on -- changing any
  // of that page's own inputs invalidates the selection rather than carrying
  // it, silently, onto a different set of rows.
  useEffect(() => {
    setSelected(new Set());
    setMultiMode(false);
  }, [
    batchId,
    rowStatus,
    page,
    pageSize,
    q,
    progress,
    action,
    location,
    msme,
    pendingDept,
    supplyType,
    clearance,
    byCheque,
    ageSortKey,
    ageSortDir,
    rowsAsOf,
  ]);

  /**
   * The rows read again after an action on them -- a send, a receive, a
   * forward -- and, on the Cheque Prepared section, its cards counted again:
   * a GRN sent on to the bank becomes Uncleared.
   */
  function reloadAfterAction() {
    loadRows();
    if (inChequePrepared) setClearanceVersion((v) => v + 1);
  }

  /*
   * The three things "Select multiple" can batch, mirroring the row's own
   * journey -- see the predicates in services/resultsViews.js, which the
   * Accounts Department applies to the same rows. Only the CSD one asks anything of
   * this account, so only it takes the grant.
   *
   * The receive one takes the CSD steps switch the rows were answered under
   * (rowsStepsOn): off, a GRN sent to CSD is Accounts' to receive without
   * waiting for CSD to hand it back. Wrapped, here and in bulkCategory, rather
   * than handed over bare -- every() and filter() pass a row's index second,
   * which is where that switch goes.
   */
  const canBulkCsd = (row) => bulkCsdEligible(row, canHandToCsd(can));
  const canBulkReceive = (row) => bulkReceiveEligible(row, rowsStepsOn);
  const canBulkForward = bulkForwardEligible;
  const bulkCategory = (row) => bulkCategoryOf(row, canHandToCsd(can), rowsStepsOn);

  /**
   * Ticking one row also ticks every other row on the page still eligible for
   * the SAME action that shares its cheque number -- a cheque pays a group of
   * GRNs together, so selecting one of them is read as meaning the whole
   * group. Restricted to the same category so ticking a row awaiting CSD
   * never silently drags in a same-cheque row that has already come back from
   * it. Unticking only lets go of the one row: narrowing the group back down
   * is a deliberate choice, not one this page should second-guess by dragging
   * the rest off with it.
   */
  function toggleSelectRow(row) {
    setSelected((prev) => {
      const next = new Set(prev);
      const key = grnKeyOf(row);
      if (next.has(key)) {
        next.delete(key);
        return next;
      }
      next.add(key);
      const category = bulkCategory(row);
      if (row.chequeNo && category) {
        for (const r of data?.rows || []) {
          if (r.chequeNo === row.chequeNo && bulkCategory(r) === category) next.add(grnKeyOf(r));
        }
      }
      return next;
    });
  }

  function exitMultiMode() {
    setMultiMode(false);
    setSelected(new Set());
  }

  // `selected` holds grnKeyOf keys -- a GRN's number and Location -- so two
  // branches' GRNs of one number are ticked one at a time.
  const selectedRows = (data?.rows || []).filter((row) => selected.has(grnKeyOf(row)));

  /** What the bulk buttons call the selection: GRNs, or cheques on Cheque view. */
  const selectedLabel = byCheque
    ? `${selected.size} cheque${selected.size === 1 ? '' : 's'}`
    : `${selected.size}`;

  /**
   * The rows a bulk action actually acts on: the ticked rows, or on Cheque view
   * every still-eligible bill the ticked cheques pay -- see chequeGroups.js.
   */
  function bulkTargets(eligible) {
    if (!byCheque) return selectedRows;
    return expandCheques(
      selectedRows,
      (row) => resultsChequeBills(batchId, row, eligible),
      grnKeyOf,
    );
  }

  const allSelectedCsd = selectedRows.length > 0 && selectedRows.every(canBulkCsd);
  const allSelectedReceive = selectedRows.length > 0 && selectedRows.every(canBulkReceive);
  const allSelectedForward = selectedRows.length > 0 && selectedRows.every(canBulkForward);

  /**
   * Send every ticked row to CSD in one go. Each still goes over as its own
   * POST -- the server has no bulk endpoint of its own -- but firing them
   * together and reloading once is what makes it read as one action rather
   * than one dropdown per row.
   */
  async function sendSelectedToCsd() {
    if (selectedRows.length === 0) return;
    setBulkSending(true);
    setError('');
    try {
      const targets = await bulkTargets(canBulkCsd);
      await Promise.all(
        targets.map((row) =>
          api.sendToCsd({ ...row, batchId: typeof batchId === 'number' ? batchId : null }),
        ),
      );
      exitMultiMode();
      reloadAfterAction();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkSending(false);
    }
  }

  /**
   * Acknowledge every ticked row CSD has handed back, in one go -- or, with the
   * CSD steps off, every ticked row sent to CSD: see canBulkReceive.
   */
  async function receiveSelected() {
    if (selectedRows.length === 0) return;
    setBulkSending(true);
    setError('');
    try {
      const targets = await bulkTargets(canBulkReceive);
      await Promise.all(targets.map((row) => api.receiveAccountsReturn(row.csdDispatchId)));
      exitMultiMode();
      reloadAfterAction();
    } catch (err) {
      setError(err.message);
      // Drawn with the CSD steps off, a refusal may mean they have been
      // switched back on since: the rows are read again, which brings the
      // switch they are now answered under.
      if (!rowsStepsOn) loadRows();
    } finally {
      setBulkSending(false);
    }
  }

  /** Bank: nothing further to say, so this acts on every ticked row at once. */
  async function forwardSelectedSimple(to) {
    if (selectedRows.length === 0) return;
    setBulkSending(true);
    setError('');
    try {
      const targets = await bulkTargets(canBulkForward);
      await Promise.all(targets.map((row) => api.forwardAccountsReturn(row.csdDispatchId, { to })));
      exitMultiMode();
      reloadAfterAction();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkSending(false);
    }
  }

  /**
   * Vendor or Courier for every ticked row: the bulk dialog's own submit, once
   * its fields are in. One form, filled in once, and the same answer is
   * copied onto every selected row's own dispatch -- see the note on
   * ForwardDetailsDialog for why `route: 'OTHERS'` is translated back into
   * `to: 'OTHERS'` here, same as the single-row version in ResultsTable does.
   */
  async function submitBulkForward({ route, name, mobile, date, courierName, docketNo, remarks }) {
    const to = bulkForwardTo === 'VENDOR' && route === 'OTHERS' ? 'OTHERS' : bulkForwardTo;
    setBulkSending(true);
    setBulkForwardError('');
    try {
      const targets = await bulkTargets(canBulkForward);
      await Promise.all(
        targets.map((row) =>
          api.forwardAccountsReturn(row.csdDispatchId, {
            to,
            ...(to === 'VENDOR' ? { route } : {}),
            ...(to === 'OTHERS' ? { remarks } : {}),
            ...(to === 'COURIER' ? { courierName, docketNo, date } : {}),
            ...(to === 'VENDOR' || to === 'OTHERS' ? { name, mobile, date } : {}),
          }),
        ),
      );
      setBulkForwardTo(null);
      exitMultiMode();
      reloadAfterAction();
    } catch (err) {
      setBulkForwardError(err.message);
    } finally {
      setBulkSending(false);
    }
  }

  function selectStatus(next) {
    // Moving onto or off a Cheque view table -- Accounts, or its Cheque
    // Prepared section -- changes the rows' shape; drawing the old rows under
    // the new columns until the reload lands would show a broken table.
    const byChequeIn = (s) => s === VALID || s === CHEQUE_PREPARED_VIEW;
    if (accountsView === ACCOUNTS_CHEQUE_VIEW && byChequeIn(next) !== byChequeIn(status)) setData(null);
    // BPAD and Turnaround fetch their own rows, so what is held here is still
    // whatever view came before them. Leaving one for Accounts -- which the
    // BPAD view's Accounts card does -- would otherwise draw that older view's
    // rows under the Accounts layout until the reload lands, which reads as
    // the page having filtered rather than moved.
    if (status === BPAD || status === TURNAROUND) setData(null);
    // The two sections are narrowings of Accounts: entering or leaving one
    // would otherwise draw the other view's rows under this one's cards until
    // the reload lands.
    if (next !== status && (accountsSectionTab(next) || accountsSectionTab(status))) {
      setData(null);
    }
    setStatus(next);
    setPage(1);
    // These values only ever appear on a GRN that reached accounts, so carrying
    // the filter onto Pending would show an empty tab with no visible reason why.
    // The Action filter the same: its dropdown is only on the Accounts views.
    // Cleared on any change of view as well, so an Action picked inside either
    // section does not follow Back out to Accounts.
    if (next !== VALID || next !== status) {
      setProgress('');
      setAction('');
    }
    // The Supply Type cards belong to the Cheque Not Prepared section, and
    // Cheque Cleared, Uncleared and Stale to the Cheque Prepared one.
    if (next !== CHEQUE_NOT_PREPARED_VIEW) setSupplyType('');
    if (next !== CHEQUE_PREPARED_VIEW) setClearance('');
    // A view opens in its usual order, as it opens unnarrowed.
    if (next !== status) setAgeSort(null);
    // The match filter belongs to Total GRNS and its dropdown is only rendered
    // there, so leaving it set would go on narrowing the next view invisibly.
    if (next !== ALL_GRNS) setMatchFilter('');
    // Same for the department and the Not Integrated card: both narrow the
    // BPAD register's own rows, and no other tab has either to be narrowed by.
    if (next !== BPAD) {
      setDept('');
      setNotIntegrated(false);
    }
    // And the card pressed over the GRN age view, which only that view
    // measures by: it opens on Total GRNS again, as it did the first time.
    if (next !== TURNAROUND) setAgeSection(ALL_GRNS);
    // And the desk breakdown, which belongs to the pending rows. Cleared on
    // the way to anything else rather than only on the way to a view without
    // cards, because it narrows the rows themselves: left set, it would go on
    // hiding rows on a view that shows nothing to say why.
    //
    // The Pending GRNs at GRN Store card's value too, on the way to Pending:
    // that card is on the Total GRNS row, and Pending is "Pending GRNs at
    // BPAD" -- carried over, it would list only the GRNs that are not in BPAD,
    // under a row with no card lit to say so.
    if (next !== 'PENDING' || pendingDept === NOT_IN_BPAD) setPendingDept('');
  }

  /**
   * Narrow the pending rows to one BPAD desk, or '' for every one of them.
   *
   * Page 1, for the reason every other narrowing resets it: page 4 of the
   * whole queue is rarely page 4 of one desk's share of it.
   */
  function selectPendingDept(next) {
    setPendingDept(next);
    setPage(1);
  }

  /**
   * An ageing column's header, pressed: oldest first, then newest first, then
   * the usual order -- see nextAgeSort. Page 1, since the first page of a new
   * order is the one that answers it.
   */
  function selectAgeSort(key) {
    setAgeSort((current) => nextAgeSort(current, key));
    setPage(1);
  }

  /**
   * The GRN age view's spans, changed: any change lets go of the day-range tab
   * pressed. The tabs measure the one span picked, so a different span -- or a
   * second one, which hides them -- is a different question.
   */
  function selectSpans(next) {
    setSpans(next);
    setAgeBucket('');
  }

  /**
   * The "as of" picker's value, or '' for today. A value the server could not
   * sort to -- a mistyped five-digit year -- is not kept (see
   * isAccountsFromDay): a sorted ageing column sends this date. And while one
   * is sorted, moving the date reorders the rows, so the first page of the
   * new order shows, as it does when the sort itself changes. So it does while
   * the Stale or Uncleared card is pressed: they are counted to this date, so
   * moving it changes which rows they list.
   */
  function selectAgeingAsOf(next) {
    if (next && !isAccountsFromDay(next)) return;
    setAgeingAsOf(next || todayIso());
    if (activeAgeSort || datedClearance) setPage(1);
  }

  /** Narrow the Cheque Not Prepared section to one Supply Type, or '' for all of it. */
  function selectSupplyType(next) {
    setSupplyType(next);
    setPage(1);
  }

  /**
   * Narrow the Cheque Prepared section to Cheque Cleared, Uncleared or Stale
   * -- a CLEARANCE_CARDS value -- or '' for all of it.
   */
  function selectClearance(next) {
    setClearance(next);
    setPage(1);
  }

  /**
   * Narrow the BPAD tab to one department, or '' for every one of them.
   *
   * Clears the Not Integrated card, which is already a narrowing of one desk
   * -- the two together would be no rows or that card's own rows, and an
   * empty table with two things lit up says nothing about which one emptied
   * it.
   */
  function selectDept(next) {
    setDept(next);
    if (next) setNotIntegrated(false);
  }

  /**
   * Show only the Not Integrated in Accounts bills. The desk filter goes, the
   * same exclusion from the other side: any desk but Accounts has none of
   * these bills, so one left on beside it would only ever empty the table.
   */
  function selectNotIntegrated() {
    setNotIntegrated(true);
    setDept('');
  }

  /**
   * The "Accounts received from" picker's value, or '' to count every date.
   * A value the server could not count from -- a mistyped five-digit year --
   * is not kept, so the picker goes back to the last good date and nothing on
   * the tab ever asks with a date it cannot use. See isAccountsFromDay.
   */
  function selectAccountsFrom(next) {
    if (next && !isAccountsFromDay(next)) return;
    setAccountsFrom(next);
  }

  /** Switch the Accounts table between a row per GRN and a row per cheque. */
  function selectAccountsView(next) {
    if (next === accountsView) return;
    setAccountsView(next);
    setPage(1);
    // The rows on hand are the other view's shape -- see selectStatus.
    setData(null);
  }

  /** Narrow every figure on the page to the branches ticked, or [] for all of them. */
  function selectLocation(next) {
    setLocation(next);
    // Page 7 of one branch is rarely a page of another.
    setPage(1);
  }

  /** Narrow every figure on the page to MSME or Non-MSME vendors, or '' for all. */
  function selectMsme(next) {
    setMsme(next);
    setPage(1);
  }

  /** Show one half of Total GRNS, or both. */
  function selectMatchFilter(next) {
    setMatchFilter(next);
    setPage(1);
    // Total GRNS narrowed to its pending half shows the desk cards too, since
    // those are the same rows -- but changing which half is showing changes
    // the population under them, so the desk goes back to all of them. The
    // GRN Store card's value as well: the pending half is headed by Pending
    // GRNs at BPAD and has no GRN Store card to show it is still set.
    if (next !== 'PENDING' || pendingDept === NOT_IN_BPAD) setPendingDept('');
  }

  /**
   * Narrow the table to one value of the Status column.
   *
   * Choosing one moves to Valid GRNS if it is not already showing: only a GRN
   * that reached accounts can have been sent anywhere or paid by cheque, so the
   * rows being asked for are all valid ones, and leaving the Pending tab up
   * would answer the question with an empty table.
   */
  function selectProgress(next) {
    // Cheque prepared and Cheque not prepared each have a section of their
    // own, which their cards open -- so choosing one here opens that too,
    // rather than narrowing Accounts in place with no card on the row to show
    // for it.
    const section = [CHEQUE_PREPARED_TAB, CHEQUE_NOT_PREPARED_TAB].find((tab) => tab.progress === next);
    if (section) {
      selectStatus(section.status);
      return;
    }
    setProgress(next);
    setPage(1);
    if (next && status !== VALID) {
      setStatus(VALID);
      setMatchFilter('');
      // Not through selectStatus, so its clearing is repeated here for the
      // narrowings that belong to the other Accounts views.
      setSupplyType('');
      setClearance('');
    }
  }

  /**
   * Narrow the rows to where they have got to, inside whichever card is
   * selected -- or '' for anywhere. The card stays as it is: the two answer
   * different questions, and together they are the rows answering both.
   *
   * Picking one from the GRN age view moves to Accounts, the one view whose
   * rows have an Action column for it to be about.
   */
  function selectAction(next) {
    // The two sections are Accounts rows too, so they stay.
    if (next && !isAccountsSection(status)) selectStatus(VALID);
    setAction(next);
    setPage(1);
  }

  // The views this page has shown, for the Back button -- the view only. A
  // card or dropdown narrowing it is not a step Back walks through; returning
  // opens the view the way the View dropdown does, unnarrowed. Total GRNS is
  // where the page opens, so Back is not offered there.
  const sectionTrail = useSectionTrail(status, selectStatus, ALL_GRNS);
  const describeSection = (s) => TABS.find((tab) => tab.status === s)?.label ?? s;

  if (batches.length === 0 && !loading) {
    return (
      <div className="empty empty--page">
        <h2>Nothing uploaded yet</h2>
        <p>Upload the GRN report and the Vendor Ageing report to see which GRNs are still pending.</p>
        <button className="primary" type="button" onClick={() => navigate('/upload')}>
          Go to upload
        </button>
      </div>
    );
  }

  // The Status dropdown's own options, built from the summary the page just
  // loaded rather than from a fixed list -- see progressFilterOptions.
  const progressFilters = progressFilterOptions(summary, progress);

  // The Action dropdown's options, with the counts the rows came back with --
  // how many each leaves inside the card as it stands. Only the Accounts
  // view's rows carry them; anywhere else the rows on hand are another view's.
  //
  // Under the CSD steps switch those rows were answered with: off, the stages
  // only CSD could move a GRN through are not offered. The Action already
  // chosen is handed over too, so it stays on the list while it is what
  // narrows the table -- and the summary's count of GRNs CSD rejected, which
  // is what keeps CSD rejected on offer then, as it keeps its card on the row.
  // See actionFilterOptions.
  const actionFilters = actionFilterOptions(isAccountsSection(status) ? data?.actionCounts : null, {
    stepsOn: rowsStepsOn,
    selected: action,
    rejected: summary?.csd?.REJECTED?.count ?? 0,
  });

  /**
   * The BPAD row's desk cards with Not Integrated in Accounts added last,
   * after every desk. The desks keep their own order. Left off until
   * BpadView's first answer brings its figure.
   */
  const withNotIntegrated = (desks) => {
    if (!notIntegratedFigure) return desks;
    // `countedFrom` is the date the figure was counted from, which the card
    // prints -- so its words and its number never describe two different
    // dates while a new count is on its way. `accountsFrom` is the date as
    // picked, which the card's sheet in the export asks for.
    const card = {
      ...NOT_INTEGRATED_CARD,
      ...notIntegratedFigure,
      countedFrom: notIntegratedFigure.accountsFrom ?? '',
      accountsFrom,
    };
    return [...desks, card];
  };

  // The cards this view shows, in the order CARDS_FOR names them.
  //
  // Keyed on `rowStatus` rather than `status`, so narrowing Total GRNS to one
  // of its halves brings that half's cards with it: those are the same rows
  // the Accounts view would put on screen, from the same call, so the figures
  // standing over them should be the same too.
  const cards = [
    ...(CARDS_FOR[rowStatus] ?? [])
      .map((id) => CARD_BY_ID[id])
      .filter(Boolean)
      // Nothing in the register yet: a GRN Store card would report a zero
      // about a file nobody has uploaded. On whether a register is on file at
      // all, not on its entries -- a register that knew none of these GRNs
      // leaves every pending one at the GRN store, which is this card's count.
      .filter((card) => card.kind !== 'missing' || registerOnFile)
      // The Cheque Not Prepared section's "Not in Vendor Master" card, only
      // while there are such GRNs -- see SUPPLY_TYPE_CARDS.
      .filter((card) => cardShown(card, summary, supplyType))
      // The CSD stage cards, only while the hospitals' CSD steps are on -- the
      // summary says once they are off. CSD Rejected stays while it still
      // counts a GRN, and so does whichever of the four is narrowing the table
      // (`progress`). See csdCardShown.
      .filter((card) => csdCardShown(card, summary, progress, cardsStepsOn)),
    // The BPAD view's whole row, built here rather than in CARDS_FOR because
    // it is the register's own data: whatever desks the uploaded file happens
    // to name.
    //
    // Every card here is a filter on the rows below: pressing one narrows the
    // tab to it, and the BPAD card heading the row goes back to everything.
    // No card for the GRNs the register has no entry for: they are not in
    // BPAD and not on this tab -- their card, Pending GRNs at GRN Store,
    // stands on the Total GRNS row (see TOTAL_ROW).
    //
    // Suppressed entirely with no register entries for these GRNs -- none
    // uploaded, or one that knew none of them -- where a row of zeroes would
    // sit over BpadView's own notice saying so and answer a question nobody
    // asked. On bpadRegister, the entries the tab lists, rather than bpad,
    // which also counts the GRNs the register had no entry for.
    //
    // Headed by the BPAD count card itself, the way Pending and Accounts lead
    // with their own count: pressing it clears the desk and Not Integrated
    // filters. See rowHead.
    ...(status === BPAD && summary?.bpadRegister?.count > 0
      ? [
          CARD_BY_ID[BPAD],
          // Accounts is the one desk this page has a section of its own for,
          // so its card opens that section instead of filtering the register
          // to it -- see the deptAccounts branch in the row below. Split here
          // rather than tested at render time so the export knows about it too
          // (cardSheet in resultsViews.js).
          ...withNotIntegrated(
            departments.map((d) => ({ kind: isAccountsDept(d.dept) ? 'deptAccounts' : 'dept', ...d })),
          ),
        ]
      : []),
    // Where the pending ones are pending -- the register's Pending With Dept.
    // for each of them, grouped. "Pending" says only that the ageing report
    // has not picked a GRN up yet; it does not say where it stopped, and that
    // is the next thing anybody reading the figure wants. These answer it.
    //
    // Behind the four counts rather than instead of them, so the row still
    // opens with the same four cards it opens with on every other view and
    // pressing one of these never moves another out from under the pointer.
    //
    // Keyed on rowStatus, so Total GRNS narrowed to its pending half gets them
    // too: same rows below, same figures above. Suppressed when there are no
    // pending GRNs at all, where a row of zeroes would be reporting on an
    // empty table. They sum to the Pending card exactly -- see
    // pendingDepartments in routes/results.js.
    //
    // Suppressed with no register uploaded as well: the breakdown is the
    // register's answer, and without one every pending GRN falls into its
    // "cannot place this" bucket -- one card repeating the count beside it.
    ...(rowStatus === 'PENDING' && summary?.PENDING?.count > 0 && registerOnFile
      ? (summary.pendingDepartments ?? [])
          // Not the register's "cannot place this" bucket: those are the GRNs
          // still at the GRN store, and they have their own card on the Total
          // GRNS row. Leaving it off here is also what makes these desks sum
          // to the Pending figure beside them -- see bucketFigure.
          .filter((d) => d.dept !== NOT_IN_BPAD)
          .map((d) => ({ kind: 'pendingDept', ...d }))
      : []),
  ];
  // The row as drawn: on Accounts (and Total GRNS narrowed to its Moved to
  // accounts half, the same row) each group's title ahead of its cards --
  // Accounts, then CSD. Every other row as it is. Drawing only: the export
  // reads `cards`. See titledCards.
  const cardRow = titledCards(cards, rowStatus === VALID ? ACCOUNTS_ROW_GROUPS : null);
  /**
   * What a count card prints. Everything reads its own bucket off the summary,
   * except Pending once a BPAD register has been uploaded.
   *
   * The register places every pending bill at a desk, and the ones it has no
   * entry for are not pending anywhere in that process -- they are the GRNs
   * still at the GRN store, counted by their own card on the Total GRNS row.
   * So with a register on file the Pending figure is the bills the register
   * actually places (175 of 183 here), and without one it is the whole bucket,
   * there being nothing to tell the two apart.
   *
   * Summed from the desk breakdown the summary already carries, so it is the
   * same scope -- same search, same branch -- as the figure it is taken from.
   */
  const bucketFigure = (card) => {
    // `summary` is null until the first load lands, and these run before it
    // -- the export's sheet list is built on every render, not only once the
    // cards are on screen.
    const own = tabFigure(card, summary) ?? { count: 0, amount: 0 };
    if (card.status !== 'PENDING' || !registerOnFile || !summary.pendingDepartments) return own;
    // No desk placed at all is a zero, not the whole bucket: the rest are on
    // the GRN Store card, and counting them here too would count them twice.
    const placed = summary.pendingDepartments.filter((d) => d.dept !== NOT_IN_BPAD);
    return placed.reduce(
      (sum, d) => ({ count: sum.count + d.count, amount: sum.amount + (d.amount ?? 0) }),
      { count: 0, amount: 0 },
    );
  };

  /**
   * What a count card is called. Only Pending changes with the data: with a
   * BPAD register on file its figure is the bills that register places at a
   * desk (see bucketFigure), so the card says where they are pending rather
   * than leaving the reader to work out why it is not the whole bucket.
   * Without a register it is every pending GRN, and the plain name is right.
   */
  const bucketLabel = (card) => {
    if (card.status !== 'PENDING') return card.label;
    return registerOnFile ? 'Pending GRNs at BPAD' : 'Pending GRNs';
  };

  /**
   * What a count card prints: `{ value, amount, hint }`. The Cheque Prepared
   * section's own card leads with its cheque count on Cheque view, as the card
   * on the Accounts row that opens it does (headCardFigures); every other count
   * card reads bucketFigure and its own hint.
   */
  const bucketShown = (card) => {
    if (card.status === CHEQUE_PREPARED_VIEW) return headCardFigures(card, summary, byCheque);
    const figure = bucketFigure(card);
    return { value: figure.count ?? 0, amount: figure.amount ?? 0, hint: card.hint };
  };

  // Which bucket the view is about, for the one card that gets the ring. On
  // the GRN age view that is the population being measured rather than the
  // view's own name -- the card pressed, see ageSection.
  const activeBucket = status === TURNAROUND ? ageSection : rowStatus;

  /**
   * The section showing, as its own entry in TABS -- the first sheet of the
   * export, and the population the cards below divide.
   *
   * Keyed on `rowStatus` for the reason the cards are: Total GRNS narrowed to
   * one of its halves is showing that half's rows under that half's cards, so
   * the file taken off it should be that half and its breakdown rather than
   * the whole population under someone else's cards.
   */
  const section = TABS.find((tab) => tab.status === rowStatus) ?? TABS[0];

  /**
   * What Export Excel will hand back: the section's own sheet, then a sheet
   * per card below it -- read off the very cards rendered further down, so the
   * file and the row cannot name different things. One sheet on the ageing
   * view, whose cards divide nothing; see sectionSheets.
   *
   * Worked out here rather than inside the handler because the button's
   * tooltip promises a sheet per card and has to stop promising it where there
   * is only the one.
   */
  const exportSheets = sectionSheets(section, cards, {
    // The sheets are named after the cards they were taken off -- Pending
    // reads "Pending GRNs at BPAD" once a register is uploaded, and the GRN
    // store card has a name of its own.
    labelFor: (card) => (card.kind === 'bucket' ? bucketLabel(card) : card.label),
    // ...and with a register on file the Pending sheets hold the bills it
    // places, which is the figure that card carries.
    pendingInBpad: registerOnFile,
    // On the GRN age view, a sheet per day-range tab, while exactly one span
    // is picked and the tabs show.
    ageSpan: status === TURNAROUND ? ageTabSpan(chainFor(HOSPITAL_CHAIN, csdOn.hospital), spans) : null,
    // ...and the GRNs that view measures: the card pressed, under the name it
    // shows, with the desk the Pending card counts by (ageDept).
    ageSection:
      status === TURNAROUND
        ? { section: ageSection, dept: ageDept, label: bucketLabel(CARD_BY_ID[ageSection]) }
        : null,
    // The date the Cheque Prepared section's Stale and Uncleared sheets count
    // to, and the Not Integrated in Accounts sheet's Ageing, which their
    // titles say.
    ageingAsOf,
  });

  /**
   * The sheets above as Export Excel's list (components/ExportMenu.jsx): the
   * view itself first, ticked when the list opens -- what is on screen -- and
   * a sheet per card after it, to tick as wanted.
   */
  const exportOptions = keyedSheets(
    exportSheets,
    (sheet) => sheet.sheetName,
    (sheet) => (sheet === exportSheets[0] ? 'The whole view' : undefined),
  );

  /**
   * The sheets ticked in Export Excel's list, as one workbook.
   *
   * It used to be one fixed workbook of every view, whichever view you pressed
   * it from. That answered a question nobody had asked -- a reader on Total
   * GRNS was not after the CSD stages -- and it had no sheet at all for the
   * figures the cards actually carry: the desks, the stages, the cheque pair.
   * Those are the numbers people are reading off this page, and now each one
   * has its rows in the file.
   *
   * Only the page's scope travels -- the search box and the branch. The
   * dropdown filters stay out, as before: each sheet already carries its own
   * card's narrowing, and letting a dropdown cut the rows first would hand
   * back sheets that no longer divide the section they claim to.
   *
   * `keys` is what was ticked. A workbook of one sheet is named for that sheet;
   * of several, for the view.
   */
  async function handleExport(keys) {
    const chosen = pickedItems(exportOptions, keys);
    if (chosen.length === 0) return;
    setExporting(true);
    setError('');
    try {
      // The Accounts view's sheets follow the GRNs / Cheques switch, and so do
      // the Cheque Prepared section's; the Cheque Not Prepared section's are
      // always by GRN, since a cheque view of bills with no cheque is empty --
      // and so, on Cheques, are the Accounts row's own Cheque Not Prepared and
      // Not Required sheets (sheetByCheque in services/exporter.js); every
      // other view exports as before. The Stale and Uncleared sheets count to
      // the "Ageing as of" date, as their cards do.
      await exportSection(batchId, chosen, {
        q,
        location,
        msme,
        spans,
        accountsView:
          status === VALID || inChequePrepared ? accountsView : inChequeNotPrepared ? ACCOUNTS_GRN_VIEW : undefined,
        ageingAsOf,
        fileTitle: chosen.length === 1 ? chosen[0].title : exportSheets[0]?.title,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  /**
   * The filter a count card heads, when it stands at the front of a row that
   * divides it -- or null on a card that is only a count.
   *
   * Two views have such a row now. Pending's desk cards divide it by where
   * each bill is sitting; Accounts' CSD cards divide it by how far through the
   * handover each row has got. On both, the leading card is where "All" sits
   * in any other row of filters. The cards beside it stay on when pressed
   * again, so this is the one way back to every row of the breakdown.
   *
   * `on` is whether anything is narrowing that row at the moment, which is
   * what pressing changes and therefore what the ring should follow. Every
   * other card gets null back and keeps the ring's older meaning: this is the
   * view showing.
   */
  const rowHead = (card) => {
    if (card.kind !== 'bucket' || card.status !== rowStatus) return null;
    if (rowStatus === 'PENDING') {
      return { on: Boolean(pendingDept), noun: 'pending GRN', clear: () => selectPendingDept('') };
    }
    if (rowStatus === ALL_GRNS) {
      // The one card beside it that narrows this row -- Pending GRNs at GRN
      // Store -- sets `pendingDept`, so clearing that is "all of them" here.
      return { on: Boolean(pendingDept), noun: 'GRN', clear: () => selectPendingDept('') };
    }
    if (rowStatus === VALID) {
      // The cheque pair and the four CSD stages all set `progress`, and the
      // Action dropdown narrows on top of it -- so either is what narrows this
      // row, and clearing both is what "all of them" means here.
      return {
        on: Boolean(progress || action),
        noun: 'GRN in accounts',
        clear: () => {
          selectProgress('');
          setAction('');
        },
      };
    }
    if (rowStatus === CHEQUE_PREPARED_VIEW) {
      // Cheque Cleared, Uncleared and Stale set `clearance`, and the Action
      // dropdown narrows on top of it -- clearing both is "all of them" here.
      return {
        on: Boolean(clearance || action),
        noun: 'GRN with a cheque prepared',
        clear: () => {
          selectClearance('');
          setAction('');
        },
      };
    }
    if (rowStatus === CHEQUE_NOT_PREPARED_VIEW) {
      // The Supply Type cards set `supplyType`, and the Action dropdown narrows
      // on top of it -- clearing both is "all of them" here.
      return {
        on: Boolean(supplyType || action),
        noun: 'GRN with no cheque prepared',
        clear: () => {
          selectSupplyType('');
          setAction('');
        },
      };
    }
    if (rowStatus === BPAD) {
      // The desk cards set `dept` and Not Integrated in Accounts sets
      // `notIntegrated`, and neither stands with the other -- so either is
      // what narrows this row, and clearing both is "all of them".
      return {
        on: Boolean(dept || notIntegrated),
        noun: 'BPAD row',
        clear: () => {
          setDept('');
          setNotIntegrated(false);
        },
      };
    }
    return null;
  };

  /**
   * Which count card wears the ring.
   *
   * Normally the view showing. On a row its card heads, the narrower question
   * -- "is anything filtering this row?" -- because that is what pressing it
   * changes, and a ring that never goes out says nothing.
   */
  const bucketActive = (card) => {
    const head = rowHead(card);
    return head ? !head.on : card.status === activeBucket;
  };

  /**
   * What pressing one does: open its view, and where it heads a row, clear
   * whatever is narrowing that row.
   *
   * Both, rather than only clearing, because these rows also stand over Total
   * GRNS narrowed to the same half -- the same rows under a different view --
   * and there the card should land where its label says it does.
   *
   * Over the GRN age view, neither: the page stays where it is, and the card
   * becomes the GRNs the report measures (ageSection).
   */
  const pressBucket = (card) => {
    if (status === TURNAROUND) {
      setAgeSection(card.status);
      return;
    }
    const head = rowHead(card);
    selectStatus(card.status);
    if (head) head.clear();
  };

  /**
   * Whether pressing it leaves for another section: every count card but the
   * one heading the row -- BPAD and Pending on Total GRNS. Those wear the
   * arrow the BPAD row's Accounts desk does (see .stat--go), since the cards
   * beside them narrow the row in place. None of the four over the GRN age
   * view, which choose the GRNs it measures instead -- see pressBucket.
   */
  const bucketOpens = (card) => status !== TURNAROUND && !rowHead(card) && card.status !== status;

  /**
   * That card's tooltip: what it clears where it heads a row, where it goes
   * where it opens one, and over the GRN age view, which GRNs it measures.
   */
  const bucketTitle = (card) => {
    if (status === TURNAROUND) {
      return card.status === ageSection
        ? 'Showing these GRNs’ ages — press another card for its GRNs'
        : 'Show these GRNs’ ages instead';
    }
    if (bucketOpens(card)) return `Open the ${bucketLabel(card)} section`;
    const head = rowHead(card);
    if (!head) return undefined;
    return head.on
      ? `Show every ${head.noun} again`
      : `Showing every ${head.noun} — press a card beside this to narrow it`;
  };

  /**
   * The name on the card heading the row showing -- Total GRNS, Pending,
   * Accounts or BPAD. The narrowing cards beside it do not toggle: pressing the
   * one already showing leaves it showing, the same as picking the option a
   * dropdown already has, and the head card is the one way back to every row.
   * A press that undid itself also undid itself on a double-click, which read
   * as the card throwing you back to the row's head. So their tooltips name
   * the head card rather than promising "press again".
   */
  const headLabel = () => (CARD_BY_ID[rowStatus] ? bucketLabel(CARD_BY_ID[rowStatus]) : 'the first card');

  return (
    <>
      {/* The shell's top bar already names the page, so this row carries the
          scope and its controls only. */}
      <div className="page__head page__head--row">
        <div>
          <h2 className="page__title">All uploads</h2>
          {/* The row counts are not the sum of the uploads': a GRN number
              repeating across uploads is counted once, so the total comes
              from the deduplicated summary rather than from the batch list. */}
          <p className="page__lead">
            {batches.length} upload{batches.length === 1 ? '' : 's'} combined —{' '}
            {summary ? `${summary.total.count.toLocaleString('en-IN')} GRNs` : 'every GRN'},
            counting a GRN number that repeats across uploads only once.
          </p>
        </div>

        {/* Every upload is always in scope, so the scope left to choose is
            which view of it and which branch. The filters in the toolbar under
            the cards are a different kind of question: they ask about the rows
            these two select, so they stay down there with the table. */}
        <div className="page__actions">
          {/* Which view the table below shows -- what the strip of tabs under
              the cards used to ask. It sits here, before Location, because the
              two together are the scope: what is being looked at, then which
              branch of it. Each option carries its own count, so the number a
              tab's chip used to show is still on the option that would open it,
              and the four reconciliation views have a card up top as well. */}
          <label className="picker">
            <span className="picker__label">View</span>
            <select
              className="field__input picker__input"
              value={status}
              onChange={(e) => selectStatus(e.target.value)}
              aria-label="Choose what the table below shows"
            >
              {TABS.map((tab) => {
                // Pending as its card reads it: with a register on file, the
                // bills it places at a desk -- the rows that option opens.
                const pendingAtBpad = tab.status === 'PENDING' && registerOnFile;
                const bucket = pendingAtBpad ? bucketFigure(tab) : tabFigure(tab, summary);
                return (
                  <option key={tab.status} value={tab.status}>
                    {pendingAtBpad ? bucketLabel(tab) : tab.label}
                    {bucket ? ` (${bucket.count.toLocaleString('en-IN')})` : ''}
                  </option>
                );
              })}
            </select>
          </label>

          {/* GRNs or Cheques, on the Accounts view and its Cheque Prepared
              section only -- see accountsView. */}
          {(status === VALID || inChequePrepared) && (
            <ViewModeRadios value={accountsView} onChange={selectAccountsView} />
          )}

          <LocationFilter value={location} onChange={selectLocation} />

          {/* The section showing, as a list of its sheets to tick -- its own,
              then one per card on the row below -- and a workbook of the
              ticked ones; see handleExport. It sits beside the View dropdown
              because that dropdown is what it follows: which view you are on
              decides which sheets it lists. The filters down by the table
              still do not narrow it -- each sheet carries its own card's
              narrowing instead. */}
          <ExportMenu
            sheets={exportOptions}
            // What is on screen: the day-range tab pressed, on the GRN age
            // view; otherwise the view itself.
            defaultKeys={[
              (ageBucket && exportOptions.find((option) => option.item.ageBucket === ageBucket)) || exportOptions[0],
            ]
              .filter(Boolean)
              .map((option) => option.key)}
            onExport={handleExport}
            busy={exporting}
            title={
              exportOptions.length > 1
                ? `Choose which of ${section.label}'s sheets to download as Excel — the view, and a sheet per card below`
                : `Download ${section.label} as Excel`
            }
          />
        </div>
      </div>

      {reopened > 0 && (
        <div className="alert alert--info alert--dismiss">
          <span>
            {reopened.toLocaleString('en-IN')} GRN{reopened === 1 ? '' : 's'} CSD had rejected{' '}
            {reopened === 1 ? 'is' : 'are'} back in this upload, so {reopened === 1 ? 'it has' : 'they have'}{' '}
            come off the CSD queue and {reopened === 1 ? 'reads' : 'read'} as unsent again. Send{' '}
            {reopened === 1 ? 'it' : 'them'} to CSD afresh when ready — the reason{' '}
            {reopened === 1 ? 'it was' : 'they were'} turned down before is still on file.
          </span>
          <button type="button" className="ghost icon-btn" onClick={() => setReopened(0)} aria-label="Dismiss">
            <IconX size={14} />
          </button>
        </div>
      )}

      {/* Back to the view before this one -- see BackButton. Not on Total
          GRNS. Outside the cards' own condition so it is still there on a
          view with no cards to stand over. */}
      <BackButton trail={sectionTrail} describe={describeSection} />

      {summary && cards.length > 0 && (
        /* Outlined chips, each as wide as its own name and figures, rather
           than tiles sharing out the row's width. See .cards--tabs. */
        <div className="cards cards--tabs">
          {cardRow.map((card) =>
            card.kind === 'groupTitle' ? (
              /* A group's title, on a line of its own ahead of its cards --
                 Accounts, then CSD, on the Accounts row. See titledCards. */
              <h3 key={`title:${card.title}`} className="card-group__title">
                {card.title}
              </h3>
            ) : card.kind === 'missing' ? (
              /* The pending GRNs the register has no desk for -- in practice
                 goods received on a delivery challan with no vendor invoice
                 raised yet, and BPAD is a register of bills. Counted by the
                 same test pressing it filters by (bpadMissing in the summary),
                 so the card and its rows always agree. */
              <button
                key="missing"
                type="button"
                className={`card stat stat--missing ${
                  pendingDept === NOT_IN_BPAD ? 'is-active' : ''
                }`}
                /* It narrows the table below rather than going anywhere: the
                   register's "no entry for this GRN" is the same question the
                   rows' own desk filter answers with NOT_IN_BPAD (see
                   PENDING_DEPT in routes/results.js), so pressing it filters
                   the view showing. Pressing it again keeps it -- the head
                   card is what clears it; see headLabel. */
                onClick={singlePress(() => selectPendingDept(NOT_IN_BPAD))}
                aria-pressed={pendingDept === NOT_IN_BPAD}
                title={tabTitle(
                  'GRNs Not Finalized',
                  pendingDept === NOT_IN_BPAD
                    ? `Showing only the GRNs with no register entry — press ${headLabel()} for every row`
                    : 'Show only the GRNs the BPAD register has no entry for',
                )}
              >
                <div className="stat__label">{card.label}</div>
                <div className="stat__value">
                  {(summary.bpadMissing?.count ?? 0).toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">₹ {formatAmount(summary.bpadMissing?.amount ?? 0)}</div>
                <div className="stat__hint">GRNs Not Finalized</div>
              </button>
            ) : card.kind === 'notIntegrated' ? (
              /* The bills the register has at Accounts that the Vendor Ageing
                 report has no GRN for -- handed over by BPAD, not yet in the
                 Accounts system. Pressing it narrows the register's table to
                 them, and pressing it again keeps it; the BPAD card heading
                 the row goes back to every row. It counts from the "Accounts
                 received from" date, in the toolbar while it is pressed,
                 which the hint names. */
              <button
                key={card.id}
                type="button"
                className={`card stat stat--gap ${notIntegrated ? 'is-active' : ''}`}
                onClick={singlePress(selectNotIntegrated)}
                aria-pressed={notIntegrated}
                title={tabTitle(
                  card.grns !== card.count
                    ? `${card.hint} — ${card.grns.toLocaleString('en-IN')} GRNs`
                    : card.hint,
                  notIntegrated
                    ? `Showing only these bills — press ${headLabel()} for every row`
                    : 'Show only the bills BPAD has at Accounts that the Vendor Ageing report does not have',
                )}
              >
                <div className="stat__label">{card.label}</div>
                <div className="stat__value">{card.count.toLocaleString('en-IN')}</div>
                <div className="stat__amount">₹ {formatAmount(card.amount ?? 0)}</div>
                <div className="stat__hint">{notIntegratedSince(card.countedFrom)}</div>
              </button>
            ) : card.kind === 'deptAccounts' ? (
              /* The register's Accounts desk -- the bills it says are sitting
                 with accounts. Alone among the desks, this page has a section
                 of its own for that: the Accounts view, which lists the GRNs
                 the ageing report picked up and is the next thing a reader
                 looking at this figure wants.

                 So pressing the card opens that section -- exactly what
                 choosing Accounts in the View dropdown does -- instead of
                 narrowing the register's table to the desk. The narrowing is
                 not lost: the Department dropdown in the toolbar below still
                 offers Accounts as a filter, and the export still takes its
                 sheet off this card's own count.

                 It is not a toggle, so no `aria-pressed`: a press leaves this
                 row entirely, and a pressed state on a control that is never
                 on screen to be unpressed says nothing. The Accounts tone and
                 the arrow are what mark it out from the plain desk cards
                 beside it -- see .stat--go. */
              <button
                key={`dept:${card.dept}`}
                type="button"
                className="card stat stat--valid stat--go"
                onClick={singlePress(() => selectStatus(VALID))}
                title="Open the Accounts section — the same as choosing Accounts in the View dropdown"
              >
                <IconArrowRight size={15} className="stat__go" />
                <div className="stat__label">{deptLabel(card.dept)}</div>
                <div className="stat__value">{card.count.toLocaleString('en-IN')}</div>
                <div className="stat__amount">₹ {formatAmount(card.amount ?? 0)}</div>
                <div className="stat__hint">Pending with this desk — open Accounts</div>
              </button>
            ) : card.kind === 'dept' ? (
              <button
                key={`dept:${card.dept}`}
                type="button"
                className={`card stat stat--dept ${dept === card.dept ? 'is-active' : ''}`}
                onClick={singlePress(() => selectDept(card.dept))}
                aria-pressed={dept === card.dept}
                title={
                  dept === card.dept
                    ? `Showing ${deptLabel(card.dept)} only — press ${headLabel()} for every department`
                    : `Show only the bills pending with ${deptLabel(card.dept)}`
                }
              >
                {/* Title case rather than the register's capitals -- see
                    deptLabel. The filter still uses the stored value. */}
                <div className="stat__label">{deptLabel(card.dept)}</div>
                <div className="stat__value">{card.count.toLocaleString('en-IN')}</div>
                <div className="stat__amount">₹ {formatAmount(card.amount ?? 0)}</div>
                <div className="stat__hint">Pending with this desk</div>
              </button>
            ) : card.kind === 'pendingDept' ? (
              /* One desk's share of the pending queue. Pressing it narrows the
                 table to that desk, and pressing it again keeps it there -- the
                 Pending card heading the row goes back to all of them. The
                 same gesture as the BPAD tab's own desk cards, because it is
                 the same column being asked about.

                 The bucket for the GRNs the register cannot place takes the
                 Not in BPAD colouring rather than a desk's, since that is what
                 it is: not a desk, an absence of one. */
              <button
                key={`pending-dept:${card.dept}`}
                type="button"
                className={`card stat ${
                  card.dept === NOT_IN_BPAD ? 'stat--missing' : 'stat--dept'
                } ${pendingDept === card.dept ? 'is-active' : ''}`}
                onClick={singlePress(() => selectPendingDept(card.dept))}
                aria-pressed={pendingDept === card.dept}
                title={
                  pendingDept === card.dept
                    ? `Showing ${deptLabel(card.dept)} only — press ${headLabel()} for every pending GRN`
                    : card.dept === NOT_IN_BPAD
                      ? 'Show only the pending GRNs the BPAD register cannot place'
                      : `Show only the pending GRNs sitting with ${deptLabel(card.dept)}`
                }
              >
                <div className="stat__label">{deptLabel(card.dept)}</div>
                <div className="stat__value">{card.count.toLocaleString('en-IN')}</div>
                <div className="stat__amount">₹ {formatAmount(card.amount ?? 0)}</div>
                <div className="stat__hint">
                  {card.dept === NOT_IN_BPAD
                    ? 'Register has no desk for these'
                    : 'Pending at this desk'}
                </div>
              </button>
            ) : card.kind === 'progress' && card.opens ? (
              /* Cheque Prepared and Cheque Not Prepared: each opens its own
                 section -- split by where the cheque stands with the bank, or
                 by the vendor's Supply Type -- rather than narrowing this
                 table. The same kind of card as the BPAD row's Accounts desk
                 (see .stat--go), so no aria-pressed. Its count and its sheet in
                 the Accounts workbook are still the progress key's. */
              <button
                key={card.progress}
                type="button"
                className={`card stat stat--${card.tone ?? 'dept'} stat--go`}
                onClick={singlePress(() => selectStatus(card.opens))}
                title={tabTitle(
                  progressCardFigures(card, summary, byCheque).hint,
                  `Open the ${card.label} section — split by ${card.splitBy}`,
                )}
              >
                <IconArrowRight size={15} className="stat__go" />
                <div className="stat__label">{card.label}</div>
                <div className="stat__value">
                  {progressCardFigures(card, summary, byCheque).value.toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">
                  ₹ {formatAmount(summary.progress?.[card.progress]?.amount ?? 0)}
                </div>
                <div className="stat__hint">{progressCardFigures(card, summary, byCheque).hint}</div>
              </button>
            ) : card.kind === 'clearance' ? (
              /* Where the Cheque Prepared section's cheques stand with the
                 bank -- Cheque Cleared, Uncleared, Stale. Pressing one narrows
                 the table to it; the section's own card at the head of the row
                 goes back to all of them. Figures off the cheque-clearance
                 answer, cheques leading on Cheque view as on the Accounts row
                 -- see clearanceCardFigures -- and "…" until it arrives. */
              <ClearanceCard
                key={card.id}
                card={card}
                figures={clearanceFigures}
                byCheque={byCheque}
                selected={clearance}
                onSelect={selectClearance}
              />
            ) : card.kind === 'supplyType' ? (
              /* One Supply Type's share of the Cheque Not Prepared section --
                 the vendor's, off the Vendor Master. Pressing it narrows the
                 table to it and pressing it again keeps it there; the section's
                 own card at the head of the row goes back to all of them. The
                 same gesture as the Pending desks. */
              <button
                key={card.id}
                type="button"
                className={`card stat ${card.supplyType === 'NONE' ? 'stat--missing' : 'stat--dept'} ${
                  supplyType === card.supplyType ? 'is-active' : ''
                }`}
                onClick={singlePress(() => selectSupplyType(card.supplyType))}
                aria-pressed={supplyType === card.supplyType}
                title={tabTitle(
                  card.hint,
                  supplyType === card.supplyType
                    ? `Showing ${card.label} only — press ${headLabel()} for every GRN with no cheque prepared`
                    : `Show only the ${card.label} GRNs with no cheque prepared`,
                )}
              >
                <div className="stat__label">{card.label}</div>
                <div className="stat__value">
                  {supplyCardFigure(card, summary).count.toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">₹ {formatAmount(supplyCardFigure(card, summary).amount ?? 0)}</div>
                <div className="stat__hint">{card.hint}</div>
              </button>
            ) : card.kind === 'pair' ? (
              /* Cheque Not Required and Payment Not Required, a half each --
                 each half narrows the table to its own key. See PairCard. */
              <PairCard
                key={card.id}
                card={card}
                summary={summary}
                byCheque={byCheque}
                progress={progress}
                onSelect={selectProgress}
                headLabel={headLabel()}
              />
            ) : card.kind === 'progress' ? (
              /* Cheque prepared / not prepared. Same control as the CSD cards
                 beside it and the same filter behind it -- these two just name
                 a `progress` key directly instead of a CSD stage, because what
                 they ask about is read off the ageing report's cheque columns
                 rather than off a handover. See CHEQUE_PREPARED in
                 routes/results.js for what counts as prepared. */
              <button
                key={card.progress}
                type="button"
                className={`card stat stat--${card.tone ?? 'dept'} ${
                  progress === card.progress ? 'is-active' : ''
                }`}
                onClick={singlePress(() => selectProgress(card.progress))}
                aria-pressed={progress === card.progress}
                title={tabTitle(
                  progressCardFigures(card, summary, byCheque).hint,
                  progress === card.progress
                    ? `Showing ${card.label} only — press ${headLabel()} for every row`
                    : `Show only the ${card.label} rows`,
                )}
              >
                <div className="stat__label">{card.label}</div>
                {/* GRN counts lead on GRN view, cheque counts on Cheque view
                    -- see progressCardFigures. */}
                <div className="stat__value">
                  {progressCardFigures(card, summary, byCheque).value.toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">
                  ₹ {formatAmount(summary.progress?.[card.progress]?.amount ?? 0)}
                </div>
                <div className="stat__hint">{progressCardFigures(card, summary, byCheque).hint}</div>
              </button>
            ) : card.kind === 'csd' ? (
              /* One CSD stage's share of the rows below. Pressing it narrows
                 the table to that stage, and pressing it again keeps it there
                 -- the Accounts card heading the row goes back to every row.
                 The same gesture as the desk cards on the pending row.

                 It sets `progress` (see PROGRESS in routes/results.js), which
                 the Status dropdown shows under this card's name while it is
                 set -- see progressFilterOptions. The same stages are also
                 Action dropdown options, which narrow on top of whatever card
                 is chosen rather than lighting one -- see selectAction.

                 These used to leave for the CSD screen instead. That was the
                 one press on this row that took you off the page, and it left
                 the Accounts view unable to answer a question it had the rows
                 for. */
              <button
                key={card.stage}
                type="button"
                className={`card stat stat--${card.tone} ${
                  progress === card.stage ? 'is-active' : ''
                }`}
                onClick={singlePress(() => selectProgress(card.stage))}
                aria-pressed={progress === card.stage}
                title={tabTitle(
                  csdCardFigures(card, summary, byCheque).hint,
                  progress === card.stage
                    ? `Showing ${card.label} only — press ${headLabel()} for every row`
                    : `Show only the ${card.label} rows`,
                )}
              >
                <div className="stat__label">{card.label}</div>
                {/* GRN count or cheque count first, by view -- see csdCardFigures. */}
                <div className="stat__value">
                  {csdCardFigures(card, summary, byCheque).value.toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">₹ {formatAmount(summary.csd?.[card.stage]?.amount ?? 0)}</div>
                <div className="stat__hint">{csdCardFigures(card, summary, byCheque).hint}</div>
              </button>
            ) : (
              /* Pressing a count opens its view, the second way in beside the
                 View dropdown.

                 These four used to stand on every view in the same order, so
                 the card under the pointer was the same card after the press
                 and a second click could not land on a different one. That no
                 longer holds -- Pending and Accounts show their own count only
                 -- so the second click of a double-click, after a view change,
                 would land on whatever the new row put in that position. Every
                 card on this row takes singlePress for that reason. See the
                 note on CARDS_FOR, and services/press.js.

                 `aria-pressed` because the ring is the only thing saying which
                 view is showing, and a ring reaches nobody using a screen
                 reader. Same as the equivalent cards on the CSD screen.

                 `countKey` where the summary files the figure under a name of
                 its own rather than as a reconciliation bucket -- Total GRNS
                 reads the `total` it already adds up, and BPAD its own
                 register's query.

                 The arrow on the ones that open another section -- see
                 bucketOpens. Over the GRN age view none does: there a press
                 picks the GRNs the report measures, and the ring marks the
                 one picked (see pressBucket). */
              <button
                key={card.status}
                type="button"
                className={`card stat stat--${card.tone ?? card.status.toLowerCase()} ${
                  bucketOpens(card) ? 'stat--go' : ''
                } ${bucketActive(card) ? 'is-active' : ''}`}
                onClick={singlePress(() => pressBucket(card))}
                aria-pressed={bucketActive(card)}
                title={tabTitle(bucketShown(card).hint, bucketTitle(card))}
              >
                {bucketOpens(card) && <IconArrowRight size={15} className="stat__go" />}
                <div className="stat__label">{bucketLabel(card)}</div>
                <div className="stat__value">{bucketShown(card).value.toLocaleString('en-IN')}</div>
                <div className="stat__amount">₹ {formatAmount(bucketShown(card).amount)}</div>
                <div className="stat__hint">{bucketShown(card).hint}</div>
              </button>
            ),
          )}
        </div>
      )}

      <div className="toolbar">
        <div className="toolbar__actions">
          {/* MSME or Non-MSME vendors, on every view -- first, ahead of the
              view's own dropdown, since it narrows the whole page (cards,
              rows and export) where that one narrows the table. */}
          <MsmeFilter value={msme} onChange={selectMsme} />
          {/* The view's own dropdown, asking whichever question the view
              underneath can answer. Total GRNS is the mixed list, so there it
              asks which half; Accounts is already one bucket, so it asks
              whether a cheque has been drawn up, with the Action dropdown
              beside it for how far along its rows have got; BPAD is the
              register's own table, so it asks the register's own question --
              which desk the bill is sitting at. Pending GRNS has no ageing
              entry and so no Status column for any of them to be about, so it
              alone gets no dropdown. */}
          {status === BPAD ? (
            <>
            {/* The register's Pending With Dept. column, offered as the values
               it actually holds. The count beside an option is the number of
               rows picking it yields, the same promise the two dropdowns below
               make -- and it is what makes the empty date columns legible:
               nearly every row still at STORES has no BPAD Received Date
               because the bill has not reached that desk yet, which reads as
               missing data until the column can be looked at one desk at a
               time. */}
            <select
              className="field__input stage-filter"
              value={dept}
              onChange={(e) => selectDept(e.target.value)}
              disabled={departments.length === 0}
              aria-label="Filter the table by the department the bill is pending with"
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.dept} value={d.dept}>
                  {deptLabel(d.dept)} ({d.count.toLocaleString('en-IN')})
                </option>
              ))}
              {/* A department chosen before the upload changed under it would
                  otherwise vanish from the list while still narrowing the
                  table, which reads as the table having gone wrong. Keep it
                  selectable until it is changed. */}
              {dept && !departments.some((d) => d.dept === dept) && (
                <option value={dept}>{deptLabel(dept)}</option>
              )}
            </select>
            {/* The day the Not Integrated in Accounts card counts from:
                bills whose Accounts Received Date is this day or later, to
                the latest. Empty, which is every date, until changed.
                It moves that card's count and, while the card is pressed,
                its rows -- nothing else on the tab -- so it is shown only
                while the card is pressed. A date picked stays when the card
                is let go: the card still counts from it, and its hint says
                so. */}
            {notIntegrated && (
              <label
                className="ageing-asof"
                title="Not Integrated in Accounts counts the bills with an Accounts Received Date from this day to the latest. Clear it to count every date."
              >
                Accounts received from
                {/* `max` holds the year field to four digits -- see
                    selectAccountsFrom for the rest of that guard. */}
                <input
                  className="field__input stage-filter"
                  type="date"
                  max="9999-12-31"
                  value={accountsFrom}
                  onChange={(e) => selectAccountsFrom(e.target.value)}
                  aria-label="Count the bills not integrated in Accounts from this Accounts Received Date"
                />
                {accountsFrom && (
                  <button
                    type="button"
                    className="ghost icon-btn"
                    onClick={() => selectAccountsFrom('')}
                    title="Clear the date — count every Accounts Received Date"
                    aria-label="Clear the Accounts received from date"
                  >
                    <IconX size={14} />
                  </button>
                )}
              </label>
            )}
            </>
          ) : status === ALL_GRNS ? (
            <select
              className="field__input stage-filter"
              value={matchFilter}
              onChange={(e) => selectMatchFilter(e.target.value)}
              aria-label="Filter the table by reconciliation status"
            >
              <option value="">All</option>
              {MATCH_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                  {summary?.[f.value] ? ` (${summary[f.value].count})` : ''}
                </option>
              ))}
            </select>
          ) : status === 'PENDING' ? null : inChequePrepared ? (
            /* The Action dropdown alone -- no Status dropdown here: the section
               IS one status (Cheque Prepared), and Cheque Cleared, Uncleared
               and Stale are its cards, and only its cards. */
            <select
              className="field__input stage-filter"
              value={action}
              onChange={(e) => selectAction(e.target.value)}
              aria-label="Filter the table by where the rows have got to, inside the card selected"
              title="Filter by action, inside the card selected"
            >
              <option value="">All actions</option>
              {actionFilters.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                  {f.count !== null ? ` (${f.count.toLocaleString('en-IN')})` : ''}
                </option>
              ))}
            </select>
          ) : inChequeNotPrepared ? (
            <>
              {/* The Supply Type cards as a dropdown, the way BPAD's desks have
                  one -- no Status dropdown here: the section IS one status
                  (Cheque Not Prepared), and choosing another would leave it. */}
              <select
                className="field__input stage-filter"
                value={supplyType}
                onChange={(e) => selectSupplyType(e.target.value)}
                aria-label="Filter the table by the vendor's Supply Type"
              >
                <option value="">All supply types</option>
                {SUPPLY_TYPE_CARDS.filter((card) => cardShown({ kind: 'supplyType', ...card }, summary, supplyType)).map(
                  (card) => (
                    <option key={card.id} value={card.supplyType}>
                      {card.label} ({supplyCardFigure(card, summary).count.toLocaleString('en-IN')})
                    </option>
                  ),
                )}
              </select>
              <select
                className="field__input stage-filter"
                value={action}
                onChange={(e) => selectAction(e.target.value)}
                aria-label="Filter the table by where the rows have got to, inside the card selected"
                title="Filter by action, inside the card selected"
              >
                <option value="">All actions</option>
                {actionFilters.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                    {f.count !== null ? ` (${f.count.toLocaleString('en-IN')})` : ''}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              {/* Whether a cheque has been drawn up -- where the rows have got
                  to is the Action dropdown's, beside it. Choosing a value takes
                  the table to Valid GRNS itself rather than being hidden until
                  you get there. It sets the cards' own `progress`, so a card
                  and this move together -- see progressFilterOptions for how a
                  CSD or Accounts card shows here -- and its counts are the
                  cards' figures: GRNs, over the search and branch, before any
                  Action is chosen. */}
              <select
                className="field__input stage-filter"
                value={progress}
                onChange={(e) => selectProgress(e.target.value)}
                aria-label="Filter the table by whether a cheque has been prepared"
              >
                <option value="">All statuses</option>
                {progressFilters.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                    {summary?.progress?.[f.value]
                      ? ` (${summary.progress[f.value].count.toLocaleString('en-IN')})`
                      : ''}
                  </option>
                ))}
              </select>
              {/* The Action filter, a dropdown of its own: where the rows have
                  got to, inside whichever card or status is selected -- see
                  selectAction. The counts come back with the rows, taken
                  inside the card and search as they stand, so the number
                  beside an option is the number of rows picking it shows. */}
              <select
                className="field__input stage-filter"
                value={action}
                onChange={(e) => selectAction(e.target.value)}
                aria-label="Filter the table by where the rows have got to, inside the card selected"
                title="Filter by action, inside the card selected"
              >
                <option value="">All actions</option>
                {actionFilters.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                    {f.count !== null ? ` (${f.count.toLocaleString('en-IN')})` : ''}
                  </option>
                ))}
              </select>
            </>
          )}
          {/* The day a bill with no cheque yet counts its Ageing to -- today
              until changed, and back to today if cleared. On the Accounts
              views, the ones with an Ageing column; on BPAD and Pending GRNs
              at BPAD, where it is the day a bill still at Stores counts its
              Age from GRN Date to -- and, with Not Integrated in Accounts
              pressed, the day that card's bills count their Ageing to, from
              the Accounts Received Date; and on Pending GRNs at GRN Store,
              where every GRN counts its Age from GRN Date to it. One date for
              the page, so a month-end reading holds across all of them. */}
          {(isAccountsSection(status) || status === BPAD || showPendingBpad || showGrnStoreAge) && (
            <label
              className="ageing-asof"
              title={
                ageAsOf === 'notIntegrated'
                  ? 'Ageing counts from the Accounts Received Date to this date for the bills not integrated in Accounts'
                  : ageAsOf === 'bpad'
                    ? 'Age from GRN Date counts to this date for a bill still pending at Stores'
                    : ageAsOf === 'store'
                      ? 'Age from GRN Date counts to this date for the GRNs still at the GRN store'
                      : 'Ageing counts to this date for a bill with no cheque date yet'
              }
            >
              {ageAsOf === 'accounts' ? 'Ageing as of' : 'Age as of'}
              <input
                className="field__input stage-filter"
                type="date"
                max="9999-12-31"
                value={ageingAsOf}
                onChange={(e) => selectAgeingAsOf(e.target.value)}
                aria-label={
                  ageAsOf === 'notIntegrated'
                    ? 'Count the Ageing of the bills not integrated in Accounts to this date'
                    : ageAsOf === 'bpad'
                      ? 'Count the Age from GRN Date of bills still at Stores to this date'
                      : ageAsOf === 'store'
                        ? 'Count the Age from GRN Date of the GRNs still at the GRN store to this date'
                        : 'Count the Ageing of bills with no cheque yet to this date'
                }
              />
            </label>
          )}
          <input
            className="field__input search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, vendor code, GRN, bill or cheque no."
            aria-label="Search by vendor name, GRN number, bill number or cheque number"
          />

          {/* Acting on several GRNs paid by the same cheque at once, rather
              than one dropdown per row -- sending them to CSD, receiving them
              back from it, or forwarding them on to Bank, Vendor or Courier,
              whichever the ticked rows agree on (see
              allSelectedCsd/allSelectedReceive/allSelectedForward). The
              toggle doubles as its own cancel: once a selection is open,
              pressing it again is the same button reading a cross rather
              than a second control beside it. */}
          {/* Not on Cheque Not Prepared either: every bulk action needs a
              cheque drawn up or a CSD handover, and those rows have neither. */}
          {status !== 'PENDING' && status !== TURNAROUND && status !== BPAD && !inChequeNotPrepared && (
            <>
              {multiMode && allSelectedCsd && (
                <button
                  type="button"
                  className="primary"
                  onClick={sendSelectedToCsd}
                  disabled={bulkSending}
                >
                  {bulkSending ? 'Sending…' : `Send ${selectedLabel} to CSD`}
                </button>
              )}
              {multiMode && allSelectedReceive && (
                <button
                  type="button"
                  className="primary"
                  onClick={receiveSelected}
                  disabled={bulkSending}
                >
                  {bulkSending ? 'Receiving…' : `Receive ${selectedLabel}`}
                </button>
              )}
              {multiMode && allSelectedForward && (
                <select
                  className="stage-select send-select"
                  value=""
                  disabled={bulkSending}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === 'VENDOR' || value === 'COURIER') setBulkForwardTo(value);
                    else if (value === 'BANK') forwardSelectedSimple('BANK');
                  }}
                  aria-label={`Send ${selected.size} selected GRNs on to their next destination`}
                >
                  <option value="">Send {selectedLabel} to…</option>
                  <option value="BANK">Send to Bank</option>
                  <option value="VENDOR">Send to Vendor</option>
                  <option value="COURIER">Send to Courier</option>
                </select>
              )}
              <button
                type="button"
                className={multiMode ? 'ghost icon-btn' : 'ghost'}
                onClick={() => (multiMode ? exitMultiMode() : setMultiMode(true))}
                title={multiMode ? 'Cancel selecting' : 'Select multiple GRNs to act on together'}
                aria-label={multiMode ? 'Cancel selecting' : 'Select multiple GRNs to act on together'}
              >
                {multiMode ? <IconX size={14} /> : 'Select multiple'}
              </button>
            </>
          )}
        </div>
      </div>

      {error && <div className="alert alert--error">{error}</div>}

      {bulkForwardTo && (
        <ForwardDetailsDialog
          subject={byCheque ? selectedLabel : `${selected.size} GRNs`}
          to={bulkForwardTo}
          busy={bulkSending}
          error={bulkForwardError}
          onSubmit={submitBulkForward}
          onClose={() => setBulkForwardTo(null)}
        />
      )}

      {status === BPAD ? (
        <BpadView
          batchId={batchId}
          q={q}
          location={location}
          msme={msme}
          dept={dept}
          notIntegrated={notIntegrated}
          accountsFrom={accountsFrom}
          onDepartments={setDepartments}
          onNotIntegrated={setNotIntegratedFigure}
          ageingAsOf={ageingAsOf}
          registerOnFile={registerOnFile}
        />
      ) : status === TURNAROUND ? (
        /* The card pressed decides which GRNs (`section`, with the Pending
           card's desk), and only the Accounts GRNs are all expected to carry
           the ageing report's dates -- see sourceDated in TurnaroundView. */
        <TurnaroundView
          batchId={batchId}
          q={q}
          location={location}
          msme={msme}
          section={ageSection}
          dept={ageDept}
          sourceDated={ageSection === VALID}
          spans={spans}
          onSpansChange={selectSpans}
          ageBucket={ageBucket}
          onAgeBucketChange={setAgeBucket}
        />
      ) : loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            {/* The Cheque Not Prepared section is Accounts rows, laid out as the
                Accounts table's GRN view less the three cheque columns
                (`chequeColumns`) -- blank on every row there, which is the
                point of the section, and nothing is typed over in it.
                `status`, not apiStatus: Total GRNS narrowed to a half keeps
                its own wide layout. `csdSteps` is the CSD steps switch these
                rows themselves were answered under -- see rowsStepsOn. */}
            <ResultsTable
              rows={data.rows}
              status={sectionTab ? VALID : status}
              batchId={batchId}
              onSent={reloadAfterAction}
              multiMode={multiMode}
              selected={selected}
              onToggleRow={toggleSelectRow}
              accountsView={
                status === VALID || inChequePrepared
                  ? accountsView
                  : inChequeNotPrepared
                    ? ACCOUNTS_GRN_VIEW
                    : undefined
              }
              ageingAsOf={ageingAsOf}
              showBpad={showPendingBpad}
              showGrnStoreAge={showGrnStoreAge}
              ageSort={activeAgeSort}
              onAgeSort={selectAgeSort}
              csdSteps={rowsStepsOn}
              chequeColumns={!inChequeNotPrepared}
              /* The pencil on the cheque columns, as on Accounts Department:
                 on the Accounts view and its Cheque Prepared section, for an
                 account holding Edit cheque details, on the rows whose cheque
                 is prepared (ResultsTable asks that of each row). Total GRNS,
                 the whole population, stays read-only. A save reloads the rows
                 and recounts the cards -- the Cheque Prepared section's too,
                 which follow summaryVersion. */
              chequeEdit={can('accounts-cheque-edit') && (status === VALID || inChequePrepared)}
              onChequeEdited={() => {
                loadRows();
                setSummaryVersion((v) => v + 1);
              }}
              /* The next rows on their way, these still up -- see TableFrame. */
              loading={loading}
            />
            <div className="pager">
              <span className="pager__info">
                {data.total === 0
                  ? action
                    ? // A card and an action that share no rows -- say which
                      // filter emptied the table, and how to undo it.
                      `No rows at ${actionFilters.find((f) => f.value === action)?.label ?? action} here — choose All actions to see the rest`
                    : q
                      ? `Nothing matches "${q}"`
                      : inChequePrepared && clearance
                        ? // A Cheque Prepared card with nothing in it -- say
                          // which, and the way back to every cheque.
                          `No ${CLEARANCE_CARDS.find((c) => c.clearance === clearance)?.label ?? clearance} cheques here — press ${CHEQUE_PREPARED_TAB.label} for every row`
                        : 'No rows'
                  : `Showing ${(data.page - 1) * data.pageSize + 1}–${Math.min(
                      data.page * data.pageSize,
                      data.total,
                    )} of ${data.total.toLocaleString('en-IN')}`}
              </span>
              <div className="pager__controls">
                <PageSizeSelect
                  value={pageSize}
                  onChange={(n) => {
                    setPageSize(n);
                    setPage(1);
                  }}
                />
                <button
                  className="ghost"
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={data.page <= 1}
                >
                  Previous
                </button>
                <span className="pager__page">
                  Page {data.page} of {data.totalPages}
                </span>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  disabled={data.page >= data.totalPages}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )
      )}
    </>
  );
}
