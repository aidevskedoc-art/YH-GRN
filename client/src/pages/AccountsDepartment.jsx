import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  CHEQUE_CARDS,
  CHEQUE_NOT_PREPARED_ROW,
  CHEQUE_NOT_PREPARED_TAB,
  CHEQUE_NOT_PREPARED_VIEW,
  CHEQUE_PREPARED_ROW,
  CHEQUE_PREPARED_TAB,
  CHEQUE_PREPARED_VIEW,
  CLEARANCE_CARDS,
  CSD_CARDS,
  NOT_REQUIRED_PAIR,
  SUPPLY_TYPE_CARDS,
  TURNAROUND,
  TURNAROUND_TAB,
  VALID,
  accountsSectionTab,
  bulkCategory as bulkCategoryOf,
  cardShown,
  headCardFigures,
  isAccountsFromDay,
  isAccountsSection,
  supplyCardFigure,
  tabFigure,
  bulkCsdEligible,
  canHandToCsd,
  bulkForwardEligible,
  bulkReceiveEligible,
  csdCardFigures,
  csdCardShown,
  grnKeyOf,
  progressCardFigures,
  actionFilterOptions,
  progressFilterOptions,
  sectionSheets,
  tabTitle,
  titledCards,
} from '../services/resultsViews.js';
import ResultsTable, { formatAmount, ForwardDetailsDialog } from '../components/ResultsTable.jsx';
import TurnaroundView from '../components/TurnaroundView.jsx';
import PairCard from '../components/PairCard.jsx';
import ClearanceCard from '../components/ClearanceCard.jsx';
import LocationFilter from '../components/LocationFilter.jsx';
import MsmeFilter from '../components/MsmeFilter.jsx';
import PageSizeSelect, { usePageSize } from '../components/PageSize.jsx';
import { IconArrowRight, IconX } from '../components/icons.jsx';
import BackButton, { useSectionTrail } from '../components/BackButton.jsx';
import ViewModeRadios from '../components/ViewModeRadios.jsx';
import ExportMenu, { keyedSheets, pickedItems } from '../components/ExportMenu.jsx';
import Loading from '../components/Loading.jsx';
import { expandCheques, resultsChequeBills } from '../services/chequeGroups.js';

/**
 * The Accounts desk's own screen: the GRNs that reached accounts, and how long
 * each step of the journey to the bank took.
 *
 * Two of the results screen's five views and nothing else. It is a screen
 * rather than a filter because what it leaves out is the point -- the pending
 * half, the whole-population count and the BPAD register are someone else's
 * question, and a desk that only works bills already in accounts should not
 * have to rule three of them out before starting. The views it does show are
 * the same views, reading the same rows from the same endpoints under the same
 * labels: the declarations both screens stand on are in
 * services/resultsViews.js, so a stage renamed there is renamed on both.
 *
 * What it deliberately does NOT narrow is the data. Every row Accounts can see
 * on the results screen is here, with the same branch scoping
 * (`branchFor` on the server) and the same actions -- handing a cheque's bills
 * to CSD, taking them back, and forwarding them on to Bank, Vendor or Courier.
 * This is a shorter way into the same work, not a read-only copy of it.
 */

/** How long the search box waits for the typing to stop before it asks. */
const SEARCH_DELAY_MS = 300;

/**
 * The two views, in the order the work goes: what is in accounts, then how
 * long it took to get there and onward.
 *
 * Both entries are the shared ones, so the view dropdown, the stat cards and
 * the export sheet names match the results screen exactly. The Cheque Prepared
 * and Cheque Not Prepared sections sit between them: their cards on the
 * Accounts row open them.
 */
const TABS = [ACCOUNTS_TAB, CHEQUE_PREPARED_TAB, CHEQUE_NOT_PREPARED_TAB, TURNAROUND_TAB];

/**
 * Which cards each view shows.
 *
 * Accounts shows where its GRNs have got to -- the four CSD stages, then the
 * cheque pair -- and no count of its own at the head of them: the figure is on
 * the View dropdown beside this view's own option, and a count standing over
 * cards that do not sum to it invites the arithmetic anyway. The CSD four do
 * not sum to anything (a cheque whose bills sit at two stages is counted at
 * both); the cheque pair does, which is why it closes the row.
 *
 * The GRNS SPAN view shows none. It divides nothing -- it measures elapsed time
 * over the Accounts bucket rather than splitting it -- so a card row there
 * could only repeat the count already on the View dropdown beside its own
 * option, standing over a table of day counts it does not describe. The stage
 * figures that view does have to give are in its own header, per span.
 */
const CARDS_FOR = {
  // Two titled groups: Accounts -- its own count, the cheque cards that
  // divide it, the Accounts Queue and Received -- then the four CSD stages.
  // Imported, because the results screen shows this same row and the two must
  // not drift into different orders. See ACCOUNTS_ROW_GROUPS.
  [VALID]: ACCOUNTS_ROW,
  // Its own count, then Cheque Cleared, Uncleared and Stale.
  [CHEQUE_PREPARED_VIEW]: CHEQUE_PREPARED_ROW,
  // Its own count, then the Supply Type cards that divide it.
  [CHEQUE_NOT_PREPARED_VIEW]: CHEQUE_NOT_PREPARED_ROW,
  [TURNAROUND]: [],
};

