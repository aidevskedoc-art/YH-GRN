const TOKEN_KEY = 'yh_grn_token';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private browsing - the session simply will not persist across reloads */
  }
}

/** Raised for any non-2xx response, carrying the server's message. */
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

/**
 * What a status code means to someone who is not going to look it up. Only
 * used when the server sent no `error` string of its own -- most routes do,
 * and that wording wins every time (see `request` below) -- so this is the
 * net under an unhandled crash or a proxy/gateway response with no JSON body.
 */
function fallbackMessage(status) {
  if (status === 400) return 'That request was not valid.';
  if (status === 403) return 'You do not have access to do that.';
  if (status === 404) return 'That could not be found.';
  if (status === 409) return 'That conflicts with something already there.';
  if (status === 413) return 'File is too large.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'Something went wrong on our end. Please try again.';
  return 'Something went wrong. Please try again.';
}

/**
 * `isSignIn` marks the one call made without a session: the login attempt. A
 * 401 there is the server refusing the credentials, not a session running out,
 * so it must be allowed through to the normal path and reach the form with the
 * server's own wording -- otherwise every rejected sign-in reads as "your
 * session has expired", which is the one thing it cannot be.
 */
async function request(path, { method = 'GET', body, isForm = false, isSignIn = false } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    // The request never reached the server -- offline, DNS, a dropped VPN.
    // The browser's own wording here ("Failed to fetch") names its API, not
    // the user's problem.
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }

  if (response.status === 401 && !isSignIn) {
    setToken(null);
    onUnauthorized();
    // The session is over either way, but why it is over is worth repeating:
    // an account switched off underneath a signed-in user is told so, and only
    // a token that has genuinely run out falls back to the general wording.
    const reason = await response.json().catch(() => ({}));
    throw new ApiError(reason.error || 'Your session has expired. Please sign in again.', 401);
  }

  if (response.status === 204) return null;

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(payload.error || fallbackMessage(response.status), response.status);
  }
  return payload;
}

/**
 * The Location picker's choice, onto a request's query string: one `location`
 * per branch ticked, by the name the configuration screen gives it, and none
 * at all for All locations -- which the server reads as no narrowing. A lone
 * name is taken as well as a list.
 */
function setLocations(params, location) {
  for (const name of [].concat(location ?? [])) {
    if (name) params.append('location', name);
  }
}

export const api = {
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: { username, password }, isSignIn: true }),
  me: () => request('/auth/me'),

  /* --- Accounts -----------------------------------------------------------
     Administrator-only, every one of them. A standard user reaching these gets
     a 403 carrying the server's wording, which is what the screen shows. */

  /** Every account, plus the screen and role catalogues the form is built from. */
  listUsers: () => request('/users'),

  /** Create one. `screens` is an array of screen keys, as the catalogue that comes with listUsers names them. */
  createUser: (body) => request('/users', { method: 'POST', body }),

  /**
   * Change fullName, role, screens or isActive. Anything left out is untouched,
   * so a single toggle sends a single field.
   */
  updateUser: (id, body) => request(`/users/${id}`, { method: 'PATCH', body }),

  /** Set a new password for someone who has been locked out. */
  resetUserPassword: (id, password) =>
    request(`/users/${id}/password`, { method: 'PATCH', body: { password } }),

  /** Remove the account. What it uploaded or sent stays, with the name dropped. */
  deleteUser: (id) => request(`/users/${id}`, { method: 'DELETE' }),

  /* --- Activity log -------------------------------------------------------
     Administrator-only. Who did what and when, newest first, with the counts,
     action catalogue and people the screen's cards and filters are built from.
     `source` is which of the screen's two logs: 'pharmacy' for OP Pharmacy's,
     anything else for the hospitals'. `all` drops the pagination, for the
     export. */
  listLogs: ({ page = 1, pageSize = 20, q, source, category, action, userId, from, to, deleted, all } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (source) params.set('source', source);
    if (q) params.set('q', q);
    // Only tracked deletions: uploads and files, users, branches.
    if (deleted) params.set('deleted', '1');
    if (category) params.set('category', category);
    if (action) params.set('action', action);
    if (userId) params.set('userId', String(userId));
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (all) params.set('all', '1');
    return request(`/logs?${params}`);
  },

  listBatches: () => request('/batches'),
  uploadBatch: (formData) => request('/batches', { method: 'POST', body: formData, isForm: true }),
  /** The size and count caps POST /batches enforces, for checking files as they are picked. */
  uploadLimits: () => request('/batches/limits'),

  /** `q` is the search box: vendor name, GRN number or bill number, either side. */
  summary: (id, { q, location, msme } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    setLocations(params, location);
    // 'ELIGIBLE', 'NOT_ELIGIBLE' or 'NON_MSME' -- the MSME dropdown, a scope
    // like Location. See MsmeFilter.jsx.
    if (msme) params.set('msme', msme);
    return request(`/batches/${id}/summary?${params}`);
  },
  /**
   * The Cheque Prepared section's Cheque Cleared, Uncleared and Stale cards:
   * `{ clearance: { CLEARED, UNCLEARED, STALE } }`, each `{ count, cheques,
   * amount }`. Scoped as the summary is; `asOf` is the "Ageing as of" date
   * Stale and Uncleared count to, today when not sent.
   */
  chequeClearance: (id, { q, location, msme, asOf } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (asOf) params.set('asOf', asOf);
    return request(`/batches/${id}/cheque-clearance?${params}`);
  },
  /**
   * `progress` is what the cards and the Status dropdown set: one of the cheque
   * cards' keys, one of the four CSD stages, or one of the two Accounts cards'
   * keys (see PROGRESS in routes/results.js).
   *
   * `clearance` is a Cheque Prepared section's card -- 'CLEARED', 'UNCLEARED'
   * or 'STALE' -- narrowing on top of `progress`; Stale and Uncleared count to
   * `asOf`.
   *
   * `action` is the Action filter: where the row has got to, narrowing on top of
   * `progress` rather than replacing it -- Cheque Prepared on the card, then
   * CSD received here. `actionCounts` asks for the counts beside that
   * dropdown's options to come back with the rows, as `actionCounts`.
   *
   * `location` is the configured branches ticked in the Location picker, by
   * the names the configuration screen gives them -- [] for every branch. It
   * narrows every figure on the page together -- rows, cards and the counts
   * beside the filter options -- because it is a scope rather than a question
   * about a row.
   */
  results: (
    id,
    {
      status,
      page = 1,
      pageSize = 50,
      q,
      progress,
      clearance,
      action,
      actionCounts,
      location,
      msme,
      dept,
      supplyType,
      chequeNo,
      view,
      sort,
      sortDir,
      asOf,
    } = {},
  ) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    if (progress) params.set('progress', progress);
    if (clearance) params.set('clearance', clearance);
    if (action) params.set('action', action);
    if (actionCounts) params.set('actionCounts', '1');
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    // One BPAD desk, set by the breakdown cards under the Pending view -- the
    // register's answer for where each pending bill stopped. Spelled the same
    // as the BPAD tab's own `dept` below, because it is the same column.
    if (dept) params.set('dept', dept);
    // 'STENTS', 'REGULAR' or 'NONE': the Cheque Not Prepared section's Supply
    // Type cards -- the vendor's, off the Vendor Master. Never sent to the
    // summary, so the cards keep their counts whichever one is chosen.
    if (supplyType) params.set('supplyType', supplyType);
    // One cheque's bills, matched exactly rather than searched for. The Action
    // column asks for this before it acts, so that a send moves the whole
    // cheque and not just the bill on screen -- see chequeGroup in
    // ResultsTable.jsx.
    if (chequeNo) params.set('chequeNo', chequeNo);
    // 'cheque' for the Accounts Department's Cheque view: one row per cheque, with
    // its bills' PayableAmount summed into `chequeAmount`.
    if (view) params.set('view', view);
    // An ageing column's header, pressed: 'ageing', 'bpadAge' or 'storeAge',
    // and 'asc' or 'desc' -- so the server orders every page by the figures
    // the table shows.
    if (sort) {
      params.set('sort', sort);
      params.set('dir', sortDir);
    }
    // The "Ageing as of" date: what a sorted ageing column counts to, and what
    // the Cheque Prepared section's Stale and Uncleared count to.
    if (asOf) params.set('asOf', asOf);
    return request(`/batches/${id}/results?${params}`);
  },

  /**
   * The BPAD register's rows for the GRNs in scope -- the BPAD tab.
   *
   * No `status` or `progress`: every row on this tab is in the register
   * because it matched a GRN on file, and the register's own verdict on a bill
   * is a column of it rather than something this system decided. The GRNs the
   * register has no entry for are not rows here -- they are still at the GRN
   * store, and the Total GRNS row has a card of their own for them.
   *
   * `dept` is that column -- Pending With Dept. -- narrowed to one of the
   * desks a bill can be sitting at. The response carries the full list of them
   * back as `departments`, so the dropdown is built from the register itself.
   *
   * `notIntegrated` narrows it to the Not Integrated in Accounts card's
   * rows: bills the register has at Accounts that the Vendor Ageing report has
   * no GRN for. `accountsFrom` (yyyy-MM-dd) is the Accounts Received Date that
   * card counts from, and is sent whether or not the card is pressed -- the
   * card's figure comes back with every response as `notIntegrated`.
   */
  bpad: (
    id,
    {
      page = 1,
      pageSize = 50,
      q,
      location,
      msme,
      dept,
      notIntegrated,
      accountsFrom,
      sort,
      sortDir,
      asOf,
    } = {},
  ) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (dept) params.set('dept', dept);
    if (notIntegrated) params.set('notIntegrated', '1');
    if (accountsFrom) params.set('accountsFrom', accountsFrom);
    // The age header, pressed, as `results` above -- 'bpadAge' for Age from
    // GRN Date, 'notIntegratedAge' for the Not Integrated card's Ageing.
    if (sort) {
      params.set('sort', sort);
      params.set('dir', sortDir);
      params.set('asOf', asOf);
    }
    return request(`/batches/${id}/bpad?${params}`);
  },

  /** Per-stage day counts for the Turnaround tab. Statistics cover every row in
   *  scope; only `rows` is paginated. `section` is which GRNs -- ALL, BPAD,
   *  VALID or PENDING, the card pressed over the view; Accounts when left out --
   *  and `dept` narrows them to the register's desks, as on `results`. */
  turnaround: (
    id,
    { page = 1, pageSize = 50, q, location, msme, section, dept, spanFrom, spanTo, ageBucket } = {},
  ) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (section) params.set('section', section);
    if (dept) params.set('dept', dept);
    // The one span picked ("Measure … to …"), for the day-range tabs' figures,
    // and the tab pressed, which narrows the rows to that range.
    if (spanFrom && spanTo) {
      params.set('spanFrom', spanFrom);
      params.set('spanTo', spanTo);
      if (ageBucket) params.set('ageBucket', ageBucket);
    }
    return request(`/batches/${id}/turnaround?${params}`);
  },

  /**
   * Correct one or more of a row's seven stage dates. Each value is yyyy-MM-dd,
   * or null to clear it; fields left out are not touched. The day counts are
   * derived on read, so nothing else has to be told about the change.
   */
  updateAgeingDates: (id, dates) =>
    request(`/ageing/${id}/dates`, { method: 'PATCH', body: dates }),

  /**
   * Type over a row's Cheque No, Cheque Date (yyyy-MM-dd) and PaymentDocNo --
   * any of the three; '' blanks one; fields left out are not touched. `id` is
   * the row's ageingId. Needs the Edit cheque details tick box. Answers the
   * three values as they now stand and the history entry written (`edit`), or
   * `edit: null` when nothing changed.
   */
  updateChequeDetails: (id, body) => request(`/ageing/${id}/cheque`, { method: 'PATCH', body }),

  /* --- The CSD queue ------------------------------------------------------
     A handover is its own record, not part of a batch: it keeps its own copy of
     the GRN's details so it still reads correctly once the upload it came from
     has been deleted or replaced by the next month's. */

  /**
   * The queue, newest handover first, plus the five stage counts the cards read.
   * Those counts follow `q` but not `stage` -- they are how a stage is picked.
   * `all` drops the pagination, for export.
   */
  listCsd: ({ page = 1, pageSize = 20, q, stage, location, msme, all, chequeNo, view } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    if (stage) params.set('stage', stage);
    // Like `q` and unlike `stage`, these two narrow the counts as well: see the
    // note on LOCATION_FILTER in routes/csd.js.
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (all) params.set('all', '1');
    // One cheque's handovers, matched exactly rather than searched for. The
    // Action column asks for this before it moves anything, so that a stage
    // move carries the whole cheque -- see chequeGroup in Csd.jsx.
    if (chequeNo) params.set('chequeNo', chequeNo);
    // 'cheque' for the Cheque view: one row per cheque -- see chequeDispatches.
    if (view) params.set('view', view);
    return request(`/csd?${params}`);
  },

  /**
   * Hand one Valid GRNs row to CSD. The whole row is sent; the server keeps the
   * fields the queue holds and ignores the rest. Sending a GRN that is already
   * queued refreshes its snapshot rather than failing.
   */
  sendToCsd: (row) => request('/csd', { method: 'POST', body: row }),

  /**
   * Move one handover to a CSD stage: QUEUED, RECEIVED, APPROVED or REJECTED.
   * Any direction -- a stage set by mistake has to be settable back.
   */
  /**
   * Move one handover to a CSD stage. `remarks` is CSD's reason, required by
   * the server when the stage is REJECTED and ignored for every other one.
   */
  setCsdStage: (id, stage, remarks) =>
    request(`/csd/${id}/stage`, {
      method: 'PATCH',
      body: remarks ? { stage, remarks } : { stage },
    }),

  /**
   * Correct one or more of a handover's CSD stamps. Each value is yyyy-MM-dd.
   * Only a stamp the row already carries can be changed -- the status dropdown
   * is what advances a GRN to a stage; this only fixes the date it landed on.
   */
  updateCsdDates: (id, dates) => request(`/csd/${id}/dates`, { method: 'PATCH', body: dates }),

  /** Take a GRN back off the queue, by dispatch id. Refused once CSD have
   *  ruled on it -- deleteCsdRecord below is what reaches those. */
  removeFromCsd: (id) => request(`/csd/${id}`, { method: 'DELETE' }),

  /**
   * Delete a handover whatever stage it reached -- including one CSD have
   * approved, rejected or handed back to Accounts, which removeFromCsd above
   * refuses.
   *
   * A correction to the data rather than a move in the process, so it is
   * administrator-only at the API. The GRN returns to Accounts as one that was
   * never handed over, the same as a take-back.
   */
  deleteCsdRecord: (id) => request(`/csd/${id}/record`, { method: 'DELETE' }),

  /**
   * File one Valid GRNs row to Records -- the other destination on that row.
   *
   * Same call shape as sendToCsd, so the two read alike at the call site, but
   * Records is a note rather than a queue: it has no screen and no stages, and
   * nothing comes back from it but the fact that the GRN went.
   */
  sendToRecords: (row) => request('/records', { method: 'POST', body: row }),

  /** Take a GRN back from Records, by its record id (the row's recordsId) --
   *  removeFromCsd's counterpart. Records has no stages, so it is never refused
   *  for being too late. */
  removeFromRecords: (id) => request(`/records/${id}`, { method: 'DELETE' }),

  /**
   * Acknowledge one GRN CSD marked Moved to accounts, by its CSD dispatch id
   * -- the results table's own Action column offers this once csdStage
   * reaches MOVED_TO_ACCOUNTS, rather than a queue screen of its own. With the
   * hospitals' CSD steps switched off it is offered as soon as the GRN has
   * been sent, and the server takes it straight from CSD (see awaitsAccounts
   * in services/csdSteps.js).
   */
  receiveAccountsReturn: (id) => request(`/accounts-returns/${id}/receive`, { method: 'PATCH' }),

  /**
   * Accounts' last move on a GRN: where it goes on to. `body` is
   * `{ to: 'BANK' | 'VENDOR' | 'OTHERS' | 'COURIER' }`, plus `route` when `to`
   * is 'VENDOR', `name`/`mobile`/`date` when `to` is 'VENDOR' or 'OTHERS',
   * `remarks` when `to` is 'OTHERS', and `courierName`/`docketNo`/`date` when
   * `to` is 'COURIER' -- Bank needs nothing further.
   */
  forwardAccountsReturn: (id, body) =>
    request(`/accounts-returns/${id}/forward`, { method: 'PATCH', body }),

  /* --- Branches ------------------------------------------------------------
     What a branch is called in each of the files, and which branches are in
     scope. Reading is open to any signed-in account, because every screen
     showing figures has to be able to say what it is showing; writing needs the
     Configuration screen. */

  /** Every configured branch, ticked ones first. */
  listBranches: () => request('/config/branches'),

  /** Body: branchCode, location, bpadLocation, accountNo, isSelected. */
  createBranch: (body) => request('/config/branches', { method: 'POST', body }),

  /** Any subset of the same fields. The tick box sends only isSelected. */
  updateBranch: (id, body) => request(`/config/branches/${id}`, { method: 'PATCH', body }),

  deleteBranch: (id) => request(`/config/branches/${id}`, { method: 'DELETE' }),

  /**
   * The hospitals' CSD steps switch: `{ enabled, inFlight }` -- whether a
   * handover still goes through CSD's own stages, and how many handovers stand
   * where (`queued`, `received`, `approved`, `rejected`, `handedBack`), for the
   * Configuration screen to say what throwing it will meet. Both calls need
   * that screen. Every other screen is told the switch with its own answers.
   */
  csdSteps: () => request('/config/csd-steps'),

  /** Switch them on or off. `enabled` is a boolean; answers as csdSteps does. */
  setCsdSteps: (enabled) => request('/config/csd-steps', { method: 'PATCH', body: { enabled } }),

  /* --- OP Pharmacy ---------------------------------------------------------
     The pharmacies' own upload and branches: the calls above over again,
     against the pharmacies' own four files and their own tables on the server
     (routes/phBatches.js and routes/phConfig.js). Same shapes in and out, so
     the two screens that use them are the hospital screens' twins. */

  /** The caps POST /op-pharmacy/batches enforces, for checking files as they are picked. */
  phUploadLimits: () => request('/op-pharmacy/batches/limits'),

  /**
   * Upload any of the four pharmacy files -- `grnFile`, `ageingFile`,
   * `bankFile`, `bpadFile`, several of each -- and store and reconcile them.
   * Answers with what was stored: the row counts per file, and `linked`, how
   * the GRNs the upload touched came out.
   */
  phUploadBatch: (formData) =>
    request('/op-pharmacy/batches', { method: 'POST', body: formData, isForm: true }),

  /** Every configured pharmacy branch, ticked ones first. */
  phListBranches: () => request('/op-pharmacy/config/branches'),

  /**
   * Body: branchCode, location, bpadLocation, accountNo, isSelected.
   * `location` is what the screen calls Unit name (HIS).
   */
  phCreateBranch: (body) => request('/op-pharmacy/config/branches', { method: 'POST', body }),

  /** Any subset of the same fields. The tick box sends only isSelected. */
  phUpdateBranch: (id, body) =>
    request(`/op-pharmacy/config/branches/${id}`, { method: 'PATCH', body }),

  /** Answers with `relinked`, as create and update do -- see routes/phConfig.js. */
  phDeleteBranch: (id) => request(`/op-pharmacy/config/branches/${id}`, { method: 'DELETE' }),

  /** OP Pharmacy's own CSD steps switch -- csdSteps and setCsdSteps above, for the pharmacies' queue. */
  phCsdSteps: () => request('/op-pharmacy/config/csd-steps'),
  phSetCsdSteps: (enabled) =>
    request('/op-pharmacy/config/csd-steps', { method: 'PATCH', body: { enabled } }),

  /**
   * The figures the Pharmacy Results cards read -- how many GRNs stand at each
   * verdict, the cheque cards' counts, where the pending ones are pending --
   * with what is on file (`uploads`) and the configured branches. `q` is the
   * search box, which narrows the cards with the rows.
   */
  phSummary: ({ q, location, msme } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    // One branch, by its Unit name -- the Location dropdown -- and MSME or
    // Non-MSME vendors. Scopes like the search: every card and count follows.
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    return request(`/op-pharmacy/results/summary?${params}`);
  },

  /**
   * The Cheque Prepared section's Cheque Cleared, Uncleared and Stale cards on
   * the OP Pharmacy screens -- `chequeClearance` above, over the pharmacies'
   * scope: `{ clearance: { CLEARED, UNCLEARED, STALE } }`, each `{ count,
   * cheques, amount }`, Stale and Uncleared counted to `asOf`.
   */
  phChequeClearance: ({ q, location, msme, asOf } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (asOf) params.set('asOf', asOf);
    return request(`/op-pharmacy/results/cheque-clearance?${params}`);
  },

  /**
   * The GRN age view of Pharmacy Results: per-stage day counts over every GRN
   * in accounts in scope, plus one page of the rows -- the shape `turnaround`
   * answers in, so the same table draws it.
   */
  phTurnaround: ({ page = 1, pageSize = 50, q, location, msme, all, spanFrom, spanTo, ageBucket } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    // Every row in scope and no paging -- the export's.
    if (all) params.set('all', '1');
    // The day-range tabs -- see `turnaround` above.
    if (spanFrom && spanTo) {
      params.set('spanFrom', spanFrom);
      params.set('spanTo', spanTo);
      if (ageBucket) params.set('ageBucket', ageBucket);
    }
    return request(`/op-pharmacy/results/turnaround?${params}`);
  },

  /**
   * Correct the day one or more stamps landed on, on a pharmacy handover --
   * updateCsdDates for the pharmacy queue. Administrators only.
   */
  phUpdateCsdDates: (id, dates) => request(`/op-pharmacy/csd/${id}/dates`, { method: 'PATCH', body: dates }),

  /** updateChequeDetails for a pharmacy ageing row. Needs the Ph-Edit cheque details tick box. */
  phUpdateChequeDetails: (id, body) =>
    request(`/op-pharmacy/ageing/${id}/cheque`, { method: 'PATCH', body }),

  /**
   * Acknowledge one pharmacy GRN CSD marked Moved to accounts, by its CSD
   * dispatch id -- or, with OP Pharmacy's CSD steps switched off, one still at
   * CSD, which the server then takes straight from there.
   */
  phReceiveAccountsReturn: (id) => request(`/op-pharmacy/accounts-returns/${id}/receive`, { method: 'PATCH' }),

  /** Record where Accounts sent a received pharmacy GRN on to -- the shape forwardAccountsReturn takes. */
  phForwardAccountsReturn: (id, body) =>
    request(`/op-pharmacy/accounts-returns/${id}/forward`, { method: 'PATCH', body }),

  /**
   * One page of pharmacy GRNs. `status` is VALID, PENDING, ALL or one stored
   * verdict; `progress` one of the cheque five the hospital results use
   * (CLEARED, CHEQUE_PREPARED, CHEQUE_NOT_REQUIRED, CHEQUE_NOT_PREPARED,
   * PAYMENT_NOT_REQUIRED); `clearance` a Cheque Prepared section's card
   * (CLEARED, UNCLEARED, STALE), counted to `asOf`; `dept` one BPAD desk. Each
   * narrows on top of the others.
   */
  phResults: ({
    status,
    progress,
    clearance,
    action,
    actionCounts,
    dept,
    supplyType,
    q,
    location,
    msme,
    chequeNo,
    unitKey,
    view,
    all,
    page = 1,
    pageSize = 50,
    sort,
    sortDir,
    asOf,
  } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (status) params.set('status', status);
    if (progress) params.set('progress', progress);
    // Cheque Cleared, Uncleared or Stale -- the Cheque Prepared section's cards.
    if (clearance) params.set('clearance', clearance);
    // An ageing column's header, pressed -- 'ageing', 'bpadAge' or 'storeAge',
    // with 'asc' or 'desc' -- as `results` above.
    if (sort) {
      params.set('sort', sort);
      params.set('dir', sortDir);
    }
    // The page's "Ageing as of" date: what a sorted ageing column counts to,
    // and what the Cheque Prepared section's Stale and Uncleared count to. The
    // server takes its own today without one.
    if (asOf) params.set('asOf', asOf);
    // The Cheque Not Prepared section's Stents / Regular cards.
    if (supplyType) params.set('supplyType', supplyType);
    if (msme) params.set('msme', msme);
    // Where the rows have got to, on top of `progress` -- the Action dropdown;
    // `actionCounts` asks for the counts beside its options.
    if (action) params.set('action', action);
    if (actionCounts) params.set('actionCounts', '1');
    if (dept) params.set('dept', dept);
    if (q) params.set('q', q);
    setLocations(params, location);
    // 'cheque' for the Accounts view's Cheque view: one row per cheque.
    if (view) params.set('view', view);
    // Every row, unpaginated -- the export.
    if (all) params.set('all', '1');
    // One cheque's bills, matched exactly -- and one unit's, since a cheque
    // number is one cheque only within the account it is drawn on. What Send
    // to CSD reads to gather the rest of a cheque before handing it over.
    if (chequeNo) params.set('chequeNo', chequeNo);
    if (unitKey) params.set('unitKey', unitKey);
    return request(`/op-pharmacy/results?${params}`);
  },

  /**
   * The BPAD view of Pharmacy Results: the BPAD bill status's own rows, with
   * the desks they name (`departments`) and the Not Integrated in Accounts
   * card's figure (`notIntegrated`). `dept` narrows the rows to one desk;
   * `notIntegrated` to that card's bills, from `accountsFrom` where given.
   */
  phBpad: ({
    q,
    location,
    msme,
    dept,
    notIntegrated,
    accountsFrom,
    all,
    page = 1,
    pageSize = 50,
    sort,
    sortDir,
    asOf,
  } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (dept) params.set('dept', dept);
    if (notIntegrated) params.set('notIntegrated', '1');
    if (accountsFrom) params.set('accountsFrom', accountsFrom);
    if (all) params.set('all', '1');
    // The age header, pressed -- 'bpadAge' or 'notIntegratedAge', as `bpad`
    // above -- counted to the "Age as of" date.
    if (sort) {
      params.set('sort', sort);
      params.set('dir', sortDir);
      if (asOf) params.set('asOf', asOf);
    }
    return request(`/op-pharmacy/results/bpad?${params}`);
  },

  /** File one Pharmacy Results row to Records -- the other destination on that row. */
  phSendToRecords: (row) => request('/op-pharmacy/records', { method: 'POST', body: row }),

  /** Take a pharmacy GRN back from Records, by its record id (the row's recordsId). */
  phRemoveFromRecords: (id) => request(`/op-pharmacy/records/${id}`, { method: 'DELETE' }),

  /* --- OP Pharmacy's CSD queue ---------------------------------------------
     The CS Department screen's "OP Pharmacy CSD" view. The five calls the
     hospital queue has (listCsd and the four after it), against the
     pharmacies' own table, taking and answering the same shapes -- so the one
     screen drives either through whichever set it is handed. */

  /**
   * One page of the pharmacy queue, with its stage counts. As listCsd, less
   * the MSME filter (there is no Vendor Master behind a pharmacy vendor), and
   * with `unitKey` beside `chequeNo`: one cheque's handovers are that unit's.
   */
  phListCsd: ({ page = 1, pageSize = 20, q, stage, location, msme, all, chequeNo, unitKey, view } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    if (stage) params.set('stage', stage);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (all) params.set('all', '1');
    if (chequeNo) params.set('chequeNo', chequeNo);
    if (unitKey) params.set('unitKey', unitKey);
    if (view) params.set('view', view);
    return request(`/op-pharmacy/csd?${params}`);
  },

  /** Hand one Pharmacy Results row to CSD. Sending one already queued refreshes it. */
  phSendToCsd: (row) => request('/op-pharmacy/csd', { method: 'POST', body: row }),

  /** Move a pharmacy handover to its next stage; `remarks` is required for REJECTED. */
  phSetCsdStage: (id, stage, remarks) =>
    request(`/op-pharmacy/csd/${id}/stage`, {
      method: 'PATCH',
      body: remarks ? { stage, remarks } : { stage },
    }),

  /** Take a pharmacy GRN back off the queue, by dispatch id. Refused once CSD have ruled. */
  phRemoveFromCsd: (id) => request(`/op-pharmacy/csd/${id}`, { method: 'DELETE' }),

  /** Delete a pharmacy handover whatever stage it reached. Administrator-only. */
  phDeleteCsdRecord: (id) => request(`/op-pharmacy/csd/${id}/record`, { method: 'DELETE' }),

  /* --- MSME reco -----------------------------------------------------------
     The HIS vendor master against the Accounts vendor list. A run is the two
     reconciled and stored -- both uploaded, or one uploaded and the other the
     latest kept; the screen shows every vendor once, from the
     latest run that had it, read from the API rather than from the files. */

  /**
   * Upload either master or both (`vendorFile`, `accountFile`) and store the
   * reco. A file left out is the latest of its side the server has kept.
   */
  runMsmeReco: (formData) => request('/msme-reco/runs', { method: 'POST', body: formData, isForm: true }),

  /**
   * Every HIS vendor once, from the latest reco that had it, with the latest
   * reco itself (`latestRun`, null before the first), how many there have
   * been (`runCount`) and the kept file of each side (`files.HIS`,
   * `files.FOCUS`, null while none). Accounts-only codes are counted on each run, not
   * stored. `view` is a card: ALL (the default), MATCHED, MISMATCH or
   * NOT_IN_ACCOUNTS; `field` narrows to the rows whose `field` pair disagrees;
   * `q` is the search box. `all` drops the paging, for the export.
   */
  msmeRows: ({ view, field, q, page = 1, pageSize = 20, all } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (view) params.set('view', view);
    if (field) params.set('field', field);
    if (q) params.set('q', q);
    if (all) params.set('all', '1');
    return request(`/msme-reco/rows?${params}`);
  },

  /* --- Vendor Master -------------------------------------------------------
     Every vendor the HIS vendor master -- the correct data -- has ever listed,
     once each, with its latest details. Each reco run above adds its new
     vendors and updates the rest; Supply Type and Inter are set here. */

  /**
   * The master in vendor code order, each row as its `cells` in the order of
   * `headers` with its `supplyType`, `inter` and `msmeStatus`, and
   * `lastApply` the last vendor master file applied to it (null before any).
   * `view` is a card: ALL (the default), NO_STATUS, or a STATUS value; `q`
   * searches every column shown; `msme` is the MSME dropdown, as on the GRN
   * screens, and narrows the cards' counts too. `all` drops the paging, for
   * the export.
   */
  vendorMasterRows: ({ view, q, msme, page = 1, pageSize = 20, all } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (view) params.set('view', view);
    if (q) params.set('q', q);
    if (msme) params.set('msme', msme);
    if (all) params.set('all', '1');
    return request(`/vendor-master/rows?${params}`);
  },

  /**
   * Set a vendor's details kept on this screen: `{ supplyType }` ('REGULAR' or
   * 'STENTS'), `{ inter }` ('NO' or 'YES') and/or `{ address }` (text, or null
   * to go back to the HIS address).
   */
  updateVendor: (id, changes) => request(`/vendor-master/${id}`, { method: 'PATCH', body: changes }),

  /**
   * Every row for one sheet, unpaginated -- the input to
   * services/exporter.js.
   *
   * `status` is which view's rows; the rest are the narrowings the cards on a
   * view set, so that a section's workbook can ask for one card's rows per
   * sheet. `progress` is the Status column's own filter (the CSD stages and
   * the cheque cards), `clearance` a Cheque Prepared section's card (Cheque
   * Cleared, Uncleared, Stale) with `asOf` the "Ageing as of" date Stale and
   * Uncleared count to, `dept` one BPAD desk, `notIntegrated` and
   * `accountsFrom` the BPAD view's Not Integrated in Accounts card, `section`
   * the GRNs the GRN age sheet measures (see `turnaround`). Anything left out
   * narrows nothing.
   */
  exportRows: (
    id,
    status,
    { q, progress, clearance, asOf, location, msme, dept, supplyType, view, notIntegrated, accountsFrom, section } = {},
  ) => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (section) params.set('section', section);
    // 'cheque' for the Accounts view's Cheque view sheet -- see chequeRows.
    if (view) params.set('view', view);
    if (q) params.set('q', q);
    if (progress) params.set('progress', progress);
    if (clearance) params.set('clearance', clearance);
    if (asOf) params.set('asOf', asOf);
    setLocations(params, location);
    if (msme) params.set('msme', msme);
    if (dept) params.set('dept', dept);
    if (supplyType) params.set('supplyType', supplyType);
    if (notIntegrated) params.set('notIntegrated', '1');
    if (accountsFrom) params.set('accountsFrom', accountsFrom);
    return request(`/batches/${id}/export?${params}`);
  },
};