/**
 * Every card the row can show, under the id CARDS_FOR names it by -- the
 * Accounts view's own reconciliation status for the count, a `progress` key for
 * the cheque pair, a CSD stage for the four.
 *
 * `kind` because they are different controls rather than one skinned three
 * ways: the cheque and CSD cards each narrow the rows below to themselves,
 * reading their counts from different halves of the summary, while the count at
 * the head of the row is the "all of them" that clears whichever of them is
 * set. Two cards navigate: Cheque Prepared and Cheque Not Prepared each open a
 * section of their own (`opens`), whose cards narrow it in turn -- Cheque
 * Cleared, Uncleared and Stale; Stents and Regular.
 */
const CARD_BY_ID = Object.fromEntries([
  // The count at the head of each row. `kind: 'bucket'` as on the results
  // screen, where the same tag marks a card that reports a whole view rather
  // than a slice of one -- Accounts, and its two sections; the ageing view
  // shows no cards at all.
  [ACCOUNTS_TAB.status, { kind: 'bucket', ...ACCOUNTS_TAB }],
  [CHEQUE_PREPARED_TAB.status, { kind: 'bucket', ...CHEQUE_PREPARED_TAB }],
  [CHEQUE_NOT_PREPARED_TAB.status, { kind: 'bucket', ...CHEQUE_NOT_PREPARED_TAB }],
  ...CSD_CARDS.map((card) => [card.stage, { kind: 'csd', ...card }]),
  ...CHEQUE_CARDS.map((card) => [card.progress, { kind: 'progress', ...card }]),
  // Cheque Not Required and Payment Not Required on one card, a half each.
  [NOT_REQUIRED_PAIR.id, { kind: 'pair', ...NOT_REQUIRED_PAIR }],
  [ACCOUNTS_QUEUE_CARD.progress, { kind: 'progress', ...ACCOUNTS_QUEUE_CARD }],
  [ACCOUNTS_RECEIVED_CARD.progress, { kind: 'progress', ...ACCOUNTS_RECEIVED_CARD }],
  ...SUPPLY_TYPE_CARDS.map((card) => [card.id, { kind: 'supplyType', ...card }]),
  ...CLEARANCE_CARDS.map((card) => [card.id, { kind: 'clearance', ...card }]),
]);

/**
 * "All uploads": every batch reconciled together, which is the only scope this
 * screen has, as on the results screen. It travels where a batch id used to --
 * the value handed to every API call below -- and the server drops its batch
 * filter when it sees it.
 */
const ALL = 'all';

export default function AccountsDepartment() {
  const { can, csdOn, noteCsdSteps } = useAuth();
  const navigate = useNavigate();

  // Every upload, always. A GRN number that repeats across uploads is counted
  // once (the server deduplicates for this scope).
  const batchId = ALL;

  // Kept only for the header's count and for telling "nothing uploaded yet"
  // apart from "still loading".
  const [batches, setBatches] = useState([]);
  const [summary, setSummary] = useState(null);
  // Bumped after a cheque detail is typed over in the table, so the cards --
  // Cheque Prepared / Not Prepared, Ageing -- are counted again: the summary is
  // otherwise only asked for again when a filter changes.
  const [summaryVersion, setSummaryVersion] = useState(0);
  // Accounts, always, this screen being about the GRNs that got there. The
  // ageing view is a step away on the same dropdown.
  const [status, setStatus] = useState(VALID);
  // Which Status value the table is narrowed to, or '' for every row. Set by
  // the CSD and cheque cards as well as by the Status dropdown -- one filter
  // with two ways in.
  const [progress, setProgress] = useState('');
  // Where the rows have got to -- Sent to CSD, Accounts received, Sent to
  // Bank -- or '' for anywhere: the Action dropdown beside the search box. It
  // narrows on top of the card's `progress` rather than replacing it, so a
  // card and an action together are the rows answering both.
  const [action, setAction] = useState('');
  // How the Accounts table is read: a row per GRN, or a row per cheque with its
  // bills' PayableAmount summed. The cards follow it -- GRN counts first on GRN
  // view, cheque counts first on Cheque view.
  const [accountsView, setAccountsView] = useState(ACCOUNTS_GRN_VIEW);
  // The Cheque Not Prepared section, opened from its card on the Accounts row.
  // Always by GRN: its bills have no cheque, so a row per cheque would be empty.
  const inChequeNotPrepared = status === CHEQUE_NOT_PREPARED_VIEW;
  // The Cheque Prepared section, opened from its own card beside it -- by GRN
  // or by cheque, as Accounts is.
  const inChequePrepared = status === CHEQUE_PREPARED_VIEW;
  const byCheque = !inChequeNotPrepared && accountsView === ACCOUNTS_CHEQUE_VIEW;
  // Which Supply Type that section is narrowed to by its cards -- STENTS,
  // REGULAR, NONE -- or '' for all of it. Cleared on the way out.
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
  // Which rows request is the latest -- see loadRows.
  const rowsRequest = useRef(0);
  // The day a bill with no cheque yet counts its Ageing to -- the "Ageing as
  // of" input, today until changed. The table and the export both read it;
  // see services/ageing.js.
  const [ageingAsOf, setAgeingAsOf] = useState(todayIso);
  // The table's sort by its Ageing column, `{ key, dir }` -- pressing the
  // header sets it (see nextAgeSort) -- or null for the usual order. Sent with
  // the "as of" date, so the server orders every page by the figures shown;
  // cleared on the way to another view. The ageing view has no such column.
  const [ageSort, setAgeSort] = useState(null);
  const activeAgeSort = ageSort?.key === 'ageing' && isAccountsSection(status) ? ageSort : null;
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
  // The branches ticked in the Location picker, by the names the configuration
  // screen gives them, or [] for every branch in scope. It narrows the whole
  // page together -- rows, cards, option counts and the export -- because it
  // is a scope rather than a question about a row, and it survives moving
  // between the two views.
  const [location, setLocation] = useState([]);
  // 'ELIGIBLE', 'NOT_ELIGIBLE', 'NON_MSME', or '' for every vendor -- the MSME
  // dropdown, a scope like Location. See MsmeFilter.jsx.
  const [msme, setMsme] = useState('');
  // Which stretches of the process the ageing view measures -- `{ from, to }`
  // pairs of checkpoints, empty for every stage. It lives here rather than in
  // the view because the Export button lives here too, and a file that carried
  // eleven stage columns after the screen had been narrowed to two would be a
  // different report from the one it was taken off.
  const [spans, setSpans] = useState([]);
  // The ageing view's day-range tab pressed -- an AGE_BUCKETS key
  // (services/stages.js) -- or '' for every row; see TurnaroundView and the
  // same state on the results screen.
  const [ageBucket, setAgeBucket] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // The hospitals' CSD steps switch (services/csdSteps.js), read off the
  // answers on screen rather than off the session: the server says which it
  // answered under, so what is drawn always agrees with the figures and rows
  // it is drawn from. On unless an answer says otherwise. `cardsStepsOn` is
  // the summary's, which the cards' figures came with. `rowsStepsOn` is the
  // rows' -- what the table, the Action dropdown and the bulk actions go by --
  // and the summary's while there are no rows on hand. Before the summary has
  // arrived the session's view stands in for it, so the row of cards -- and
  // the workbook taken off it -- is right from the first draw.
  const cardsStepsOn = summary ? stepsOnIn(summary) : csdOn.hospital;
  // On the ageing view no rows are read here, so `data` is whatever the view
  // before it left behind -- answered, perhaps, before the switch was thrown.
  // There the summary's word stands instead: it is read again whenever the
  // session learns of a change, on every view.
  const rowsOnHand = Boolean(data) && status !== TURNAROUND;
  const rowsStepsOn = rowsOnHand ? stepsOnIn(data) : cardsStepsOn;

  // Acting on several GRNs paid by the same cheque in one action, instead of
  // one dropdown per row. `multiMode` is the checkbox column showing at all;
  // `selected` is which GRN numbers are ticked within it. Both live here
  // rather than in ResultsTable because the toggle and the bulk action
  // controls sit in this page's toolbar, beside the search box.
  const [multiMode, setMultiMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkSending, setBulkSending] = useState(false);
  // Which destination the bulk forward dialog is open for (VENDOR or COURIER),
  // or null -- Bank has nothing further to collect and acts at once, the same
  // as the per-row picker. Its own error stays apart from the table's: a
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

  // The batch list is not a choice here, only a count -- and the one thing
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

  // The summary: the cards' figures, and the counts on the View and Status
  // dropdowns. `csdOn.hospital` is not read here: it is listed so the summary
  // is asked for again once the session learns the CSD steps switch has been
  // thrown, since which stage cards stand and what the Accounts Queue counts
  // both follow it. `summaryVersion` is not read either: it is bumped once a
  // cheque detail has been typed over in the table, which can move a GRN
  // between Cheque Prepared and Not Prepared and changes its Ageing, so the
  // cards are counted again.
  //
  // Only the latest request may answer. A switch thrown while an earlier
  // summary was still on its way would otherwise let that one land last, and
  // leave the cards counted under the setting that had just been left.
  useEffect(() => {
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
    if (!inChequePrepared) {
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
  }, [inChequePrepared, batchId, q, location, msme, ageingAsOf, summaryVersion, clearanceVersion]);

  // What each answer says of that switch, held against the session's own view
  // of it -- see noteCsdSteps in context/AuthContext.jsx. The page goes by its
  // answers either way; this is how the sidebar, which goes by the session,
  // hears of a switch thrown while the page stayed open. The session is only
  // asked for again when an answer disagrees with it.
  useEffect(() => {
    if (summary) noteCsdSteps('hospital', stepsOnIn(summary));
  }, [summary, noteCsdSteps]);
  // Only rows that are on hand for the view showing: an answer left behind by
  // an earlier view says what was true then, not now.
  useEffect(() => {
    if (rowsOnHand) noteCsdSteps('hospital', stepsOnIn(data));
  }, [data, rowsOnHand, noteCsdSteps]);

  const loadRows = useCallback(() => {
    // Every call supersedes the one before: an answer for a request that is no
    // longer the latest -- the view left before it landed, say, Accounts left
    // for its Cheque Not Prepared section -- is dropped rather than drawn under
    // the view that replaced it.
    const request = ++rowsRequest.current;
    const latest = () => request === rowsRequest.current;
    // The ageing view is not a reconciliation status -- /results would reject
    // it as an unknown filter. It fetches its own rows, in TurnaroundView.
    if (status === TURNAROUND) {
      setLoading(false);
      return;
    }
    setLoading(true);
    // The two sections are no status of the server's: each is the Accounts
    // rows its card selects -- see CHEQUE_PREPARED_TAB and
    // CHEQUE_NOT_PREPARED_TAB.
    const section = accountsSectionTab(status);
    api
      .results(batchId, {
        status: section ? section.rowStatus : status,
        page,
        pageSize,
        q,
        progress: section ? section.progress : progress,
        // Cheque Cleared, Uncleared or Stale, inside the Cheque Prepared section.
        clearance: inChequePrepared ? clearance : undefined,
        action,
        // The counts beside the Action dropdown's options -- see selectAction.
        actionCounts: true,
        location,
        msme,
        supplyType: inChequeNotPrepared ? supplyType : undefined,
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
    inChequeNotPrepared,
    inChequePrepared,
    page,
    pageSize,
    q,
    progress,
    clearance,
    action,
    location,
    msme,
    supplyType,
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
    status,
    page,
    pageSize,
    q,
    progress,
    clearance,
    action,
    location,
    msme,
    supplyType,
    accountsView,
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
   * results screen applies to the same rows. Only the CSD one asks anything of
   * this account, so only it takes the grant.
   *
   * Receiving goes by the CSD steps switch the rows were answered under: off,
   * a GRN still at CSD can be received too (see awaitsAccounts in
   * services/csdSteps.js), and the category follows. Wrapped rather than
   * handed over bare, because every() and filter() pass a row's index in the
   * place the switch is read from.
   */
  const canBulkCsd = (row) => bulkCsdEligible(row, canHandToCsd(can));
  const canBulkReceive = (row) => bulkReceiveEligible(row, rowsStepsOn);
  const canBulkForward = bulkForwardEligible;
  const bulkCategory = (row) => bulkCategoryOf(row, canHandToCsd(can), rowsStepsOn);

  /**
   * Ticking one row also ticks every other row on the page still eligible for
   * the SAME action that shares its cheque number -- a cheque pays a group of
   * GRNs together, so selecting one of them is read as meaning the whole
   * group. Restricted to the same category so ticking a row awaiting CSD never
   * silently drags in a same-cheque row that has already come back from it.
   * Unticking only lets go of the one row: narrowing the group back down is a
   * deliberate choice, not one this page should second-guess by dragging the
   * rest off with it.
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
   * The rows a bulk action actually acts on. On GRN view that is the ticked
   * rows. On Cheque view each ticked row stands for a whole cheque, so it is
   * every bill that cheque pays and that is still eligible for the same action
   * -- fetched from the server, since a cheque's bills are spread across the
   * whole table (the same lookup as chequeGroup in ResultsTable.jsx).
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
      await Promise.all(targets.map((row) => api.sendToCsd({ ...row, batchId: null })));
      exitMultiMode();
      reloadAfterAction();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkSending(false);
    }
  }

  /**
   * Acknowledge every ticked row CSD has handed back, in one go -- and, with
   * the CSD steps off, every one still at CSD (see canBulkReceive).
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
   * its fields are in. One form, filled in once, and the same answer is copied
   * onto every selected row's own dispatch -- see the note on
   * ForwardDetailsDialog for why `route: 'OTHERS'` is translated back into
   * `to: 'OTHERS'` here, as the single-row version in ResultsTable does.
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

  /** Show one of the views. */
  function selectStatus(next) {
    // The two sections are narrowings of Accounts: entering or leaving one
    // would otherwise draw the other view's rows under this one's cards until
    // the reload lands.
    if (next !== status && (accountsSectionTab(next) || accountsSectionTab(status))) {
      setData(null);
    }
    setStatus(next);
    setPage(1);
    // The card and Action filters belong to the Accounts rows. The ageing view
    // has no such columns and does not apply them, so carrying them across
    // would leave the dropdown naming a stage over a table showing every row
    // regardless. Cleared on any change of view as well, so an Action picked
    // inside the Cheque Not Prepared section does not follow Back to Accounts.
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
  }

  /**
   * The Ageing header, pressed: oldest first, then newest first, then the
   * usual order -- see nextAgeSort. Page 1, since the first page of a new
   * order is the one that answers it.
   */
  function selectAgeSort(key) {
    setAgeSort((current) => nextAgeSort(current, key));
    setPage(1);
  }

  /**
   * The "Ageing as of" picker's value, or '' for today. A value the server
   * could not sort to -- a mistyped five-digit year -- is not kept (see
   * isAccountsFromDay): a sorted Ageing column sends this date. And while it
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

  /** Switch the Accounts table between a row per GRN and a row per cheque. */
  function selectAccountsView(next) {
    if (next === accountsView) return;
    setAccountsView(next);
    setPage(1);
    // The rows on hand are the other view's shape; drawing them under this
    // view's columns until the reload lands would show a broken table.
    setData(null);
  }

  /** Narrow every figure on the page to one branch, or '' for all of them. */
  /** Narrow every figure on the page to MSME or Non-MSME vendors, or '' for all. */
  function selectMsme(next) {
    setMsme(next);
    setPage(1);
  }

  function selectLocation(next) {
    setLocation(next);
    // Page 7 of one branch is rarely a page of another.
    setPage(1);
  }

  /**
   * Narrow the table to one value of the Status column.
   *
   * Choosing one moves to Accounts if the ageing view is showing: the rows
   * being asked for are Accounts rows, and the ageing view has no Status
   * column for the filter to be about, so leaving it up would answer the
   * question with a table that ignored it.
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
   * Picking one from the ageing view moves to Accounts, as a card does.
   */
  function selectAction(next) {
    setAction(next);
    setPage(1);
    // The Cheque Not Prepared section is Accounts rows too, so it stays.
    if (next && !isAccountsSection(status)) setStatus(VALID);
  }

  // The views this page has shown, for the Back button -- the view only. A
  // card or dropdown narrowing it is not a step Back walks through; returning
  // opens the view the way the View dropdown does, unnarrowed. Accounts is
  // where the page opens, so Back is not offered there.
  const sectionTrail = useSectionTrail(status, selectStatus, VALID);
  const describeSection = (s) => TABS.find((tab) => tab.status === s)?.label ?? s;

  if (batches.length === 0 && !loading) {
    return (
      <div className="empty empty--page">
        <h2>Nothing uploaded yet</h2>
        <p>
          Once the GRN report and the Vendor Ageing report have been uploaded, the GRNs that reached
          accounts show up here.
        </p>
        {/* Only for an account that can actually upload: this screen is given
            to desks that read the reconciliation rather than run it. */}
        {can('upload') && (
          <button className="primary" type="button" onClick={() => navigate('/upload')}>
            Go to upload
          </button>
        )}
      </div>
    );
  }

  const progressFilters = progressFilterOptions(summary, progress);

  // The Action dropdown's options, with the counts the rows came back with --
  // how many each leaves inside the card as it stands. The ageing view's rows
  // are not these, so it offers them without counts.
  //
  // The list goes by the CSD steps switch the rows were answered under: off,
  // the stages only CSD could move a GRN through are not offered -- bar the
  // Action in force, which stays on the list while it is narrowing the table.
  // CSD rejected stays on offer while the summary still counts a rejected GRN,
  // as its card stays on the row. See actionFilterOptions.
  const actionFilters = actionFilterOptions(isAccountsSection(status) ? data?.actionCounts : null, {
    stepsOn: rowsStepsOn,
    selected: action,
    rejected: summary?.csd?.REJECTED?.count ?? 0,
  });

  // The cards this view shows, in the order CARDS_FOR names them -- on the
  // Cheque Prepared section its own count, then Cheque Cleared, Uncleared and
  // Stale -- the "Not in Vendor Master" card only while there are such GRNs
  // (SUPPLY_TYPE_CARDS).
  // And the CSD stage cards by the CSD steps switch the summary was answered
  // under: all four with the steps on; off, only CSD Rejected while it has
  // GRNs, and whichever one the table is narrowed to. See csdCardShown.
  const cards = (CARDS_FOR[status] ?? [])
    .map((id) => CARD_BY_ID[id])
    .filter(Boolean)
    .filter((card) => cardShown(card, summary, supplyType))
    .filter((card) => csdCardShown(card, summary, progress, cardsStepsOn));
  // The row as drawn: on Accounts each group's title ahead of its cards --
  // Accounts, then CSD. The two sections' rows as they are. Drawing only:
  // the export reads `cards`. See titledCards.
  const cardRow = titledCards(cards, status === VALID ? ACCOUNTS_ROW_GROUPS : null);

  /** The view showing, as its own TABS entry -- the export's first sheet. */
  const section = TABS.find((tab) => tab.status === status) ?? TABS[0];

  /**
   * What Export Excel will hand back: this view's own sheet, then a sheet per
   * card below it -- the CSD stages shown and the cheque pair on Accounts, and
   * on the ageing view a sheet per day-range tab while exactly one span is
   * picked, or its one sheet alone, that row having no cards of its own here.
   * Read off the rendered cards, so the file and the row agree; the button's
   * tooltip reads the length, to stop promising a sheet per card where there
   * is only the one.
   */
  const exportSheets = sectionSheets(section, cards, {
    // On the ageing view, a sheet per day-range tab while the tabs show.
    ageSpan: status === TURNAROUND ? ageTabSpan(chainFor(HOSPITAL_CHAIN, csdOn.hospital), spans) : null,
    // The date the Cheque Prepared section's Stale and Uncleared sheets count
    // to, which their titles say.
    ageingAsOf,
  });

  /**
   * Those sheets as Export Excel's list (components/ExportMenu.jsx): the view
   * itself first, ticked when the list opens, then a sheet per card.
   */
  const exportOptions = keyedSheets(
    exportSheets,
    (sheet) => sheet.sheetName,
    (sheet) => (sheet === exportSheets[0] ? 'The whole view' : undefined),
  );

  /**
   * The sheets ticked in Export Excel's list, as one workbook: of the view's
   * own sheet and a sheet per card on the row below -- the CSD stages shown
   * and the cheque pair on Accounts, nothing beside it on the ageing view.
   * Same shape as the results screen's export, off the same shared card
   * declarations (see sectionSheets in services/resultsViews.js), so the
   * Accounts sheets read identically on either screen.
   *
   * Still this screen's views and not the results screen's five: a file taken
   * off here should be what is on here, so nobody has to work out which
   * sheets were theirs. A workbook of one sheet is named for that sheet.
   */
  async function handleExport(keys) {
    const chosen = pickedItems(exportOptions, keys);
    if (chosen.length === 0) return;
    setExporting(true);
    setError('');
    try {
      // The Accounts sheets follow the GRNs / Cheques switch -- see
      // exportSection -- bar the bills with no cheque (sheetByCheque there);
      // so do the Cheque Prepared section's. The Cheque Not Prepared
      // section's are always by GRN. Its Stale and Uncleared sheets count to
      // the "Ageing as of" date, as its cards do.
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

  return (
    <>
      {/* The shell's top bar already names the page, so this row carries the
          scope and its controls only. */}
      <div className="page__head page__head--row">
        <div>
          <h2 className="page__title">All uploads</h2>
          {/* The Accounts count rather than the whole population: this screen
              is about the GRNs that reached accounts, and the figure it opens
              on should be the one it is reporting. A GRN number repeating
              across uploads is counted once, so it comes from the
              deduplicated summary rather than from the batch list. */}
          <p className="page__lead">
            {batches.length} upload{batches.length === 1 ? '' : 's'} combined —{' '}
            {summary
              ? `${(summary[VALID]?.count ?? 0).toLocaleString('en-IN')} GRNs in accounts`
              : 'every GRN in accounts'}
            , counting a GRN number that repeats across uploads only once.
          </p>
        </div>

        <div className="page__actions">
          {/* Which of the two views the table below shows. Each option carries
              its own count, so the Accounts figure is readable without a card
              standing over a row that does not sum to it. */}
          <label className="picker">
            <span className="picker__label">View</span>
            <select
              className="field__input picker__input"
              value={status}
              onChange={(e) => selectStatus(e.target.value)}
              aria-label="Choose what the table below shows"
            >
              {TABS.map((tab) => {
                const bucket = tabFigure(tab, summary);
                return (
                  <option key={tab.status} value={tab.status}>
                    {tab.label}
                    {bucket ? ` (${bucket.count.toLocaleString('en-IN')})` : ''}
                  </option>
                );
              })}
            </select>
          </label>

          {/* GRN view or Cheque view of the Accounts table -- see accountsView.
              On the Cheque Prepared section too, whose bills all have a cheque
              to fold under. Not on the ageing view, which has its own columns,
              nor on Cheque Not Prepared, which has no cheques. */}
          {(status === VALID || inChequePrepared) && (
            <ViewModeRadios value={accountsView} onChange={selectAccountsView} />
          )}

          <LocationFilter value={location} onChange={selectLocation} />
          {/* The view showing, as a list of its sheets to tick and a workbook
              of the ticked ones -- see handleExport. Beside the View dropdown
              because that is what it follows. The toolbar's filters still do
              not narrow it: each sheet carries its own card's narrowing
              instead. */}
          <ExportMenu
            sheets={exportOptions}
            // What is on screen: the day-range tab pressed, on the ageing view;
            // otherwise the view itself.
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

      {/* Back to the Accounts view -- see BackButton. Not on Accounts itself.
          Outside the cards' own condition: the ageing view has no cards, and
          it is the one view here Back is offered on. */}
      <BackButton trail={sectionTrail} describe={describeSection} />

      {summary && cards.length > 0 && (
        /* The same outlined chips as the results screen. See .cards--tabs. */
        <div className="cards cards--tabs">
          {cardRow.map((card) => {
            if (card.kind === 'groupTitle') {
              /* A group's title, on a line of its own ahead of its cards --
                 Accounts, then CSD. See titledCards. */
              return (
                <h3 key={`title:${card.title}`} className="card-group__title">
                  {card.title}
                </h3>
              );
            }
            if (card.kind === 'bucket') {
              /* The count at the head of the row, and the "All" of it: every
                 GRN in accounts on Accounts, every GRN with a cheque prepared
                 on the Cheque Prepared section, every GRN with no cheque
                 prepared on the Cheque Not Prepared section.

                 Every other card on the row narrows it -- `progress` on
                 Accounts, `clearance` on Cheque Prepared, `supplyType` on
                 Cheque Not Prepared -- and the Action dropdown narrows on top,
                 so pressing this one clears both and the table goes back to
                 every row of the view. The ring follows that rather than
                 saying which view is showing. The cards beside it stay on when
                 pressed again, so this is the one way back to every row -- a
                 head card that ignored a press would leave no way back at all;
                 same reasoning as the results screen's rowHead.

                 Cheque Prepared's leads with its cheque count on Cheque view,
                 as its card on the Accounts row does -- see headCardFigures. */
              const head = inChequeNotPrepared
                ? {
                    on: Boolean(supplyType || action),
                    noun: 'GRN with no cheque prepared',
                    clear: () => {
                      selectSupplyType('');
                      setAction('');
                    },
                  }
                : inChequePrepared
                  ? {
                      on: Boolean(clearance || action),
                      noun: 'GRN with a cheque prepared',
                      clear: () => {
                        selectClearance('');
                        setAction('');
                      },
                    }
                  : {
                      on: Boolean(progress || action),
                      noun: 'GRN in accounts',
                      clear: () => {
                        selectProgress('');
                        setAction('');
                      },
                    };
              const figure = headCardFigures(card, summary, byCheque);
              return (
                <button
                  key={card.status}
                  type="button"
                  className={`card stat stat--${card.tone ?? card.status.toLowerCase()} ${head.on ? '' : 'is-active'}`}
                  onClick={head.clear}
                  aria-pressed={!head.on}
                  title={tabTitle(
                    figure.hint,
                    head.on
                      ? `Show every ${head.noun} again`
                      : `Showing every ${head.noun} — press a card beside this to narrow it`,
                  )}
                >
                  <div className="stat__label">{card.label}</div>
                  <div className="stat__value">{figure.value.toLocaleString('en-IN')}</div>
                  <div className="stat__amount">₹ {formatAmount(figure.amount)}</div>
                  <div className="stat__hint">{figure.hint}</div>
                </button>
              );
            }
            return card.kind === 'progress' && card.opens ? (
              /* Cheque Prepared and Cheque Not Prepared: each opens its own
                 section -- split by where the cheque stands with the bank, or
                 by the vendor's Supply Type -- rather than narrowing this
                 table. The same kind of card as the results screen's (see
                 .stat--go), so no aria-pressed. Its count and its sheet in the
                 Accounts workbook are still the progress key's. */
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
            ) : card.kind === 'supplyType' ? (
              /* One Supply Type's share of the Cheque Not Prepared section --
                 the vendor's, off the Vendor Master. Pressing it narrows the
                 table to it; the section's own card at the head of the row goes
                 back to all of them. */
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
                    ? `Showing ${card.label} only — press ${CHEQUE_NOT_PREPARED_TAB.label} for every row`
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
                headLabel={ACCOUNTS_TAB.label}
              />
            ) : card.kind === 'progress' ? (
              /* Cheque prepared / not prepared. The same control as the CSD
                 cards beside it and the same filter behind it -- these two just
                 name a `progress` key directly instead of a CSD stage, because
                 what they ask about is read off the ageing report's cheque
                 columns rather than off a handover. See CHEQUE_PREPARED in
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
                    ? `Showing ${card.label} only — press ${ACCOUNTS_TAB.label} for every row`
                    : `Show only the ${card.label} rows`,
                )}
              >
                <div className="stat__label">{card.label}</div>
                {/* GRN view leads with the GRN count, Cheque view with the
                    cheque count -- see progressCardFigures. */}
                <div className="stat__value">
                  {progressCardFigures(card, summary, byCheque).value.toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">
                  ₹ {formatAmount(summary.progress?.[card.progress]?.amount ?? 0)}
                </div>
                <div className="stat__hint">{progressCardFigures(card, summary, byCheque).hint}</div>
              </button>
            ) : (
              /* One CSD stage's share of the rows below. Pressing it narrows
                 the table to that stage, and pressing it again keeps it there:
                 the Accounts card heading the row is the way back to every
                 row. A press that undid itself also undid itself on a
                 double-click, which read as the card throwing you back to the
                 head of the row.

                 It sets `progress` (see PROGRESS in routes/results.js), which
                 the Status dropdown shows under this card's name while it is
                 set -- see progressFilterOptions. The same stages are also
                 Action dropdown options, which narrow on top of whatever card
                 is chosen rather than lighting one -- see selectAction.

                 singlePress on this and the cheque cards: see services/press.js. */
              <button
                key={card.stage}
                type="button"
                className={`card stat stat--${card.tone} ${progress === card.stage ? 'is-active' : ''}`}
                onClick={singlePress(() => selectProgress(card.stage))}
                aria-pressed={progress === card.stage}
                title={tabTitle(
                  csdCardFigures(card, summary, byCheque).hint,
                  progress === card.stage
                    ? `Showing ${card.label} only — press ${ACCOUNTS_TAB.label} for every row`
                    : `Show only the ${card.label} rows`,
                )}
              >
                <div className="stat__label">{card.label}</div>
                {/* Cheque view: the cheque count big and the GRNs below it --
                    see CSD_CARDS. GRN view: the other way round. */}
                <div className="stat__value">
                  {csdCardFigures(card, summary, byCheque).value.toLocaleString('en-IN')}
                </div>
                <div className="stat__amount">₹ {formatAmount(summary.csd?.[card.stage]?.amount ?? 0)}</div>
                <div className="stat__hint">{csdCardFigures(card, summary, byCheque).hint}</div>
              </button>
            );
          })}
        </div>
      )}

      <div className="toolbar">
        <div className="toolbar__actions">
          {/* MSME or Non-MSME vendors -- first, ahead of the Status dropdown,
              since it narrows the whole page (cards, rows and export). */}
          <MsmeFilter value={msme} onChange={selectMsme} />
          {/* Whether a cheque has been drawn up -- where the rows have got to
              is the Action dropdown's, beside it. Choosing a value on the
              ageing view takes the table to Accounts, which is the only view
              whose rows it can be about. It sets the cards' own `progress`, so
              a card and this move together -- see progressFilterOptions for
              how a CSD or Accounts card shows here -- and its counts are the
              cards' figures: GRNs, over the search and branch, before any
              Action is chosen.

              On the Cheque Not Prepared section the Supply Type cards stand in
              its place, as a dropdown: that section IS one status, and choosing
              another would leave it. The Cheque Prepared section is one status
              too, and has no dropdown here at all: Cheque Cleared, Uncleared
              and Stale are its cards, and only its cards. */}
          {inChequePrepared ? null : inChequeNotPrepared ? (
            <select
              className="field__input stage-filter"
              value={supplyType}
              onChange={(e) => selectSupplyType(e.target.value)}
              aria-label="Filter the table by the vendor's Supply Type"
            >
              <option value="">All supply types</option>
              {SUPPLY_TYPE_CARDS.filter((card) => cardShown({ kind: 'supplyType', ...card }, summary, supplyType)).map((card) => (
                <option key={card.id} value={card.supplyType}>
                  {card.label} ({supplyCardFigure(card, summary).count.toLocaleString('en-IN')})
                </option>
              ))}
            </select>
          ) : (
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
          )}

          {/* The Action filter, a dropdown of its own: where the rows have got
              to, inside whichever card or status is selected -- see
              selectAction. Choosing a value on the ageing view takes the table
              to Accounts, the only view with an Action column for it to be
              about. The counts come back with the rows, taken inside the card
              and search as they stand, so the number beside an option is the
              number of rows picking it shows. */}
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

          {/* The day a bill with no cheque yet counts its Ageing to -- today
              until changed, and back to today if cleared. Not on the ageing
              view, which has no Ageing column. */}
          {status !== TURNAROUND && (
            <label
              className="ageing-asof"
              title="Ageing counts to this date for a bill with no cheque date yet"
            >
              Ageing as of
              <input
                className="field__input stage-filter"
                type="date"
                max="9999-12-31"
                value={ageingAsOf}
                onChange={(e) => selectAgeingAsOf(e.target.value)}
                aria-label="Count the Ageing of bills with no cheque yet to this date"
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
              whichever the ticked rows agree on. The toggle doubles as its own
              cancel: once a selection is open, pressing it again is the same
              button reading a cross rather than a second control beside it.

              Not on the ageing view, which has no Action column and no rows of
              this shape to tick. */}
          {/* Nor on Cheque Not Prepared: every bulk action needs a cheque drawn
              up or a CSD handover, and those rows have neither. */}
          {status !== TURNAROUND && !inChequeNotPrepared && (
            <>
              {multiMode && allSelectedCsd && (
                <button type="button" className="primary" onClick={sendSelectedToCsd} disabled={bulkSending}>
                  {bulkSending ? 'Sending…' : `Send ${selectedLabel} to CSD`}
                </button>
              )}
              {multiMode && allSelectedReceive && (
                <button type="button" className="primary" onClick={receiveSelected} disabled={bulkSending}>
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

      {status === TURNAROUND ? (
        <TurnaroundView
          batchId={batchId}
          q={q}
          location={location}
          msme={msme}
          spans={spans}
          onSpansChange={(next) => {
            // A different span, or a second, lets go of the tab pressed.
            setSpans(next);
            setAgeBucket('');
          }}
          ageBucket={ageBucket}
          onAgeBucketChange={setAgeBucket}
        />
      ) : loading && !data ? (
        <Loading />
      ) : (
        data && (
          <>
            {/* The Cheque Not Prepared section is Accounts rows, laid out as the
                GRN view less the three cheque columns (`chequeColumns`), which
                would be blank on every one of them -- and nothing is typed
                over there. `chequeEdit` is the Edit cheque details tick box:
                the pencil on the rows whose cheque is prepared. After a save
                the rows are read again and the cards counted again
                (summaryVersion), since the GRN's Ageing may have changed.
                `csdSteps` is the switch these rows were answered under, which
                decides whether a GRN still at CSD offers Received. */}
            <ResultsTable
              rows={data.rows}
              status={accountsSectionTab(status) ? VALID : status}
              batchId={batchId}
              onSent={reloadAfterAction}
              multiMode={multiMode}
              selected={selected}
              onToggleRow={toggleSelectRow}
              accountsView={inChequeNotPrepared ? ACCOUNTS_GRN_VIEW : accountsView}
              ageingAsOf={ageingAsOf}
              ageSort={activeAgeSort}
              onAgeSort={selectAgeSort}
              csdSteps={rowsStepsOn}
              chequeColumns={!inChequeNotPrepared}
              chequeEdit={can('accounts-cheque-edit')}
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
