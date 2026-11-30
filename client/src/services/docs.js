/**
 * The Documentation screen's text: one section per screen, in the sidebar's
 * order, then the reference sections every screen shares.
 *
 * Plain data so the page (pages/Documentation.jsx) can search it. A section is
 *
 *   key      its address on the page: /documentation#doc-<key>
 *   group    which heading of the contents it stands under (DOC_GROUPS)
 *   title    the screen's name as the sidebar has it
 *   where    where the screen sits in the sidebar
 *   screen   the grant (or grants, any one enough) that opens it, as `can` takes
 *   grant    that grant's tick box on User management, named for an account without it
 *   path     the screen's address, for the Open button
 *   lead     what the screen is for, in a sentence or two
 *   blocks   the body, in order: { h } a subheading, { p } a paragraph,
 *            { note } a paragraph set apart, { steps } a numbered list,
 *            { list } a bulleted one, { table: { title, intro, head, rows } }
 *
 * `**words**` in any text are set in bold.
 *
 * Every label in here is quoted as the screen shows it. When a screen's
 * wording changes, change it here too -- the point of this page is that a
 * user can find on it the words they are looking at.
 */

export const DOC_GROUPS = [
  { key: 'start', label: 'Start here' },
  { key: 'hospitals', label: 'GRN Reco › Hospitals' },
  { key: 'pharmacy', label: 'GRN Reco › OP Pharmacy' },
  { key: 'grn', label: 'GRN Reco' },
  { key: 'vendor', label: 'Vendor Reco' },
  { key: 'admin', label: 'Administration' },
  { key: 'reference', label: 'Reference' },
];

const GETTING_STARTED = {
  key: 'getting-started',
  group: 'start',
  title: 'Getting started',
  lead:
    'GRN Reconciliation matches the month’s GRN report against the Vendor Ageing report from Accounts. It shows which GRNs have not reached Accounts yet, and how long each one waited at every step from indent to cheque. It runs for the **Hospitals** and for **OP Pharmacy**, each with its own files and screens, and **Vendor Reco** checks the HIS vendor master against the FOCUS (Accounts) vendor list.',
  blocks: [
    { h: 'Signing in' },
    {
      steps: [
        'Enter your **Username** and **Password** and press **Sign in**.',
        'You land on **Results**, or on the first screen your account has been given.',
        'To sign out, press the sign-out icon beside your name at the foot of the sidebar.',
      ],
    },
    {
      list: [
        '**No screens yet**: your account has no screen ticked. Ask an administrator to tick the ones you need on User management.',
        '**CSD queue switched off**: your account opens only a CS Department queue, and the CSD steps are switched off in Configuration or Ph-Configuration. The page checks again every minute and moves you on when the queue is back.',
        'A sign-in lasts a fixed time (8 hours unless the server is set otherwise). After that the next action takes you to the sign-in page, and signing in returns you where you were.',
        '**Incorrect username or password.**: check both; the password’s case matters. **Login restricted. Please contact the administrator.**: the account has been deactivated.',
      ],
    },
    { h: 'Roles and access' },
    {
      table: {
        head: ['Role', 'What it can do'],
        rows: [
          [
            'Administrator',
            'Opens every screen and every branch, manages every account, and is the only role that can correct the stamped dates on GRN age from PR to Bank (“GRNS SPAN dates” on User management).',
          ],
          [
            'Standard user',
            'Opens only the screens ticked for it on User management, reads dates without changing them, and may be limited to one branch.',
          ],
        ],
      },
    },
    {
      list: [
        '**Screen access** is a tick box per screen on User management. The menu shows only the screens you hold.',
        '**Branch**: an account tied to one branch sees only that branch’s figures. The **Location** filter on a screen chooses within it and can never widen it.',
        '**Department** (Hospital, OP Pharmacy, CSD, Accounts) is a label on the person. It does not open any screen.',
      ],
    },
    { h: 'The menu' },
    {
      table: {
        head: ['Menu', 'Item', 'What it is for'],
        rows: [
          ['GRN Reco › Hospitals', 'New uploads', 'Upload the monthly reports and run a reconciliation.'],
          ['GRN Reco › Hospitals', 'Results', 'Total GRNS, BPAD, Accounts, Cheque Prepared, Cheque Not Prepared, Pending GRNS and GRN age from PR to Bank.'],
          ['GRN Reco › Hospitals', 'Accounts', 'The GRNs in Accounts and the PR-to-Bank ageing, without the pending half.'],
          ['GRN Reco › Hospitals', 'Configuration', 'Branch codes, locations and bank accounts, and which branches are in scope.'],
          ['GRN Reco › OP Pharmacy', 'Pharmacy Uploads', 'Upload the pharmacy reports and run their reconciliation.'],
          ['GRN Reco › OP Pharmacy', 'Pharmacy Results', 'Total GRNS, BPAD, Accounts, Pending GRNS and the GRN age report.'],
          ['GRN Reco › OP Pharmacy', 'Ph-Accounts', 'Accounts and the GRN age report, without the pending half.'],
          ['GRN Reco › OP Pharmacy', 'Ph-Configuration', 'Branch codes, unit names, BPAD locations and bank accounts, and which branches are in scope.'],
          ['GRN Reco', 'CS Department', 'The CSD hand-over queue and its stages, for the hospitals and for OP Pharmacy.'],
          ['Vendor Reco', 'Vendor Master', 'Every HIS vendor with its latest details.'],
          ['Vendor Reco', 'HIS vs FOCUS Reco', 'The HIS vendor master against the FOCUS vendor list: PAN, GST, drug licence, MSME and bank details.'],
          ['(below the menus)', 'User management', 'Create and edit accounts and what each one may open.'],
          ['(below the menus)', 'Activity logs', 'Who did what and when, including deletions.'],
          ['(below the menus)', 'Documentation', 'This page.'],
        ],
      },
    },
    { h: 'Finding your way around' },
    {
      list: [
        'Press a menu heading (**GRN Reco**, **Vendor Reco**, **Hospitals**, **OP Pharmacy**) to open or shut it. The browser remembers your choice; OP Pharmacy starts shut.',
        'The arrow on the sidebar’s edge folds it to icons only. Point at an icon to see its name.',
        'On a narrow screen the sidebar becomes a drawer: open it with the menu button at the top left.',
        'The top bar shows the screen’s title, a light/dark theme switch and **New reconciliation**, which opens New uploads. That button shows only for accounts holding New uploads, and not on the OP Pharmacy or Vendor Reco screens.',
      ],
    },
  ],
};

/*
 * What changed, newest first: a heading per day, and under it one line per
 * change naming the section that describes it in full. Those sections are the
 * reference; this is where to look first after an update.
 */
const WHATS_NEW = {
  key: 'whats-new',
  group: 'start',
  title: 'What’s new',
  lead: 'Recent changes to the screens, newest first. Each is described in full in the section it names.',
  blocks: [
    { h: '10 November 2026' },
    {
      list: [
        'On **GRN age from PR to Bank** on Results, the four cards now choose which GRNs it measures, and no longer open another view: **Total GRNS** (every GRN; the view now opens on it), **BPAD** (the GRNs in the BPAD register), **Accounts** (all it listed before) or **Pending GRNs at BPAD**. A GRN not yet in the Vendor Ageing report has none of the dates the days are counted between, so its days and dates show “—”. Export Excel follows the card pressed. The Accounts screen’s GRN age view still lists Accounts GRNs only. See **Results**.',
        'Every table now shows **Loading…** over itself while its new rows are on the way after a card, filter, search, sort or page change, with a bar running along its top edge. The rows on screen fade and can’t be clicked until the new ones arrive, so a slow answer no longer looks as if nothing happened. See **Common controls and messages**.',
        'On the BPAD view of Results and Pharmacy Results, with **Not Integrated in Accounts** pressed, the last column is now **Ageing**: the days from the **Accounts Received Date** to the **Age as of** date, so it keeps counting while the bill waits. It used to be Age from GRN Date, which stopped at the Accounts Received Date. Press its header to sort. The card’s Excel sheet has the same column, and its title names the as-of date. See **Results**.',
      ],
    },
    { h: '9 November 2026' },
    {
      list: [
        '**Location** now takes several branches at once, on Results, Accounts, Pharmacy Results, Ph-Accounts and CS Department: open it and tick one or more, and the cards, tables and Excel export show those branches together. It reads **All locations**, the branch’s name, or how many are ticked; **All locations** in its list takes the ticks off. See **Results**.',
        'On the BPAD view of Results and Pharmacy Results, **Accounts received from** now shows only while the **Not Integrated in Accounts** card is pressed, since that card is all it counts. A date picked stays when you leave the card: the card still counts from it, and says so under its figure. See **Results**.',
      ],
    },
    { h: '28 October 2026' },
    {
      list: [
        '**A hospital GRN is now its number plus its Location**: GBMW0000780 at Secunderabad and GBMW0000780 at HITECH City are two GRNs, and both are kept. Before, an upload kept only the one further down the GRN report. Each is matched to the ageing row filed under its own branch’s code (SE1GBMW0000780, HC1GBMW0000780), to its own BPAD rows, and is sent to CSD or Records on its own. Upload the GRN report again to bring back GRNs dropped before this change. See **New uploads**.',
        'The **Cheque Prepared** card on Accounts now opens a view of its own, as **Cheque Not Prepared** does, on Results, Accounts, Pharmacy Results and Ph-Accounts. Its cards are **Cheque Cleared**, **Uncleared** and **Stale**: press one to list only those GRNs, or **Cheque Prepared** for all of them. **Show by**, **Action**, the pencil and **Select multiple** work there as on Accounts. See **Accounts**.',
        '**Cheque cleared**, **Uncleared** and **Stale** are no longer options of the **Action** filter: they are the **Cheque Prepared** view’s cards. **Uncleared** and **Stale** count to the **Ageing as of** date, so changing it counts them again. Export Excel there has a sheet per card. See **Statuses and actions**.',
        'On Results and Accounts, the Excel sheets shown by **GRNs** now carry **Cheque No**, **Cheque Date** and **PaymentDocNo**, as the table does; the Cheque Not Prepared sheets still leave them out. See **Results**.',
        'On **Vendor Master** every vendor has **Edit** at the end of its row: it opens every value but VENDOR_CODE in a box, and **Save** writes the changes. A value changed there is kept when later HIS files arrive, with the HIS file’s own shown beneath it as **HIS: …**. See **Vendor Master**.',
      ],
    },
    { h: '27 October 2026' },
    {
      list: [
        'On **GRN age from PR to Bank** (and OP Pharmacy’s **GRN age from GRN to Bank**), with exactly one measure added under **Measure … to …**, tabs split the GRNs by its days: 0–30, 31–60, 61–90, 91–180, 181–365 and above 365. Press one to list only those GRNs; with two or more measures the tabs are hidden. See **Results**.',
        '**Stale** and **Uncleared** became options of the **Action** filter on the Accounts views of Results, Accounts, Pharmacy Results and Ph-Accounts, each with its count, counted to the **Ageing as of** date as the **Status** column is. Since 28 October they are cards on the **Cheque Prepared** view instead (see above). See **Statuses and actions**.',
        'The Excel export’s **Cheque Status** column (**Bank** on OP Pharmacy sheets) now says **Cleared**, **Stale** or **Uncleared**, as the Status column does, with “(returned)” where the bank returned the cheque. See **Statuses and actions**.',
        'The hospital Accounts table (on Results and Accounts) has a **Warehouse** column on every layout: shown by **GRNs**, on **Cheque Not Prepared**, and shown by **Cheques**, where it lists every warehouse the cheque’s bills came from. The export has it too. See **Results** and **Accounts**.',
        '**Export Excel** now opens a list of the page’s sheets on every screen that exports. Tick the ones you want, or **Select all**, and press **Download**: only the ticked sheets are written. See **Common controls and messages**.',
        'On Results and Accounts with **Show by: Cheques**, the **Cheque Not Prepared**, **Cheque Not Required** and **Payment Not Required** sheets are now written one row per GRN, where they used to come out empty. See **Accounts**.',
        'On **Activity logs**, with **Deleted** and a category both pressed, the export list now starts with a sheet of just that category’s deletions. See **Activity logs**.',
        'Pharmacy Results and Ph-Accounts now have the hospital screens’ ageing columns. **Ageing** on the Accounts views counts from the BPAD bill status’s **Accounts Received Date**, since the pharmacy Vendor Age report has no BillHandOverToAcc. **Age from GRN Date** is on BPAD, Pending GRNs at BPAD and the GRN Store rows. The **Ageing as of** / **Age as of** date sets what they count to, and **Stale** counts to it too. Press a header to sort by it. The export has the same columns. See **Pharmacy Results**.',
      ],
    },
  ],
};

const UPLOAD = {
  key: 'upload',
  group: 'hospitals',
  title: 'New uploads',
  where: 'GRN Reco › Hospitals',
  screen: 'upload',
  grant: 'New uploads',
  path: '/upload',
  lead:
    'Where the hospitals’ monthly files go in: the GRN report, the Vendor Ageing report, the bank statement and the BPAD register. Each file is stored and every GRN is matched against the ageing report; the outcome is on Results and Accounts.',
  blocks: [
    { h: 'How to upload' },
    {
      steps: [
        'Open **GRN Reco › Hospitals › New uploads**, or press **New reconciliation** in the top bar.',
        'Drop each file on its box, or press the box to browse. A box takes several files (several months, several banks); each pick adds to what is there.',
        'Check the line above the button: it says which reports are in, for example **Both reports ready**.',
        'Press **Upload and reconcile**. It reads **Reconciling…** while it works: a few seconds, or up to a minute or more with a BPAD register.',
        'With Results access you are taken to **Reconciliation results**. Without it the boxes empty and the page says **Stored. N file(s) uploaded and reconciled.**',
      ],
    },
    {
      table: {
        title: 'The four boxes',
        intro: 'Every box is optional, but an upload needs at least one file. The **X** on a box clears every file in it.',
        head: ['Box', 'What it takes', 'Files'],
        rows: [
          ['GRN Report', 'The daily GRN summary, e.g. “01. GRN Report _ Apr’26.xls”. Without it, ageing rows have nothing to reconcile against yet.', '.xls or .xlsx, up to 12'],
          ['BPAD Register — optional', 'Bills Pending at Accounts Department, e.g. “BPAD.xlsx”. Matched to GRNs by vendor code and GRN number; the rest of the register is read past.', '.xlsx only, up to 3'],
          ['Vendor Ageing Report', 'The month’s ageing export, e.g. “02. Vendor ageing report _ Apr’26.xlsx”. Without it, every GRN shows as pending.', '.xls or .xlsx, up to 12'],
          ['Bank Statement — optional', 'The HDFC statement, e.g. “06. HDFC - 9911_Apr’26.xls”. Only the transaction table is read; it can go in on its own.', '.xls or .xlsx, up to 12'],
        ],
      },
    },
    {
      note:
        'Limits: **100 MB** a file and **300 MB** for one upload. Only the **first worksheet** of a workbook is read, and its header row must be within the **first 30 rows**. Case never matters in a header; columns not listed below are ignored.',
    },
    { h: 'Columns the files must have' },
    {
      table: {
        title: 'GRN Report',
        intro:
          'Found by the three required headers. Spaces in a header may vary, but the dots must be as shown: **DPR.No** works, “DPR No” does not.',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['DPR.No', 'Yes', 'The GRN number, and the key the ageing report is matched on. With Location, what a GRN is known by. Rows without it (spacers, totals) are skipped.'],
          ['Bill No', 'Yes', 'The supplier’s invoice number, checked against the ageing report’s BillNo. Bill.No and BillNo are also read.'],
          ['Vendor Name', 'Yes', 'The supplier, as the report spells it.'],
          ['Sl.No', 'No', 'Serial number.'],
          ['Warehouse', 'No', 'The store that received the goods.'],
          ['PO.No', 'No', 'Purchase order number.'],
          ['DPR.Date', 'No', 'The GRN date.'],
          ['Bill.Date', 'No', 'The invoice date.'],
          ['DC No', 'No', 'Delivery challan number (DC.No is also read).'],
          ['Vendor Code', 'No', 'The supplier’s code. Needed to match the GRN to the BPAD register.'],
          ['Bill.Amount', 'No', 'The invoice amount.'],
          ['Transport Amount', 'No', 'Transport charges.'],
          ['Total Amount', 'No', 'The GRN value; the amount totals on the screens add up.'],
          ['Location', 'No', 'The unit, e.g. “YASHODA HEALTHCARE SERVICES LIMITED, SECUNDERABAD”. Part of what a GRN is known by: the same DPR.No at two Locations is two GRNs. Also places a GRN not yet in the ageing report in its branch.'],
          ['Add.Amount', 'No', 'Additions.'],
          ['Ded.Amount', 'No', 'Deductions.'],
        ],
      },
    },
    {
      table: {
        title: 'Vendor Ageing Report',
        intro:
          'Spaces in a header are ignored (**Division Code** = **DivisionCode**), but underscores must be as shown: **GRN_NO** works, “GRNNO” does not.',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['GRN_NO', 'Yes', 'The branch code followed by the GRN number, e.g. “SE1BMWH0000782”. The branch code is taken off before matching.'],
          ['BillNo', 'Yes', 'The invoice number, checked against the GRN report’s Bill No.'],
          ['VendorName', 'Yes', 'The supplier.'],
          ['Division', 'No', 'The division’s name.'],
          ['DivisionCode', 'No', 'The branch code, e.g. “SE1”. Taken off the front of GRN_NO, and places the row in its branch. Where two Locations have a GRN of the same number, it decides which of them the row belongs to. Leave it blank and the GRN number may not match.'],
          ['StoreName', 'No', 'The store.'],
          ['VendorCode', 'No', 'The supplier’s code.'],
          ['GRNDoc', 'No', 'The GRN document reference.'],
          ['BillDate', 'No', 'The invoice date.'],
          ['NetAmt', 'No', 'Net amount.'],
          ['AdjPurReturn', 'No', 'Purchase-return adjustment.'],
          ['AdjustedJV', 'No', 'JV adjustment.'],
          ['TDSJV', 'No', 'TDS adjustment.'],
          ['PayableAmount', 'No', 'The amount payable.'],
          ['IndentDate', 'No', 'Step 1 of the bill’s journey: the indent.'],
          ['PO_Date', 'No', 'Step 2: the purchase order.'],
          ['SecurityDate', 'No', 'Step 3: goods in at security.'],
          ['GRN_Date', 'No', 'Step 4: the GRN.'],
          ['BillToAudit', 'No', 'Step 5: the bill sent to audit.'],
          ['BillHandOverToAcc', 'No', 'Step 6: the bill handed over to Accounts.'],
          ['ChqDate', 'No', 'Step 7: the cheque date.'],
          ['Cheque_ClearanceDate', 'No', 'Stored; not shown.'],
          ['PaymentDocNo', 'No', 'The payment document number.'],
          ['ChequeNo', 'No', 'The cheque number. Matched exactly against the last 6 digits of the bank statement’s Chq./Ref.No.'],
          ['Balance', 'No', 'The balance outstanding.'],
        ],
      },
    },
    {
      table: {
        title: 'Bank Statement (HDFC)',
        intro:
          'Only rows with a valid **Date** are read, so page headings and the summary block are skipped. The account number is read from the letterhead (“Account No : …”) when it is there.',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['Date', 'Yes', 'The transaction date (dd/mm/yy is read as 20yy).'],
          ['Narration', 'Yes', 'The description.'],
          ['Chq./Ref.No.', 'Yes', 'Cheque or reference number. Its last 6 digits are the cheque number, e.g. “0000000000066893” → “066893”.'],
          ['Value Dt', 'No', 'The value date: the day a paid cheque counts as cleared.'],
          ['Withdrawal Amt.', 'No', 'Money out: a cheque paid.'],
          ['Deposit Amt.', 'No', 'Money in, e.g. a cheque returned.'],
          ['Closing Balance', 'No', 'The running balance.'],
        ],
      },
    },
    {
      table: {
        title: 'BPAD Register',
        intro:
          'Only rows whose Vendor Code **and** GRN No match a GRN are kept: this upload’s GRNs, or every GRN on file when no GRN report is in the upload. Where two Locations each have a GRN of that vendor and number, a row goes to the one whose branch has the row’s Location as its **Location (BPAD)**.',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['GRN No', 'Yes', 'The GRN number.'],
          ['Vendor Code', 'Yes', 'The supplier’s code; with GRN No, the match key.'],
          ['GRN Amount', 'Yes', 'The GRN value.'],
          ['Sl.No.', 'No', 'Serial number.'],
          ['Location', 'No', 'The register’s location code, e.g. “SBD”. Checked against **Location (BPAD)** on Configuration.'],
          ['WareHouse', 'No', 'The warehouse.'],
          ['Vendor Name', 'No', 'The supplier.'],
          ['Inv.No.', 'No', 'The invoice number.'],
          ['Inv Date', 'No', 'The invoice date.'],
          ['GRN Date', 'No', 'The GRN date.'],
          ['PO Number', 'No', 'The purchase order number.'],
          ['PO Date', 'No', 'The purchase order date.'],
          ['Pending With Dept.', 'No', 'The department the bill is pending with.'],
          ['BPAD Received Date.', 'No', 'The day BPAD received the bill; blank if not yet.'],
          ['Accounts Received Date.', 'No', 'The day Accounts received the bill.'],
          ['Pending With User/Status', 'No', 'Who has it, or its status.'],
          ['Pend.Reason/Pend Dept', 'No', 'Why it is pending.'],
        ],
      },
    },
    { h: 'What happens to the files' },
    {
      list: [
        '**All or nothing**: every file is read before anything is saved. If one fails, nothing from the upload is stored.',
        '**A GRN is its number plus its Location**: GBMW0000780 at Secunderabad and GBMW0000780 at HITECH City are two GRNs, each stored, matched and sent on by itself.',
        '**Matching**: each GRN report row’s **DPR.No** is looked up among the ageing report’s GRN numbers (GRN_NO less its branch code). Numbers are compared on letters and digits only, so “236/25-26” and “236-25-26” are the same; leading zeros still count. Where two Locations share a number, each GRN takes the ageing row whose DivisionCode is its own branch’s **Branch code** on Configuration; a row filed under another such GRN’s branch is not its.',
        '**Matched**: the GRN is found and its Bill No agrees. **Matched with a difference**: the GRN is found but Bill No differs; it still counts as reached Accounts. **Pending**: the GRN is in no ageing report on file.',
        'Amounts, dates and vendor codes are not compared in the match: it is the GRN number, then a Bill No check.',
        '**Across uploads**: a GRN is matched against every ageing row on file, so the two reports can go in together or on different days, in either order.',
        '**The latest upload wins**: a GRN uploaded again (the same number at the same Location) replaces its earlier copy, by upload order, not by the month in the file. All of a GRN’s ageing rows (the same number under the same DivisionCode) are replaced together. Anything a new upload does not mention stays as it was. Cheque No, Cheque Date and PaymentDocNo typed over on the Accounts rows are kept while the new report still has a cheque prepared for the GRN: the new row carries them, with what the report said beneath as **Was …**. A report that drops the cheque wins.',
        '**Branches**: nothing is filtered at upload. A row belongs to a branch when its DivisionCode equals the branch’s **Branch code**, or its GRN report Location contains the branch’s **Location** (see Configuration).',
        '**CSD rejections come back**: a GRN that CSD rejected, appearing again in a new GRN or ageing report, comes off the CSD queue and reads as unsent. The reason it was rejected stays on file.',
      ],
    },
    { h: 'Messages' },
    {
      table: {
        head: ['Message', 'What to do'],
        rows: [
          ['“…” is not an Excel workbook. Choose .xls,.xlsx files.', 'Pick an .xls or .xlsx file (an .xlsx for the BPAD box).'],
          ['“…” is …, larger than the 100 MB one file can be.', 'The file was not taken. Split it or save a smaller copy.'],
          ['“…” was left out: this box takes at most 12 files.', 'Upload the rest in a second go (the BPAD box takes 3).'],
          ['These files come to … MB, and one upload can carry at most 300 MB.', 'Remove some files and upload them in a second go.'],
          ['Please choose at least one file…', 'Put a file in at least one box.'],
          ['This does not look like a GRN report - could not find a header row containing DPR.No, Bill No and Vendor Name.', 'Wrong file in the box, the report not on the first sheet, its header below row 30, or a header spelled differently. The same message names the headers for the other three files.'],
          ['The GRN report contains no data rows.', 'No row has a DPR.No (or GRN_NO, Date, GRN No for the other files). Check it is the right export.'],
          ['… has Location (BPAD) “…”, but no row in the BPAD register has that Location…', 'Correct or clear Location (BPAD) for that branch on Configuration and upload again. Nothing was stored.'],
        ],
      },
    },
  ],
};

/** The four Vendor Master columns every GRN table carries, after Vendor Code. */
const VENDOR_COLUMNS = [
  ['MSME No', 'The vendor’s MSME number in the Vendor Master.'],
  ['MSME Status', '**MSME - Eligible**, **MSME - Not Eligible** or **Non-MSME**, from the vendor’s ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY in the Vendor Master (see **MSME Status** under Vendor Master); “—” when the vendor is not in the Vendor Master.'],
  ['Inter', '**Yes** or **No**, as set on Vendor Master.'],
  ['Supply Type', '**Stents** or **Regular**, as set on Vendor Master.'],
];

/** The GRN report's own columns, as the GRN tables show them. */
const GRN_REPORT_COLUMNS = [
  ['Warehouse', 'The GRN report’s Warehouse.'],
  ['Division', 'The ageing report’s DivisionCode; for a GRN not in it, the Branch code configured for its Location; else “—”. Stays put while the table scrolls sideways.'],
  ['GRN No', 'The GRN report’s DPR.No. Stays put while the table scrolls sideways.'],
  ['GRN Date', 'The GRN report’s DPR.Date.'],
  ['Bill No', 'The GRN report’s Bill No.'],
  ['Bill Date', 'The GRN report’s Bill.Date.'],
  ['Vendor', 'The vendor name, as the GRN report spells it.'],
  ['Vendor Code', 'The GRN report’s Vendor Code.'],
  ...VENDOR_COLUMNS,
];

/** The ageing report's amounts, as the Accounts tables show them. */
const AGEING_AMOUNT_COLUMNS = [
  ['Focus doc_no', 'The ageing report’s GRN_NO, e.g. SE1BMWH0000782. “—” on a pending row.'],
  ['NetAmt', 'The ageing report’s net amount.'],
  ['AdjPurReturn', 'Purchase-return adjustment.'],
  ['AdjustedJV', 'JV adjustment.'],
  ['TDSJV', 'TDS adjustment.'],
  ['PayableAmount', 'The amount payable. When the report leaves it blank: NetAmt − AdjPurReturn − AdjustedJV − TDSJV.'],
];

/*
 * The Accounts half, which Results and the Accounts screen both show: written
 * once, so the two sections cannot come to describe it differently.
 */

/** The Accounts cards, as [card, what it counts]. */
const ACCOUNTS_CARDS = [
  ['Accounts', 'Every GRN found in the Vendor Ageing report.'],
  ['Cheque Prepared', 'GRNs with a Cheque No, Cheque Date or PaymentDocNo. Opens its own view, split into Cheque Cleared, Uncleared and Stale.'],
  ['Cheque Not Prepared', 'No cheque, not exempt, and PayableAmount of ₹1 or more. Opens its own view.'],
  ['Not Required: Cheque', 'No cheque, and the vendor is Inter in the Vendor Master or BPAD has it at Accounts as a cash bill.'],
  ['Not Required: Payment', 'No cheque, and PayableAmount blank or under ₹1.'],
  ['Accounts Queue', 'Handed back by CSD, not yet received by Accounts (with CSD steps off: sent to CSD, not yet received).'],
  ['Accounts Received', 'Received by Accounts, not yet forwarded.'],
  ['CSD Pending / CSD Received / CSD Approved / CSD Rejected', 'GRNs at each CSD stage. They do not add up: one cheque can sit at two stages. Hidden while the CSD steps are off.'],
];

const ACCOUNTS_CARDS_NOTE = {
  note:
    'Cheque Prepared, Cheque Not Prepared, Cheque Not Required and Payment Not Required take every Accounts GRN exactly once, so the four add up to the **Accounts** card. On **Show by: Cheques** a card leads with its cheques, with its GRNs in the tooltip.',
};

const ACCOUNTS_GRN_TABLE = {
  table: {
    title: 'Accounts table, shown by GRNs (also Cheque Prepared and Cheque Not Prepared)',
    head: ['Column', 'What it shows'],
    rows: [
      ...GRN_REPORT_COLUMNS,
      ...AGEING_AMOUNT_COLUMNS,
      ['Cheque No', 'The ageing report’s cheque number, or the one typed over it (see **Editing cheque details** on the Accounts screen). Under a value that was typed over, a muted line reads **Was …** with the earlier value, or **Was blank**; point at it for who changed it and when. The pencil beside it shows on the GRNs whose cheque is prepared (the **Cheque Prepared** card’s rows), on **Accounts** and **Cheque Prepared** shown by **GRNs**, here and on the Accounts screen alike, for accounts holding **Edit cheque details**. Not on Cheque Not Prepared, which leaves out these three columns.'],
      ['Cheque Date', 'The ageing report’s ChqDate, the day the cheque was made, not when it cleared; or the date typed over it, with the earlier one beneath as **Was …**. Not on Cheque Not Prepared.'],
      ['PaymentDocNo', 'The payment reference, e.g. “Pmt:…”, “ADVP:…”; or the one typed over it, with the earlier one beneath as **Was …**. Not on Cheque Not Prepared.'],
      ['BillHandOverToAcc', 'The day the bill was handed to Accounts, from the ageing report.'],
      ['Ageing', 'Days from BillHandOverToAcc to the Cheque Date, or to the **Ageing as of** date when there is no cheque yet. Negative (red) when the cheque came before the hand-over, an advance. “—” with no hand-over date. Press the header to sort.'],
      ['Status', 'Where the GRN is now: see **Statuses and actions**.'],
      ['Action', 'What can be done with it next: see **Statuses and actions**.'],
    ],
  },
};

const ACCOUNTS_CHEQUE_TABLE = {
  table: {
    title: 'Accounts table, shown by Cheques (also Cheque Prepared)',
    intro: 'One row per cheque; bills with no cheque number are not listed.',
    head: ['Column', 'What it shows'],
    rows: [
      ['Warehouse', 'Every warehouse the cheque’s bills came from, comma-separated: one cheque can pay bills from several stores.'],
      ['Division', 'As in the GRNs table.'],
      ['Cheque No', 'The cheque, with how many GRNs it pays under it.'],
      ['Vendor, Vendor Code, MSME No, MSME Status, Inter, Supply Type', 'As in the GRNs table.'],
      ['Cheque Date', 'The ageing report’s ChqDate: the day the cheque was made, not when it cleared.'],
      ['Cheque Amount', 'The PayableAmount of every bill on the cheque, added up. A search does not shrink it.'],
      ['PaymentDocNo', 'The payment reference, e.g. “Pmt:…”, “ADVP:…”.'],
      ['Account No', 'The branch’s bank account, from Configuration.'],
      ['BillHandOverToAcc, Ageing, Status, Action', 'As in the GRNs table, from the cheque’s first bill.'],
    ],
  },
};

/**
 * The Cheque Prepared view's cards -- on all four screens that have the view,
 * OP Pharmacy's included. CLEARANCE_CARDS in services/resultsViews.js holds
 * the same labels, and chequeClearance in services/cheque.js the same rule.
 */
const CHEQUE_PREPARED_CARDS = {
  table: {
    title: 'Cheque Prepared view',
    intro:
      'Opened by the **Cheque Prepared** card on Accounts, by **Cheque prepared** in **Status**, or from the **View** dropdown; **Back to …** returns to the view you came from (Accounts, when opened from its card). It lists the GRNs whose cheque is prepared, shown by **GRNs** or **Cheques**, with the Accounts columns, the pencil, **Action** and **Select multiple** as on Accounts. Press a card to list only its GRNs, and press **Cheque Prepared** for all of them again. **Action** narrows inside the card pressed. Each card shows a count and a ₹ total of the same amount the screen’s other cards add up (**Total Amount** on Results and Accounts; the GRN Purchase report’s **NetAmt** on Pharmacy Results and Ph-Accounts); on **Show by: Cheques** it leads with the cheques. **Uncleared** and **Stale** count to the **Ageing as of** date, so changing it counts them again. The three do not add up to **Cheque Prepared**: a cheque that is not cleared, not 90 days old and not sent on yet is in none of them.',
    head: ['Card', 'What it counts'],
    rows: [
      ['Cheque Prepared', 'Every GRN with a Cheque No, Cheque Date or PaymentDocNo. On OP Pharmacy, not a cash payment: those are on **Cash Payments**.'],
      ['Cheque Cleared', 'The bank statements on file show the cheque paid: its last movement is a withdrawal.'],
      ['Uncleared', 'Sent to Bank, Vendor, Purchase Dept, Others or Courier, and not cleared yet. Not Stale.'],
      ['Stale', 'Not cleared, and the Cheque Date is more than 90 days before the **Ageing as of** date, wherever the GRN has been sent. Shown instead of Uncleared when both apply.'],
    ],
  },
};

const TURNAROUND_TABLE = {
  table: {
    title: 'GRN age from PR to Bank: Days taken',
    intro:
      'Whole days between two dates; “—” when either is missing, red when negative. Particulars before it: Division, GRN No, Bill No, Bill Date, Vendor, Vendor Code, the vendor columns, NetAmt to PayableAmount, Cheque No, PaymentDocNo.',
    head: ['Column', 'From → to'],
    rows: [
      ['PR to PO', 'IndentDate → PO_Date.'],
      ['PO to Security', 'PO_Date → SecurityDate.'],
      ['Security to GRN', 'SecurityDate → GRN_Date.'],
      ['GRN to Audit', 'GRN_Date → BillToAudit.'],
      ['Audit to Acc', 'BillToAudit → BillHandOverToAcc.'],
      ['Acc to Cheque', 'BillHandOverToAcc → ChqDate.'],
      ['CSD Queue', 'ChqDate → Sent to CSD.'],
      ['CSD Received', 'Sent to CSD → CSD received.'],
      ['CSD Approved', 'CSD received → CSD approved.'],
      ['Moved To Accounts', 'CSD approved → moved to accounts.'],
      ['Accounts Received', 'Moved to accounts → Accounts received.'],
      ['Cheque Forwarded', 'Accounts received → forwarded to bank, vendor or courier.'],
      ['Cheque Clearance', 'CSD approved → cleared by the bank.'],
      ['Total', 'PR to the furthest step this GRN has reached, CSD hand-over included.'],
    ],
  },
};

/**
 * The GRN age view's notes, after the ones saying which GRNs it lists -- the
 * one place the two screens differ: Results' cards choose them, and the
 * Accounts Department lists its Accounts GRNs only.
 */
const turnaroundNotes = (...whichGrns) => ({
  list: [
    ...whichGrns,
    'With the CSD steps off, CSD Approved and Moved To Accounts are dropped, CSD Received becomes **Accounts Received** (Sent to CSD → received), and Cheque Clearance counts from Accounts received.',
    '**Reached** columns give each step’s date: PR to Cheque from the ageing report; Sent to CSD to Cheque Forwarded as stamped when the buttons were pressed; Cheque Clearance from the bank statement’s value date.',
    '**Measure … to … · Add** puts a column for any two steps you choose; **Show all stages** goes back.',
    'With exactly one measure added, tabs under it split the GRNs by that measure’s days, from **0–30 days** to **Above 365 days** (see **Day-range tabs** below); with two or more they are hidden. **Export Excel** then offers a sheet per range, the tab pressed already ticked.',
    'Administrators have **Edit** on a row to correct its stamped dates (only ones already recorded), then **Save**.',
  ],
});

/**
 * The GRN age view's day-range tabs, range by range -- on all four screens
 * that have the view, OP Pharmacy's included. AGE_BUCKETS in
 * services/stages.js holds the same bounds and the same names.
 */
const AGE_TABS = {
  table: {
    title: 'Day-range tabs',
    intro:
      'Shown while exactly one measure is added under **Measure … to …**; hidden with none, or with two or more, and the range pressed is let go. Each tab counts the GRNs in it and adds up their PayableAmount, over every GRN in scope rather than the page on screen. Press one to list only those GRNs; press it again, or **All**, for every GRN. Ranges are whole days, both ends included.',
    head: ['Tab', 'The GRNs whose measured days are'],
    rows: [
      ['All', 'Any, or not measurable: every GRN in scope, including those with either date missing or a negative count, which are in no range.'],
      ['0–30 days', '0 to 30.'],
      ['31–60 days', '31 to 60.'],
      ['61–90 days', '61 to 90.'],
      ['91–180 days', '91 to 180.'],
      ['181–365 days', '181 to 365.'],
      ['Above 365 days', '366 or more.'],
    ],
  },
};

const HANDOVER_STEPS = {
  steps: [
    'In **Action**, choose **Send to… › Send to CSD** (offered once a cheque is prepared) or **Send to Records**.',
    'While CSD has it queued or received, **Take back** brings it back unsent (it asks first). Records can always be taken back.',
    'When CSD hands it back (or at once, with CSD steps off), Accounts choose **Received**.',
    'Then **Send to Bank**, **Send to Vendor** (to the vendor, Purchase Department or Others, with name, mobile number and date) or **Send to Courier** (courier name, docket number, date).',
  ],
};

const HANDOVER_NOTE = {
  note:
    'Every action covers all the GRNs paid by the same cheque that are at the same step, wherever they are in the table. With **Select multiple**, the buttons (**Send N to CSD**, **Receive N**, **Send N to…**) appear when every ticked row can take the same action.',
};

const RESULTS = {
  key: 'results',
  group: 'hospitals',
  title: 'Results',
  where: 'GRN Reco › Hospitals',
  screen: 'results',
  grant: 'Results',
  path: '/results',
  lead:
    'Every GRN from every upload, once each, against the Vendor Ageing report. A GRN is its number plus its Location, so the same number at two branches is two rows. A GRN whose number is in the ageing report has **Moved to accounts**; one that is not is **Pending**. The screen also shows where each pending bill sits in the BPAD register, the cheque and CSD hand-over of bills in Accounts, and how many days each step took from PR to bank.',
  blocks: [
    { h: 'Views' },
    {
      table: {
        intro: 'Pick one from the **View** dropdown at the top right; each shows its count.',
        head: ['View', 'What it lists'],
        rows: [
          ['Total GRNS', 'Every GRN, pending and moved to accounts together.'],
          ['BPAD', 'The BPAD register’s rows that matched a GRN: which desk each bill is pending with.'],
          ['Accounts', 'GRNs found in the Vendor Ageing report, with their cheque, CSD and hand-over status. **Show by** switches between one row per GRN and one row per cheque.'],
          ['Cheque Prepared', 'Accounts GRNs with a cheque prepared, split into **Cheque Cleared**, **Uncleared** and **Stale**. **Show by** works here too. See **Cheque Prepared view** below.'],
          ['Cheque Not Prepared', 'Accounts GRNs with no cheque yet that still need one, split by Supply Type.'],
          ['Pending GRNS', 'GRNs not in any Vendor Ageing report. Reads **Pending GRNs at BPAD** once a BPAD register is on file, and then lists the bills the register places at a desk.'],
          ['GRN age from PR to Bank', 'The days each step took, from the PR (indent) to the bank clearing the cheque, for the GRNs of the card pressed over it: **Total GRNS** (where it opens), **BPAD**, **Accounts** or **Pending**. With one measure added under **Measure … to …**, day-range tabs (**0–30 days** to **Above 365 days**) filter it.'],
        ],
      },
    },
    { h: 'Controls' },
    {
      list: [
        '**Location**: **All locations**, or open it and tick one or more branches to see just those, together (the branches ticked on Configuration only, when any are). **All locations** in its list takes the ticks off. An account tied to one branch sees it fixed.',
        '**MSME**: All vendors, **MSME - Eligible**, **MSME - Not Eligible** or **Non-MSME**, by the vendor’s MSME Status in the Vendor Master. Narrows the cards, rows and export.',
        '**Cards** under the head: each shows a count and a ₹ total of **Total Amount** (BPAD cards: the register’s **GRN Amount**). Press one to filter the table; a card with an arrow opens another view. On GRN age from PR to Bank the four cards choose the GRNs it measures instead, and none opens another view. **Back to …** returns to the view you came from.',
        'View filters: Total GRNS has **All / Pending / Moved to accounts**; Accounts has **Status** and **Action**; Cheque Prepared has **Action**, its cards being its other filter; Cheque Not Prepared has **Supply type** and **Action**; BPAD has **Department**, and **Accounts received from** while **Not Integrated in Accounts** is pressed.',
        '**Ageing as of** (Accounts, Cheque Prepared, Cheque Not Prepared) and **Age as of** (BPAD, pending rows): the day a bill with no later date counts its days to, and what the **Uncleared** and **Stale** cards count to. With **Not Integrated in Accounts** pressed, every row’s **Ageing** counts to it. Today unless changed.',
        '**Search vendor, vendor code, GRN, bill or cheque no.** searches both reports’ vendor, code, GRN and bill numbers, and the cheque number.',
        '**Select multiple** (Total GRNS, Accounts and Cheque Prepared) ticks rows to send, receive or forward together.',
        '**Export Excel** opens a list of the sheets the view can download: the view itself (ticked), then one per card. Tick the ones you want, or **Select all**, and press **Download** for one workbook of just those. Search, Location, MSME, **Show by** and the as-of date carry into the file; the other dropdowns do not. With **Show by: Cheques**, the **Cheque Not Prepared**, **Cheque Not Required** and **Payment Not Required** sheets stay one row per GRN, since they have no cheque to list. On Cheque Prepared, the **Uncleared** and **Stale** sheets count to the **Ageing as of** date, which their titles name; so does the **Not Integrated in Accounts** sheet on BPAD, whose Ageing counts to the **Age as of** date. On GRN age from PR to Bank with one measure added, the list adds a sheet per day-range tab, the tab pressed already ticked; the measured spans join the file name.',
        'The sheets follow the tables. The Accounts sheets carry **Warehouse**; **BillHandOverToAcc**, **Ageing (days)** and **Ageing To** (“Cheque date”, or “As of” the **Ageing as of** date); and **Cheque Status** (Cleared, Stale, Uncleared or Returned). The BPAD, Pending GRNs at BPAD and Pending GRNs at GRN Store sheets carry **Age from GRN Date**, and the Not Integrated in Accounts sheet **Ageing** in its place, each worked out as in the table with the **Age as of** date picked on screen.',
      ],
    },
    {
      table: {
        title: 'Cards',
        head: ['Card', 'View', 'What it counts'],
        rows: [
          ['Total GRNS', 'Total GRNS', 'Every GRN, once across uploads.'],
          ['Pending GRNs at GRN Store', 'Total GRNS', 'Pending GRNs the BPAD register has no entry for, or has with a blank Pending With Dept.: not yet finalised at the store. Shown once a register is on file.'],
          ['BPAD', 'Total GRNS, BPAD', 'Register entries matched to GRNs in scope.'],
          ['Pending GRNs at BPAD / Pending GRNs', 'Total GRNS, Pending', 'Not yet in Accounts. With a register, only the bills it places at a desk; the desk cards that follow add up to it.'],
          ['(a desk, e.g. Stores, Audit, Purchase Department)', 'Pending, BPAD', 'Bills pending at that desk, biggest first. On BPAD, the **Accounts** desk opens the Accounts view.'],
          ['Not Integrated in Accounts', 'BPAD', 'Register rows at Accounts whose GRN is in no Vendor Ageing report, counted from the **Accounts received from** date, which shows in the toolbar while the card is pressed. Pressed, the table’s last column is **Ageing**.'],
          ...ACCOUNTS_CARDS.map(([card, counts]) => [card, 'Accounts', counts]),
          ['Cheque Cleared / Uncleared / Stale', 'Cheque Prepared', 'Cheque Prepared, by where the cheque stands with the bank. They do not add up to it. See **Cheque Prepared view** below.'],
          ['Stents / Regular / Not in Vendor Master', 'Cheque Not Prepared', 'Cheque Not Prepared, by the vendor’s Supply Type.'],
          ['Total GRNS / BPAD / Accounts / Pending GRNs at BPAD', 'GRN age from PR to Bank', 'The same counts as on the other views, as the choice of which GRNs the report measures: press one to list its GRNs. None opens another view.'],
          ['All / 0–30 days / 31–60 days / 61–90 days / 91–180 days / 181–365 days / Above 365 days', 'GRN age from PR to Bank', 'With exactly one measure added: the GRNs by how many days that measure took, with their PayableAmount. See **Day-range tabs** below.'],
        ],
      },
    },
    ACCOUNTS_CARDS_NOTE,
    { h: 'Columns' },
    {
      table: {
        title: 'Total GRNS table',
        head: ['Column', 'What it shows'],
        rows: [
          ['Match', '**Pending** (not found in the ageing report) or **Moved to accounts** (found). A GRN whose bill number differs still counts as moved.'],
          ...GRN_REPORT_COLUMNS,
          ['Bill.Amount, Transport Amount, Total Amount, Add.Amount, Ded.Amount', 'The GRN report’s amounts.'],
          ['Age from GRN Date', 'Only after pressing Pending GRNs at GRN Store: days from the GRN Date to the **Age as of** date.'],
          ...AGEING_AMOUNT_COLUMNS,
          ['Cheque No', 'The ageing report’s cheque number, or the one typed over it on the Accounts view, with the earlier one beneath as **Was …**. Read-only here.'],
          ['Cheque Date', 'The ageing report’s ChqDate: the day the cheque was made, not when it cleared. Or the date typed over it, with **Was …** beneath.'],
          ['PaymentDocNo', 'The payment reference, e.g. “Pmt:…”, “ADVP:…”. Or the one typed over it, with **Was …** beneath.'],
          ['Account No', 'The branch’s bank account, from Configuration.'],
          ['Status', 'Where the GRN is now: see **Statuses and actions**. “—” on a pending row.'],
          ['Action', 'What can be done with it next. “—” on a pending row: nothing to hand over yet.'],
        ],
      },
    },
    {
      table: {
        title: 'Pending GRNS / Pending GRNs at BPAD table',
        intro: 'Warehouse to Ded.Amount as in the Total GRNS table, then, once a BPAD register is on file:',
        head: ['Column', 'What it shows'],
        rows: [
          ['Department', 'The register’s Pending With Dept.: the desk that has the bill.'],
          ['BPAD Received Date', 'The day BPAD received the bill.'],
          ['Accounts Received Date', 'The day Accounts received the bill.'],
          ['Age from GRN Date', 'Days from the GRN Date to the Accounts Received Date (at Accounts), to the **Age as of** date (at Stores), or to the BPAD Received Date (any other desk). Press the header to sort.'],
          ['Remarks', '**Not Integrated in Accounts** when the register has the bill at Accounts but no Vendor Ageing report has the GRN.'],
        ],
      },
    },
    ACCOUNTS_GRN_TABLE,
    ACCOUNTS_CHEQUE_TABLE,
    CHEQUE_PREPARED_CARDS,
    {
      table: {
        title: 'BPAD table',
        intro: 'The register’s own rows, in its own order. A GRN split across invoices has a row for each.',
        head: ['Column', 'What it shows'],
        rows: [
          ['Division', 'The branch code, through the matched GRN’s Location.'],
          ['Location', 'The register’s site code, e.g. HTC.'],
          ['WareHouse, Vendor Code, Vendor Name', 'From the register.'],
          ...VENDOR_COLUMNS,
          ['Inv.No., Inv Date, GRN No, GRN Date, GRN Amount, PO Number, PO Date', 'From the register.'],
          ['Pending With Dept.', 'The desk that has the bill.'],
          ['BPAD Received Date, Accounts Received Date', 'When BPAD and Accounts received it.'],
          ['Pending With User/Status, Pend.Reason/Pend Dept', 'Who has it and why it is waiting.'],
          ['Age from GRN Date', 'Days from the register’s GRN Date, by the same desk rule as the Pending table. Press the header to sort.'],
          ['Ageing', 'In place of Age from GRN Date while **Not Integrated in Accounts** is pressed: days from the Accounts Received Date to the **Age as of** date. “—” with no Accounts Received Date. Press the header to sort.'],
        ],
      },
    },
    TURNAROUND_TABLE,
    turnaroundNotes(
      'The four cards over it choose the GRNs listed, and pressing one keeps you on the view: **Total GRNS** (every GRN; the view opens on it), **BPAD** (the GRNs the BPAD register has an entry for), **Accounts**, or **Pending GRNs at BPAD** (**Pending GRNs** with no register on file). The ring marks the card pressed, and **Export Excel** takes its GRNs. The BPAD card counts register rows, so a GRN the register lists twice (a split invoice) is one row here.',
      'A GRN not yet in the Vendor Ageing report has none of the dates its days are counted between, so its days, its **Reached** dates, NetAmt to PayableAmount, Cheque No and PaymentDocNo are “—”. Its Division is the branch code from Configuration, and its Bill No the GRN report’s.',
    ),
    AGE_TABS,
    { h: 'Handing GRNs on' },
    HANDOVER_STEPS,
    HANDOVER_NOTE,
    { h: 'Messages' },
    {
      table: {
        head: ['Message', 'What it means'],
        rows: [
          ['Nothing uploaded yet', 'No GRN report or ageing report is on file. Press **Go to upload**.'],
          ['Matches not found', 'No row fits the filters and search. Clear one.'],
          ['No BPAD register has been matched to this upload yet.', 'Upload BPAD.xlsx on New uploads.'],
          ['The BPAD register on file has no entry for any of these GRNs.', 'They are still at the GRN store: see Pending GRNs at GRN Store.'],
          ['This upload predates the turnaround report.', 'Upload this month’s two reports again to measure it.'],
          ['… N GRN(s) CSD had rejected is/are back in this upload…', 'They read as unsent again; send them to CSD afresh. The old rejection reason is kept.'],
          ['GRN … cannot be taken back: CSD have already approved it…', 'It moved on at CSD; it cannot come back from there.'],
          ['Only GRNs found in the ageing report can go to CSD.', 'A pending GRN has nothing to hand over yet.'],
        ],
      },
    },
  ],
};

const ACCOUNTS = {
  key: 'accounts-department',
  group: 'hospitals',
  title: 'Accounts',
  where: 'GRN Reco › Hospitals',
  screen: 'accounts-department',
  grant: 'Accounts Department',
  path: '/accounts-department',
  lead:
    'Results narrowed to what the Accounts desk works from: the GRNs that reached Accounts, their cheques and hand-overs, and the PR-to-Bank day count. It leaves out the pending half, Total GRNS and BPAD. The top bar calls it **Accounts Department**.',
  blocks: [
    { h: 'Views' },
    {
      table: {
        head: ['View', 'What it lists'],
        rows: [
          ['Accounts', 'Every GRN found in the Vendor Ageing report, with its cheque, CSD and hand-over status. Opens here.'],
          ['Cheque Prepared', 'Accounts GRNs with a cheque prepared, split into **Cheque Cleared**, **Uncleared** and **Stale**. See **Cheque Prepared view** below.'],
          ['Cheque Not Prepared', 'Accounts GRNs with no cheque yet that still need one, split into Stents, Regular and Not in Vendor Master.'],
          ['GRN age from PR to Bank', 'The days each step took, from the PR (indent) to the bank clearing the cheque. With one measure added under **Measure … to …**, day-range tabs (**0–30 days** to **Above 365 days**) filter it.'],
        ],
      },
    },
    { h: 'Controls' },
    {
      list: [
        '**Show by**: **GRNs** (a row per GRN) or **Cheques** (a row per cheque). On Accounts and Cheque Prepared.',
        '**Location**, **MSME** and the search box work as on Results.',
        '**Status**: All statuses, Cheque prepared (opens that view), Cheque not prepared (opens that view), Cheque not required, Payment not required. Not on the two cheque views, which have their own cards.',
        '**Action**: narrows the rows inside the chosen card to one step, from **Send to CSD (ready to send)** to **Sent to Records**. **Cheque cleared**, **Uncleared** and **Stale** are not here: they are the **Cheque Prepared** view’s cards.',
        '**Ageing as of**: the day a bill with no cheque counts its Ageing to, and what the **Uncleared** and **Stale** cards count to; today unless changed.',
        'Each card’s ₹ figure is the GRN report’s **Total Amount** added up.',
        '**Export Excel**: a list of the sheets to tick, the view itself (ticked) and then one per card shown; **Download** writes one workbook of the ticked ones. Search, Location, MSME, Show by and Ageing as of carry into the file. With **Show by: Cheques**, the sheets of bills with no cheque (**Cheque Not Prepared**, **Cheque Not Required**, **Payment Not Required**) stay one row per GRN, since they have no cheque to list. On Cheque Prepared, the **Uncleared** and **Stale** sheets count to the **Ageing as of** date, which their titles name. On GRN age from PR to Bank with one measure added, the list adds a sheet per day-range tab, the tab pressed already ticked.',
      ],
    },
    {
      table: {
        title: 'Cards',
        head: ['Card', 'What it counts'],
        rows: [
          ...ACCOUNTS_CARDS,
          ['Cheque Cleared / Uncleared / Stale', 'On Cheque Prepared: those GRNs by where the cheque stands with the bank. They do not add up to it. See **Cheque Prepared view** below.'],
          ['Stents / Regular / Not in Vendor Master', 'On Cheque Not Prepared: those bills by the vendor’s Supply Type.'],
          ['All / 0–30 days / 31–60 days / 61–90 days / 91–180 days / 181–365 days / Above 365 days', 'On GRN age from PR to Bank, with exactly one measure added: the GRNs by how many days that measure took, with their PayableAmount. See **Day-range tabs** below.'],
        ],
      },
    },
    ACCOUNTS_CARDS_NOTE,
    { h: 'Columns' },
    ACCOUNTS_GRN_TABLE,
    ACCOUNTS_CHEQUE_TABLE,
    CHEQUE_PREPARED_CARDS,
    TURNAROUND_TABLE,
    turnaroundNotes('Only GRNs in Accounts are listed.'),
    AGE_TABS,
    { h: 'Editing cheque details' },
    {
      steps: [
        'On **Accounts** or **Cheque Prepared** shown by **GRNs**, press the pencil in the **Cheque No** cell of a GRN whose cheque is prepared. The **Cheque Prepared** card opens a view of just those GRNs. The same views on Results have it too. It is there only for accounts holding **Edit cheque details**.',
        'In **Edit cheque details**, change **Cheque No**, **Cheque Date** or **PaymentDocNo**; clear a field to blank it, but leave at least one of the three filled in. **Save** stays disabled until something has changed, and while all three are blank; **Cancel** closes without saving.',
        'Press **Save**. A date that is not a real one is refused: “Cheque Date” must be a real date, or empty to clear it.',
      ],
    },
    {
      list: [
        '**Earlier values**: under a value that was typed over, a muted line reads **Was …** with the value before it (**Was blank** when there was none); point at it to see who changed it and when. The dialog’s **Earlier values** list has every change in full, newest first.',
        'The new values are what everything else uses: the **Ageing** column (BillHandOverToAcc to the Cheque Date), the grouping on **Show by: Cheques**, **Acc to Cheque** on GRN age from PR to Bank, the bank statement match on Cheque No, the **Cheque Cleared**, **Uncleared** and **Stale** cards, the CS Department row’s cheque, and the exports. An edit never moves a GRN off the **Cheque Prepared** card.',
        '**Cheque Prepared only**: a GRN with no cheque prepared is not edited here — it waits for the ageing report. **Cheque Not Prepared** leaves out the three columns, and a save that would blank all three is refused: “Leave at least one of Cheque No, Cheque Date and PaymentDocNo filled in: with all three blank the GRN is no longer Cheque Prepared.”',
        'The next Vendor Ageing upload keeps the typed-over values while it still has a cheque prepared for the GRN; what the report said stays visible as **Was …**. If the report drops the cheque (all three blank, a cheque cancelled at source), the report wins and the GRN moves to **Cheque Not Prepared**.',
        'Needs the **Edit cheque details** tick box on User management, under Hospitals. Administrators hold it. Without it the three columns are read-only. **Show by: Cheques** and Total GRNS are always read-only.',
        'Every save is on Activity logs as **Edited cheque details**, under Date corrections, with each change as “Cheque no: before → after”.',
      ],
    },
    { h: 'Handing GRNs on' },
    HANDOVER_STEPS,
    HANDOVER_NOTE,
    {
      p: '**Nothing uploaded yet** means no GRN report or ageing report is on file: once both are uploaded, the GRNs that reached accounts show up here.',
    },
  ],
};

/*
 * OP Pharmacy: the hospital screens over again, against the pharmacies' own
 * files, with their own rules.
 */

/** The pharmacy GRN Purchase report's columns, as the pharmacy tables show them. */
const PH_GRN_COLUMNS = [
  ['GRN No', 'The GRN Purchase report’s FeedNo. Stays put while the table scrolls sideways.'],
  ['GRN Date', 'FeedDate.'],
  ['Purchase Type', 'Type: Cash or Credit.'],
  ['Unit', 'MainLocation: the pharmacy unit. A GRN is its number **and** its unit.'],
  ['Vendor', 'Name.'],
  ['Vendor Code', 'Code. Point at it for the FocusCode.'],
  ...VENDOR_COLUMNS,
];

const PH_ACCOUNTS_GRN_TABLE = {
  table: {
    title: 'Accounts table, shown by GRNs (also Cheque Prepared and Cheque Not Prepared)',
    head: ['Column', 'What it shows'],
    rows: [
      ['Division', 'The Vendor Age report’s DivisionCode.'],
      ['GRN No', 'FeedNo.'],
      ['Unit', 'MainLocation.'],
      ['GRN Date', 'FeedDate.'],
      ['Bill No, Bill Date', 'InvNo and InvDate.'],
      ['Vendor, Vendor Code', 'Name and Code (point at the code for the FocusCode).'],
      ...VENDOR_COLUMNS,
      ['Focus doc_no', 'The Vendor Age report’s GRNDoc, e.g. PSE/26-27/HE00184.'],
      ...AGEING_AMOUNT_COLUMNS.slice(1),
      ['Cheque No', 'The Vendor Age report’s ChequeNo, or the one typed over it. Under a value that was typed over, a muted line reads **Was …** with the earlier value, or **Was blank**; point at it for who changed it and when. The pencil beside it shows on the GRNs whose cheque is prepared (the **Cheque Prepared** card’s rows; not cash payments), on **Accounts** and **Cheque Prepared** shown by **GRNs**, on Ph-Accounts and Pharmacy Results alike, for accounts holding **Ph-Edit cheque details**. Not on Cheque Not Prepared, which leaves out these three columns.'],
      ['Cheque Date', 'The Vendor Age report’s ChqDate, or the date typed over it, with the earlier one beneath as **Was …**. Not on Cheque Not Prepared.'],
      ['PaymentDocNo', 'The Vendor Age report’s PaymentDocNo, or the one typed over it, with the earlier one beneath as **Was …**. Not on Cheque Not Prepared.'],
      ['Accounts Received Date', 'The BPAD bill status’s Accounts Received Date: the day the bill reached Accounts. The pharmacy Vendor Age report has no BillHandOverToAcc, so this date takes its place.'],
      ['Ageing', 'Days from the Accounts Received Date to the Cheque Date, or to the **Ageing as of** date when there is no cheque yet. Negative when the cheque came before the bill reached Accounts. “—” with no Accounts Received Date. Press the header to sort.'],
      ['Status, Action', 'See **Statuses and actions**.'],
    ],
  },
};

const PH_ACCOUNTS_CHEQUE_TABLE = {
  table: {
    title: 'Accounts table, shown by Cheques (also Cheque Prepared)',
    intro:
      'A row per cheque within a unit, on Accounts and on Cheque Prepared. Not offered while Status is Cheque not prepared, Cheque not required, Payment not required or Cash payments.',
    head: ['Column', 'What it shows'],
    rows: [
      ['Division, Unit, Vendor, Vendor Code, vendor columns', 'As in the GRNs table, from the cheque’s first bill.'],
      ['Cheque No', 'The cheque, with how many GRNs it pays under it.'],
      ['Cheque Date', 'The Vendor Age report’s ChqDate.'],
      ['Cheque Amount', 'Every PayableAmount the cheque pays, added up.'],
      ['PaymentDocNo', 'The payment reference.'],
      ['Account No', 'The branch’s Account number on Ph-Configuration.'],
      ['Cleared On', 'The value date the bank paid the cheque out, from the bank statement. Blank if no statement has it, or it was returned.'],
      ['Accounts Received Date, Ageing', 'As in the GRNs table, from the cheque’s first bill.'],
      ['Status, Action', 'See **Statuses and actions**.'],
    ],
  },
};

const PH_TURNAROUND_TABLE = {
  table: {
    title: 'GRN age from GRN to Bank: Days taken',
    intro:
      'Counted from the GRN: a pharmacy purchase has no PR, PO or Security step. **GRN** is the InvDate; **Audit** and **Accounts** are the BPAD Received and Accounts Received Dates (blank for a unit with no BPAD on file); **Cheque** is the ChqDate; the CSD and Accounts steps are the days they were done here; **Cheque Clearance** is the bank statement’s.',
    head: ['Column', 'From → to'],
    rows: [
      ['GRN to Audit', 'GRN → Audit.'],
      ['Audit to Acc', 'Audit → Accounts.'],
      ['Acc to Cheque', 'Accounts → Cheque.'],
      ['CSD Queue', 'Cheque → Sent to CSD.'],
      ['CSD Received', 'Sent to CSD → CSD received.'],
      ['CSD Approved', 'CSD received → CSD approved.'],
      ['Moved To Accounts', 'CSD approved → moved to accounts.'],
      ['Accounts Received', 'Moved to accounts → Accounts received.'],
      ['Cheque Forwarded', 'Accounts received → forwarded.'],
      ['Cheque Clearance', 'CSD approved → cleared by the bank.'],
      ['Total', 'GRN to the furthest step this GRN has reached, CSD hand-over included.'],
    ],
  },
};

/** The pharmacy GRN age view's notes, on Pharmacy Results and Ph-Accounts alike. */
const PH_TURNAROUND_NOTES = {
  list: [
    'Particulars before the days: Division, GRN No, Bill No (the Vendor Age BillNo), Bill Date (InvDate), Vendor, Vendor Code, the vendor columns, NetAmt to PayableAmount, Cheque No, PaymentDocNo.',
    'The steps, **Measure … to …** and **Show all stages**, the CSD-steps-off changes and administrators’ **Edit** work as on Results.',
    'With exactly one measure added, tabs under it split the GRNs by that measure’s days, as on Results, from **0–30 days** to **Above 365 days** (see **Day-range tabs** below); with two or more they are hidden. **Export Excel** then offers a sheet per range, the tab pressed already ticked.',
  ],
};

const PH_UPLOAD = {
  key: 'ph-upload',
  group: 'pharmacy',
  title: 'Pharmacy Uploads',
  where: 'GRN Reco › OP Pharmacy',
  screen: 'ph-upload',
  grant: 'Pharmacy Uploads',
  path: '/op-pharmacy/upload',
  lead:
    'Where the pharmacies’ files go in: the GRN Purchase report, the Vendor Age report, the BPAD current bill status and the bank statement. They are kept apart from the hospitals’ files, in tables of their own.',
  blocks: [
    { h: 'How to upload' },
    {
      steps: [
        'Make sure every unit has its branch on **Ph-Configuration**: without one, nothing of that unit can be matched.',
        'Drop each file on its box, or press the box to browse. A box takes several files; each pick adds to it.',
        'Check the line above the button, e.g. **Both reports ready**.',
        'Press **Upload and reconcile**. It can take up to a minute.',
        'The page says **Stored.** with what each file came to, and offers **Open Pharmacy Results**.',
      ],
    },
    {
      table: {
        title: 'The four boxes',
        intro: 'Every box is optional, but an upload needs at least one file. Only the first sheet is read; the header must be in the first 30 rows. 100 MB a file, 300 MB an upload.',
        head: ['Box', 'What it takes', 'Files'],
        rows: [
          ['Pharmacy GRN Purchase Report', 'The pharmacy purchase register, e.g. “01. GRN Purchase.xlsx”.', 'Up to 12'],
          ['Pharmacy BPAD Bill Status — optional', 'The BPAD current bill status, e.g. “02. BPAd current bill status.xls”.', 'Up to 3'],
          ['Pharmacy Vendor Age Report', 'The pharmacies’ ageing export, e.g. “00. Vendor Age report - Pharmacies.xlsx”.', 'Up to 12'],
          ['Pharmacy Bank Statement — optional', 'The HDFC statement, read as on New uploads.', 'Up to 12'],
        ],
      },
    },
    { h: 'Columns the files must have' },
    {
      note: 'In the three pharmacy reports, case and spaces in a header are ignored (“Main Location” = “MainLocation”); full stops, slashes and underscores still count.',
    },
    {
      table: {
        title: 'GRN Purchase report',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['FeedNo', 'Yes', 'The GRN number (GRN No). Rows without it, totals included, are skipped.'],
          ['InvNo', 'Yes', 'The bill number (Bill No), checked against the Vendor Age BillNo.'],
          ['NetAmt', 'Yes', 'The GRN amount (GRN Amount), and the ₹ on most cards.'],
          ['Type', 'Yes', 'Purchase Type: Cash or Credit. Cash makes a cash bill.'],
          ['Code (or PM Code)', 'Yes', 'The vendor code. Matches BPAD rows and finds the vendor in the Vendor Master.'],
          ['MainLocation (or Unit Name)', 'Yes', 'The unit. Must equal a branch’s **Unit name (HIS)** on Ph-Configuration.'],
          ['FeedDate', 'No', 'The GRN date.'],
          ['InvDate', 'No', 'The bill date; also the GRN step of GRN age.'],
          ['FocusCode', 'No', 'The vendor’s FOCUS code, used for the Vendor Master when Code is not found there.'],
          ['Name', 'No', 'The vendor.'],
          ['GstIn, TotTaxable, CGst, SGst, IGSt, TcsAmt', 'No', 'Stored; not shown.'],
        ],
      },
    },
    {
      table: {
        title: 'Vendor Age report',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['GRNDoc', 'Yes', 'Shown as Focus doc_no. The GRN number is its third “/” part: PSE/26-27/HE00184 gives HE00184.'],
          ['BillNo', 'Yes', 'Checked against InvNo; a difference reads “Bill No differs”.'],
          ['VendorName', 'Yes', 'The vendor.'],
          ['DivisionCode', 'Yes', 'Shown as Division. Must equal a branch’s **Branch code (Focus)**.'],
          ['GRN_NO', 'No', 'Read only when GRNDoc is empty.'],
          ['NetAmt, AdjPurReturn, AdjustedJV, TDSJV, PayableAmount', 'No', 'The amounts on the Accounts views. A blank PayableAmount is worked out from the others.'],
          ['PaymentDocNo, ChequeNo, ChqDate', 'No', 'Any one filled means a cheque is prepared. ChqDate is the Cheque step of GRN age.'],
          ['Division, VendorCode, BillDate, Cheque_ClearanceDate, PaymentAmt, AdvancePaymentAmt, balance', 'No', 'Stored.'],
        ],
      },
    },
    {
      table: {
        title: 'BPAD current bill status',
        head: ['Header', 'Required', 'What it is'],
        rows: [
          ['GRN No', 'Yes', 'Matched to FeedNo.'],
          ['Vendor Code', 'Yes', 'Matched to the GRN’s Code.'],
          ['GRN Amount', 'Yes', 'The amount on the BPAD cards.'],
          ['Location', 'In effect', 'Must equal the GRN’s branch’s **Location (BPAD)**.'],
          ['Sl.No., WareHouse, Vendor Name, Inv.No., Inv.Date, GRN Date, PO Number', 'No', 'Shown on the BPAD view.'],
          ['Pending With Dept.', 'No', 'The desk that has the bill. “Accounts…” means it is at Accounts.'],
          ['BPAD Received Date., Accounts Received Date.', 'No', 'The Audit and Accounts steps of GRN age (time of day dropped).'],
          ['Pending With User/Status', 'No', 'Who has it; “cash” here, at the Accounts desk, makes it Cheque Not Required.'],
          ['Pend.Reason/Pend Dept', 'No', 'Why it is waiting.'],
        ],
      },
    },
    { h: 'How the files are matched' },
    {
      list: [
        '**A GRN is its number plus its unit**: HE00184 at Secunderabad and HE00184 at Malakpet are two GRNs. A cheque number likewise counts within its unit.',
        '**Vendor Age**: a row matches a GRN only when its DivisionCode and the GRN’s MainLocation are the **Branch code (Focus)** and **Unit name (HIS)** of one branch on Ph-Configuration.',
        '**BPAD**: a row matches when its Location is that branch’s **Location (BPAD)**, its Vendor Code is the GRN’s Code and its GRN No is the FeedNo. A GRN of a covered unit with no BPAD row reads as at the GRN store.',
        '**BPAD comes first**: once a BPAD status is on file for a unit, its GRN counts as in Accounts only when BPAD has the bill at the Accounts desk **and** the Vendor Age report lists it.',
        'All or nothing, and the latest upload wins: a GRN, Vendor Age row, BPAD row or bank transaction uploaded again replaces its earlier copy. Cheque No, Cheque Date and PaymentDocNo typed over on the Accounts rows are kept on the new row while the report still has the GRN as Cheque Prepared; a report that drops the cheque wins.',
      ],
    },
    { h: 'Messages' },
    {
      table: {
        head: ['Message', 'What to do'],
        rows: [
          ['This does not look like the GRN Purchase report - could not find a header row containing FeedNo, InvNo and NetAmt.', 'Wrong file in the box, or the header is not on the first sheet within 30 rows. The same message names the headers for the other files.'],
          ['Required column(s) missing - Type, Code and MainLocation…', 'Export the report with those columns.'],
          ['Required column missing - DivisionCode…', 'Export the Vendor Age report with DivisionCode.'],
          ['The Vendor Age report cannot be matched: its DivisionCode is …', 'Add or correct that branch’s Branch code (Focus) on Ph-Configuration and upload again. Nothing was stored.'],
          ['The BPAD bill status cannot be matched: Ph-Configuration has no branch with a Location (BPAD) for MainLocation …', 'Fill in Location (BPAD) for the unit on Ph-Configuration and upload again.'],
          ['… has Location (BPAD) “…”, but no row in the BPAD bill status has that Location.', 'The Location (BPAD) is mistyped, or two branches’ look swapped. Correct it and upload again.'],
          ['… GRNs have a MainLocation (…) with no branch on Ph-Configuration…', 'After upload: add the branch and they are matched at once.'],
        ],
      },
    },
  ],
};

const PH_RESULTS = {
  key: 'ph-results',
  group: 'pharmacy',
  title: 'Pharmacy Results',
  where: 'GRN Reco › OP Pharmacy',
  screen: 'ph-results',
  grant: 'Pharmacy Results',
  path: '/op-pharmacy/results',
  lead:
    'Every pharmacy GRN, once per unit, matched to the Vendor Age report, the BPAD bill status and the bank statement. A GRN is **Pending** when no Vendor Age row matches it through a configured branch, or when BPAD does not have its bill at the Accounts desk; otherwise it has **Moved to accounts**.',
  blocks: [
    { h: 'Views' },
    {
      table: {
        head: ['View', 'What it lists'],
        rows: [
          ['Total GRNS', 'Every pharmacy GRN in scope, pending and moved together.'],
          ['BPAD', 'The BPAD bill status’s own entries that matched a GRN.'],
          ['Accounts', 'GRNs that BPAD has at the Accounts desk (or whose unit has no BPAD on file) and the Vendor Age report lists.'],
          ['Cheque Prepared', 'Accounts GRNs with a cheque prepared (not cash payments), split into **Cheque Cleared**, **Uncleared** and **Stale**. See **Cheque Prepared view** below.'],
          ['Cheque Not Prepared', 'Accounts GRNs with no cheque, not cash, not exempt, PayableAmount ₹1 or more.'],
          ['Pending GRNS', 'GRNs not in Accounts. Reads **Pending GRNs at BPAD** once a BPAD status is on file, listing the bills it places at a desk.'],
          ['Sent, held before Accounts', 'GRNs sent to CSD or Records while in Accounts that a later BPAD status no longer has at Accounts. Listed only while there are any. Each can still be received, sent on or taken back.'],
          ['GRN age from GRN to Bank', 'The days each step took, from the GRN to the bank clearing the cheque. With one measure added under **Measure … to …**, day-range tabs (**0–30 days** to **Above 365 days**) filter it.'],
        ],
      },
    },
    { h: 'Controls' },
    {
      list: [
        '**Location** lists the branches’ Unit names; **MSME**, **Show by** and the search work as on Results. The search also finds FocusCode and GRNDoc.',
        '**Status** adds **Cash payments**; **Action**, **Supply type**, **Department** and **Accounts received from** work as on Results.',
        'Cards’ ₹ figures are the GRN Purchase report’s **NetAmt** (BPAD cards: the file’s **GRN Amount**). A card with an arrow opens another view.',
        '**Ageing as of** (Accounts, Cheque Prepared, Cheque Not Prepared) and **Age as of** (BPAD, Pending GRNs at BPAD, and Total GRNS after pressing Pending GRNs at GRN Store or choosing Pending at BPAD): the day a bill with no later date counts its days to, as on Results. Today unless changed. **Stale** in Status, and the Cheque Prepared view’s **Uncleared** and **Stale** cards, count to it too.',
        '**Export Excel** lists the view and a sheet per card to tick, as on Results, and names its file OP_Pharmacy_<view>.xlsx, adding the card’s name when one card’s sheet is downloaded alone, the spans picked on the GRN age view, and Cheque_View when a ticked sheet is one row per cheque. Search, Location, MSME and the as-of date carry into the file. On the GRN age view with one measure added, the list adds a sheet per day-range tab, the tab pressed already ticked.',
        'The sheets follow the tables, as on Results. The Accounts sheets carry **Accounts Received Date**, **Ageing (days)** and **Ageing To**, and **Bank** (Cleared, Stale, Uncleared or Returned). The BPAD, Pending GRNs at BPAD and GRN Store sheets carry **Age from GRN Date**, and the Not Integrated in Accounts sheet **Ageing** in its place, its title naming the as-of date. Each is worked out as in the table, with the as-of date picked on screen.',
        'No bank statement on file: cheques show as prepared and none as cleared until one is uploaded.',
      ],
    },
    {
      table: {
        title: 'Cards',
        intro: 'As on Results, with these differences:',
        head: ['Card', 'What it counts'],
        rows: [
          ['Pending GRNs at GRN Store', 'Pending GRNs with no BPAD desk (no BPAD entry, or a blank desk).'],
          ['Cash Payments', 'Purchase Type Cash with no cheque number, kept apart from the cheque cards; the tooltip says how many are paid.'],
          ['Accounts', 'At Accounts in BPAD, and in the Vendor Age report. Cheque Prepared, Cash Payments, Cheque Not Prepared and the two Not Required halves add up to it.'],
          ['Not Integrated in Accounts', 'BPAD rows at the Accounts desk whose GRN the Vendor Age report does not list under the unit’s Branch code. Pressed, the table’s last column is **Ageing**, as on Results.'],
        ],
      },
    },
    { h: 'Columns' },
    {
      table: {
        title: 'Total GRNS table (also Sent, held before Accounts)',
        head: ['Column', 'What it shows'],
        rows: [
          ['Division', 'The Vendor Age report’s DivisionCode, or the configured Branch code of the row’s branch.'],
          ...PH_GRN_COLUMNS,
          ['Bill No', 'InvNo, with InvDate under it.'],
          ['GRN Amount', 'NetAmt in the GRN Purchase report.'],
          ['Age from GRN Date', 'Only after pressing Pending GRNs at GRN Store (days from the GRN Date to the **Age as of** date), or with **Pending at BPAD** chosen in the toolbar’s filter (by the Pending GRNS table’s desk rule). Press the header to sort.'],
          ['Match', '**Pending** or **Moved to accounts**. Under it: **At <desk> in BPAD** or **Not in BPAD yet** when BPAD holds a listed bill back; **Bill No differs** when the bill numbers disagree.'],
          ['Focus doc_no', 'The Vendor Age report’s GRNDoc.'],
          ['PayableAmount', 'From the Vendor Age report, worked out when blank.'],
          ['Cheque No', 'ChequeNo with ChqDate under it, or **Cash payment** / **Cash — not yet paid**.'],
          ['Cleared On', 'The value date the bank paid the cheque out.'],
          ['BPAD Desk', 'The latest BPAD row’s Pending With Dept., with Pending With User/Status under it; **Not in BPAD** when the BPAD on file has no desk for it.'],
          ['Status, Action', 'See **Statuses and actions**. “—” on a pending GRN never sent.'],
        ],
      },
    },
    {
      table: {
        title: 'Pending GRNS table',
        head: ['Column', 'What it shows'],
        rows: [
          ['Division', 'The branch’s code on Ph-Configuration.'],
          ...PH_GRN_COLUMNS,
          ['Bill No, Bill Date', 'InvNo and InvDate.'],
          ['GRN Amount', 'NetAmt.'],
          ['Pending With Dept., Pending With User/Status, BPAD Received Date, Accounts Received Date', 'Once a BPAD status is on file: from its latest row for the GRN.'],
          ['Age from GRN Date', 'Once a BPAD status is on file: days from the GRN Date to the Accounts Received Date (at Accounts), to the **Age as of** date (at Stores), or to the BPAD Received Date (any other desk). Press the header to sort.'],
        ],
      },
    },
    PH_ACCOUNTS_GRN_TABLE,
    PH_ACCOUNTS_CHEQUE_TABLE,
    CHEQUE_PREPARED_CARDS,
    {
      table: {
        title: 'BPAD table',
        head: ['Column', 'What it shows'],
        rows: [
          ['Division', 'The branch’s code on Ph-Configuration.'],
          ['GRN No', 'The file’s GRN No.'],
          ['Unit', 'The unit the bill’s GRN belongs to.'],
          ['Location', 'The file’s Location code.'],
          ['WareHouse, Vendor Code, Vendor Name', 'From the file.'],
          ...VENDOR_COLUMNS,
          ['Inv.No., Inv Date, GRN Date, GRN Amount, PO Number', 'From the file.'],
          ['Pending With Dept.', 'The desk that has the bill.'],
          ['BPAD Received Date, Accounts Received Date', 'When BPAD and Accounts received it.'],
          ['Pending With User/Status, Pend.Reason/Pend Dept', 'Who has it and why it is waiting.'],
          ['Age from GRN Date', 'Days from the file’s GRN Date, by the same desk rule as the Pending GRNS table. Press the header to sort.'],
          ['Ageing', 'In place of Age from GRN Date while **Not Integrated in Accounts** is pressed: days from the Accounts Received Date to the **Age as of** date. “—” with no Accounts Received Date. Press the header to sort.'],
          ['Remarks', '**Not Integrated in Accounts** when BPAD has it at Accounts but the Vendor Age report does not list it.'],
        ],
      },
    },
    PH_TURNAROUND_TABLE,
    PH_TURNAROUND_NOTES,
    AGE_TABS,
    { h: 'Handing GRNs on' },
    {
      p: 'As on Results (see **Statuses and actions**), with two differences: a cash bill cannot go to CSD (send it to Records), and an action covers the GRNs of the same unit on the same cheque.',
    },
  ],
};

const PH_ACCOUNTS = {
  key: 'ph-accounts-department',
  group: 'pharmacy',
  title: 'Ph-Accounts',
  where: 'GRN Reco › OP Pharmacy',
  screen: 'ph-accounts-department',
  grant: 'Ph-Accounts',
  path: '/op-pharmacy/accounts-department',
  lead:
    'Pharmacy Results narrowed to the Accounts views, without the pending half: what the Accounts desk works from for OP Pharmacy.',
  blocks: [
    {
      table: {
        title: 'Views',
        head: ['View', 'What it lists'],
        rows: [
          ['Accounts', 'At Accounts in BPAD, and in the Vendor Age report. Opens here.'],
          ['Cheque Prepared', 'Accounts GRNs with a cheque prepared (not cash payments), by **Cheque Cleared**, **Uncleared** and **Stale**.'],
          ['Cheque Not Prepared', 'Accounts GRNs with no cheque yet, by Supply Type.'],
          ['Sent, held before Accounts', 'Handed over while in Accounts, now held back by a later BPAD status. Only while there are any.'],
          ['GRN age from GRN to Bank', 'The days each step took, from the GRN to the bank. With one measure added under **Measure … to …**, day-range tabs (**0–30 days** to **Above 365 days**) filter it.'],
        ],
      },
    },
    {
      p: 'The cards, controls, columns and actions are Pharmacy Results’ Accounts views, described there.',
    },
    {
      p: 'The pencil in **Cheque No** and the **Edit cheque details** dialog work as on the hospital Accounts screen (see **Editing cheque details** there): on **Accounts** and **Cheque Prepared** shown by **GRNs**, on the GRNs whose cheque is prepared (the **Cheque Prepared** card’s rows; not cash payments), for accounts holding **Ph-Edit cheque details**, which administrators hold. **Cheque Not Prepared** leaves out the three columns. A cash purchase keeps its Cheque No: without one it is a cash payment. The earlier values stay beneath as **Was …**, the next Vendor Age upload keeps the typed-over values while it still has the GRN as Cheque Prepared, and each save is on Activity logs as **Edited pharmacy cheque details**. Pharmacy Results’ Accounts view has the same pencil.',
    },
    PH_ACCOUNTS_GRN_TABLE,
    PH_ACCOUNTS_CHEQUE_TABLE,
    CHEQUE_PREPARED_CARDS,
    PH_TURNAROUND_TABLE,
    PH_TURNAROUND_NOTES,
    AGE_TABS,
  ],
};

const PH_CONFIG = {
  key: 'ph-config',
  group: 'pharmacy',
  title: 'Ph-Configuration',
  where: 'GRN Reco › OP Pharmacy',
  screen: 'ph-config',
  grant: 'Ph-Configuration',
  path: '/op-pharmacy/config',
  lead:
    'One row per pharmacy branch, naming it as each file does. The pharmacies are matched only through these rows, so a unit with no branch here is matched to nothing. It also holds OP Pharmacy’s own **CSD steps** switch.',
  blocks: [
    {
      table: {
        title: 'Branch table',
        intro: 'Ticked branches first, then by code.',
        head: ['Column', 'What it is'],
        rows: [
          ['In scope', 'Tick box. Narrows the pharmacy figures, for everyone, to the ticked branches; nothing ticked shows every row.'],
          ['Branch code (Focus)', 'The Vendor Age report’s DivisionCode, e.g. PSE. Required and unique.'],
          ['Unit name (HIS)', 'The GRN Purchase report’s MainLocation, e.g. Secunderabad: the whole unit name, not a part of it. Required.'],
          ['Location (BPAD)', 'The BPAD bill status’s Location, e.g. SBD1. Without it, none of the unit’s GRNs match a BPAD row.'],
          ['Account number', 'The account on the bank statement; only digits are kept. Cheques are matched only to that account’s statements.'],
          ['Action', '**Edit** and **Remove**.'],
        ],
      },
    },
    {
      list: [
        '**New branch** opens the form (Branch code (Focus), Unit name (HIS), Location (BPAD), Account number); press **Add branch**.',
        'Adding, removing, or changing a branch’s Branch code or Unit name re-matches every GRN on file to the Vendor Age report at once, and says how many moved. A change to Location (BPAD) takes effect when the BPAD file is uploaded again.',
        'Removing a branch sends the GRNs matched through it back to pending. Nothing uploaded is deleted; adding it again matches them again.',
        '**CSD steps on / off** works as on Configuration, for the OP Pharmacy CSD queue only.',
      ],
    },
  ],
};

const CSD = {
  key: 'csd',
  group: 'grn',
  title: 'CS Department',
  where: 'GRN Reco',
  screen: ['csd', 'ph-csd'],
  grant: 'Hospital CSD or OP Pharmacy CSD',
  path: '/csd',
  lead:
    'The queue of GRNs handed to CSD with **Send to CSD**, one row per GRN, each keeping its details as they stood when it was sent. CSD acknowledge each bill, approve or reject it, and move approved bills back to Accounts.',
  blocks: [
    { h: 'Working the queue' },
    {
      steps: [
        'Pick the queue in **Select View**: **Hospital CSD** or **OP Pharmacy CSD** (only the ones your account holds).',
        'In **Action**, move each GRN to its next stage: **Queued → Received → Approved** or **Rejected → Moved to accounts**.',
        'Choosing **Rejected** asks for a **Reason for rejection** (up to 1000 characters). It goes back to Accounts with the GRN, so write what has to be put right.',
        '**Sent back** takes a GRN off the queue while it is Queued or Received; it returns to Accounts as never sent. It asks first.',
      ],
    },
    {
      note:
        'A move applies to the whole cheque: every other GRN on the same cheque number (for OP Pharmacy, in the same unit) that can make the same move moves with it, whatever the filters show. Rejected and Moved to accounts are final here.',
    },
    {
      list: [
        '**Show by**: **GRNs** or **Cheques** (a row per cheque).',
        '**Location**: All locations, or tick one or more branches, as on Results. An account tied to one branch sees only that branch.',
        '**Cards**: **Queued**, **Received**, **Approved**, **Rejected**, each with a count and the ₹ PayableAmount. Press one to show only that stage; **All stages** in the stage filter goes back.',
        '**MSME**, the stage filter (with **Moved to accounts**) and the search narrow the rows.',
        '**Select multiple**: tick rows, then **Move N to…** or **Sent back N**. Ticking a row ticks the rest of its cheque on the page.',
        '**Export Excel**: a list of sheets to tick, **All stages** and one per stage, with the stage on screen ticked; **Download** writes one workbook of the ticked ones. Each holds every row matching the search, Location, MSME and Show by, not only this page.',
        'Administrators have **Delete** on a GRN that is Approved, Rejected or Moved to accounts: it removes the hand-over and its record. Cannot be undone.',
        'If a side’s CSD steps are switched off on Configuration or Ph-Configuration, its queue is hidden from everyone.',
      ],
    },
    {
      table: {
        title: 'Stages',
        head: ['Stage', 'Meaning', 'Can move to'],
        rows: [
          ['Queued', 'Sent to CSD, not yet acknowledged.', 'Received'],
          ['Received', 'CSD have the bill.', 'Approved or Rejected'],
          ['Approved', 'Cleared by CSD.', 'Moved to accounts'],
          ['Rejected', 'Sent back with a reason. Final; it reads as unsent again once an upload carries the GRN.', '—'],
          ['Moved to accounts', 'Handed back to Accounts, who then receive it and send it on. The status then shows how far Accounts have got, e.g. Accounts received, Sent to Bank.', '—'],
        ],
      },
    },
    { h: 'Columns' },
    {
      table: {
        title: 'Queue table, shown by GRNs',
        intro: 'Report columns are as they stood when the GRN was sent; the vendor columns are read live from the Vendor Master. Newest hand-over first.',
        head: ['Column', 'What it shows'],
        rows: [
          ['Division', 'The ageing report’s DivisionCode.'],
          ['GRN No', 'The GRN number. Stays put while the table scrolls sideways.'],
          ['Unit', 'OP Pharmacy only: the GRN Purchase report’s MainLocation.'],
          ['GRN Date, Bill No, Bill Date, Vendor, Vendor Code', 'From the GRN report.'],
          ...VENDOR_COLUMNS,
          ...AGEING_AMOUNT_COLUMNS.map(([c, t]) => (c === 'Focus doc_no' ? [c, 'The ageing report’s GRN_NO (OP Pharmacy: the Vendor Age report’s GRNDoc).'] : [c, t])),
          ['Status', 'The stage, or after Moved to accounts how far Accounts have got. A rejected GRN shows its reason under it; one rejected on an earlier hand-over shows **Rejected before …**.'],
          ['Queue Date', 'When Send to CSD was pressed.'],
          ['Received Date, Approved Date, Rejected Date, Moved To Accounts Date', 'When the GRN first reached each stage; point at a date for the time. “—” if never.'],
          ['Action', 'The stage picker, **Sent back**, and **Delete** for administrators.'],
        ],
      },
    },
    {
      table: {
        title: 'Queue table, shown by Cheques',
        intro: 'A row per cheque (OP Pharmacy: per cheque within a unit). Hand-overs with no cheque number are not listed.',
        head: ['Column', 'What it shows'],
        rows: [
          ['Cheque No', 'The cheque, with how many GRNs it pays under it.'],
          ['Cheque Date', 'The day the cheque was made.'],
          ['Cheque Amount', 'The PayableAmount of every hand-over on the cheque, added up.'],
          ['PaymentDocNo', 'The payment reference.'],
          ['Account No', 'The branch’s bank account, from Configuration or Ph-Configuration.'],
          ['Division, Vendor, vendor columns, Status, stage dates, Action', 'As in the GRNs table, from the cheque’s newest matching hand-over.'],
        ],
      },
    },
    { h: 'Messages' },
    {
      table: {
        head: ['Message', 'What it means'],
        rows: [
          ['Nothing sent to CSD yet', 'Nothing has been handed over to this queue. GRNs arrive from Results, Accounts, Pharmacy Results or Ph-Accounts.'],
          ['Nothing is queued (or received, approved…)', 'No GRN is at the stage chosen.'],
          ['A GRN marked … can only be moved to …', 'Stages go one way, one step at a time.'],
          ['A reason is required when rejecting a GRN.', 'Type the reason before pressing Reject.'],
          ['GRN … cannot be taken back: CSD have already approved it.', 'Only Queued or Received GRNs can be sent back.'],
          ['The CSD steps are switched off in Configuration…', 'The queue is off; reload the page. Accounts receive GRNs directly meanwhile.'],
        ],
      },
    },
  ],
};

const CONFIG = {
  key: 'config',
  group: 'hospitals',
  title: 'Configuration',
  where: 'GRN Reco › Hospitals',
  screen: 'config',
  grant: 'Configuration',
  path: '/config',
  lead:
    'What each hospital branch is called in each file, which branches the Results and CS Department screens are narrowed to, and the hospitals’ **CSD steps** switch. Every setting here applies to everyone, not only to you.',
  blocks: [
    { h: 'Branches' },
    {
      steps: [
        'Press **New branch**, fill in the form and press **Add branch**. A new branch starts unticked.',
        'Tick **In scope** on the branches the screens should show. It saves the moment you click.',
        'Use **Edit** to change a branch, or **Remove** to delete it (it asks first). Removing a branch deletes no GRN; rows just stop being narrowed to it.',
      ],
    },
    {
      table: {
        title: 'Branch table',
        intro: 'Ticked branches come first, then the rest by branch code.',
        head: ['Column', 'What it shows'],
        rows: [
          ['In scope', 'Tick box, reading **In scope** or **Not applied**. With nothing ticked, the screens show every row.'],
          ['Branch code', 'The Vendor Ageing report’s DivisionCode for this branch, e.g. SE1.'],
          ['Location', 'Enough of the GRN report’s Location to pick this branch out, e.g. SECUNDERABAD. Also fills the Location filters and the Branch access list on User management.'],
          ['Location (BPAD)', 'The BPAD register’s Location for this branch, e.g. SBD. Once set, a register row is kept for this branch’s GRNs only when its Location matches. Applies to registers uploaded afterwards. “—” when blank.'],
          ['Account number', 'The bank account this branch’s bank statement is for. With ticked branches carrying one, a cheque counts as cleared only on those accounts’ statements. Also shown as Account No on results rows. “—” when blank.'],
          ['Action', '**Edit** and **Remove**.'],
        ],
      },
    },
    {
      note:
        'How a row finds its branch: its ageing DivisionCode equals the **Branch code**, **or** its GRN report Location contains the branch’s **Location** (case is ignored). Either is enough, so a Pending GRN, which has no ageing row, is still placed by its Location.',
    },
    {
      table: {
        title: 'New branch / Edit branch form',
        head: ['Field', 'Required', 'Rules'],
        rows: [
          ['Branch code', 'Yes', 'Unique, whatever the case. Message: “Branch code “…” is already configured.”'],
          ['Location', 'Yes', 'Text found in the GRN report’s Location.'],
          ['Location (BPAD)', 'No', 'A value with no letter or digit (e.g. “-”) is saved as blank.'],
          ['Account number', 'No', 'Everything but digits is dropped.'],
        ],
      },
    },
    { h: 'CSD steps switch' },
    {
      p: 'The tick box at the top right reads **CSD steps on** or **CSD steps off**, and always asks before it changes.',
    },
    {
      list: [
        '**On**: a GRN sent to CSD goes through the CS Department queue (Received, Approved or Rejected, Moved to accounts) before Accounts can mark it Received.',
        '**Off**: the Hospital CSD queue is hidden and CSD stages are not recorded. After **Send to CSD**, Accounts mark a GRN Received directly on Results and Accounts. Nothing is deleted; switch it on to bring the queue back.',
      ],
    },
  ],
};

const VENDOR_MASTER = {
  key: 'vendor-master',
  group: 'vendor',
  title: 'Vendor Master',
  where: 'Vendor Reco',
  screen: 'vendor-master',
  grant: 'Vendor Master',
  path: '/vendor-master',
  lead:
    'Every vendor the HIS vendor master (the correct data) has ever listed, once each, with its latest details. It has no upload of its own: each HIS vendor master uploaded on HIS vs FOCUS Reco adds new vendors and updates known ones. Vendors are never removed. Any detail but the vendor code can be corrected here.',
  blocks: [
    { h: 'Using it' },
    {
      list: [
        '**Cards**: **All vendors**, then one per value of the file’s STATUS column (e.g. **Active**, **Inactive**, **No status**) when it has more than one. Press a card to show only those; press it again for all.',
        '**MSME**: All vendors, **MSME - Eligible**, **MSME - Not Eligible** or **Non-MSME**, as on the GRN screens. Narrows the rows, the cards’ counts and **Export Excel**.',
        '**Search any column: code, name, PAN, GST, IFSC…** matches any part of any column shown.',
        '**MSME Status** is worked out from ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY (see **MSME Status** below), never typed. Correct either column with **Edit** and the status follows when you **Save**.',
        '**Inter** and **Supply Type** are set here and saved the moment you pick (in a row opened with **Edit**, with **Save**); a later file never changes them.',
        '**Address**: **Edit** opens the address to correct and print; **Print** prints it as a “To,” label.',
        '**Edit**, at the end of each row: change the vendor’s details (see **Editing a vendor** below).',
        '**Export Excel** lists the cards as sheets to tick, the card on screen ticked; **Download** writes one workbook, a sheet per ticked card, with the same columns. The search and **MSME** apply to each.',
      ],
    },
    { h: 'Editing a vendor' },
    {
      steps: [
        'Find the vendor, then press **Edit** in the **Action** column at the end of its row. It stays at the right edge while the table scrolls sideways.',
        'Every value of the row opens in a box, except **VENDOR_CODE**, which every file and every GRN finds the vendor by. **Inter** and **Supply Type** keep their dropdowns, but here a pick waits for **Save** with the boxes. **Address** opens as a box too.',
        'Change what you need. Empty a box to leave that column blank (an emptied **Address** goes back to the HIS address).',
        'Press **Save**, or Enter in any box but **Address**, where Enter starts a new line. Only what changed is saved. **Cancel** closes the row without saving.',
      ],
    },
    {
      list: [
        'One row at a time: the other rows’ **Edit** waits until you save or cancel, and while the rows reload. Turning the page, searching or pressing a card closes the open row without saving anything in it, picks included.',
        'A value changed here is kept when later HIS files arrive, and the HIS file’s own value shows beneath it as **HIS: …** (**HIS: blank** when the file has none). While the row is open, press **HIS: …** to put the file’s value back in the box (for the Address, **Use the HIS address**).',
        'Putting the HIS file’s value back and saving, or a later HIS file bringing the same value, ends the change: from then on the column follows the HIS file again, whatever a newer file says.',
        '**Address** saves as its popup does: the HIS address unchanged, or an empty box, keeps following the HIS file.',
        'The search, the cards and **Export Excel** go by the values shown. A changed **MSME_NUMBER** shows straight away in **MSME No** on every GRN screen, and a changed **ENTERPRISE_TYPE** or **ENTERPRISE_ACTIVITY** in **MSME Status**, here and on every GRN screen.',
        'The **HIS vs FOCUS Reco** still compares the HIS file as uploaded; changes here do not alter it.',
        'Each save is one line in **Activity logs** (**Updated vendor**, under **Vendor Master**), with every value before and after.',
      ],
    },
    {
      table: {
        title: 'Vendor table',
        intro:
          'Headed with the HIS file’s own column names, so the list depends on the file. VENDOR_CODE and VENDOR_NAME stay put while the table scrolls sideways, and **Action** at the right edge. Blanks show as “—”; a value changed on this screen has the HIS file’s own beneath it as **HIS: …**.',
        head: ['Column', 'What it shows'],
        rows: [
          ['VENDOR_CODE', 'The vendor’s code, the key every file is matched on.'],
          ['VENDOR_NAME', 'The vendor’s name.'],
          ['MSME Status', '**MSME - Eligible**, **MSME - Not Eligible** or **Non-MSME**, worked out from ENTERPRISE_TYPE and ENTERPRISE_ACTIVITY (see **MSME Status** below). The same status the GRN screens show.'],
          ['Inter', '**No** or **Yes**, picked here (No for a new vendor). Bills of an Inter = Yes vendor count as Cheque Not Required on the results screens.'],
          ['Supply Type', '**Regular** or **Stents**, picked here (Regular for a new vendor). Splits Cheque Not Prepared into Stents and Regular on the results screens.'],
          ['Address', 'The address saved here, or the HIS file’s ADDRESS until one is. Point at it to see which.'],
          ['WAREHOUSE, STATUS, PAN_NO, GST_NUMBER, DRUG_LICENCE_NO, MSME_NUMBER, ENTERPRISE_TYPE, ENTERPRISE_ACTIVITY, BANK_NAME, BANK_ACCOUNT_NO, IFSC, PAYEE_NAME…', 'Every other column of the HIS file, as the newest file has them, or as changed here. A repeated header is numbered, e.g. “REMARKS (2)”.'],
          ['Action', '**Edit** opens the row’s values to change; then **Save** or **Cancel**.'],
        ],
      },
    },
    {
      table: {
        title: 'MSME Status',
        intro:
          'Worked out from the vendor’s **ENTERPRISE_TYPE** and **ENTERPRISE_ACTIVITY** as shown (a value changed here counts), by the pairs below. Both are matched whole, ignoring capitals and extra spaces. A vendor is also **Non-MSME** when only one of the two is NA or blank, when the file has no such column, or when its pair is not listed. The MSME number plays no part.',
        head: ['ENTERPRISE_TYPE', 'ENTERPRISE_ACTIVITY', 'MSME Status'],
        rows: [
          ['MICRO', 'SERVICES', 'MSME - Eligible'],
          ['MICRO', 'MANUFACTURING', 'MSME - Eligible'],
          ['SMALL', 'MANUFACTURING', 'MSME - Eligible'],
          ['SMALL', 'SERVICES', 'MSME - Eligible'],
          ['MEDIUM', 'TRADING', 'MSME - Not Eligible'],
          ['MEDIUM', 'MANUFACTURING', 'MSME - Not Eligible'],
          ['MEDIUM', 'SERVICES', 'MSME - Not Eligible'],
          ['MICRO', 'TRADING', 'MSME - Not Eligible'],
          ['SMALL', 'TRADING', 'MSME - Not Eligible'],
          ['NA or blank', 'NA or blank', 'Non-MSME'],
        ],
      },
    },
    {
      note:
        'The master feeds the GRN screens: their **MSME No**, **MSME Status** (as above; blank when the vendor is not in the master), **Inter** and **Supply Type** columns, and the **MSME** filter.',
    },
  ],
};

const MSME_RECO = {
  key: 'msme-reco',
  group: 'vendor',
  title: 'HIS vs FOCUS Reco',
  where: 'Vendor Reco',
  screen: 'msme-reco',
  grant: 'HIS vs FOCUS Reco',
  path: '/msme-reco',
  lead:
    'The HIS vendor master against the FOCUS (Accounts) vendor list, matched on vendor code. Name, PAN, GST, drug licence, MSME and bank details are compared, and every difference is written in Remarks.',
  blocks: [
    { h: 'Running a reco' },
    {
      steps: [
        'Press **New reco** (the form is open already before the first reco).',
        'Drop the **HIS Vendor Master**, the **Accounts Vendor List**, or both. One file alone is reconciled against the latest kept file of the other side.',
        'Read the line beside the button, e.g. **Both files ready**.',
        'Press **Run HIS vs FOCUS reco**. It reads **Reconciling…**; the Accounts list runs to tens of thousands of rows.',
        'The table shows every vendor once, from the latest reco that included it. Recos cannot be deleted.',
      ],
    },
    {
      list: [
        'An HIS file always updates the Vendor Master, even when no FOCUS list is on file yet.',
        '**Cards**: **HIS vendors** (every row), **Mismatched** (in both files, details differ), **Matched** (every detail agrees), **Not in FOCUS** (code missing from FOCUS).',
        '**Mismatches by field** chips narrow the table to the rows where that one field differs.',
        '**Search code, name, PAN or GSTIN** searches both sides’ codes, names, PAN and GST.',
        '**Export Excel** lists the cards as sheets to tick, the card on screen ticked; **Download** writes one workbook, a sheet per ticked card. Only the search applies.',
      ],
    },
    {
      table: {
        title: 'Reco table',
        intro: 'Each field has an HIS column and a FOCUS column under one band; a pair that differs is marked red.',
        head: ['Column', 'What it shows'],
        rows: [
          ['Vendor Code', 'The HIS VENDOR_CODE. Matched to FOCUS Code ignoring case and extra spaces.'],
          ['Warehouse', 'The HIS WAREHOUSE.'],
          ['Status', '**Matched**, **Mismatch** (at least one field differs) or **Not in FOCUS**.'],
          ['Vendor Name', 'VENDOR_NAME (HIS) against Name (FOCUS). Compared as a name: case, “M/S”, “&”/AND, PVT/PRIVATE and LTD/LIMITED are not differences.'],
          ['PAN No', 'PAN_NO (HIS) against PAN No (FOCUS).'],
          ['GST No', 'GST_NUMBER (HIS) against GSTIN (FOCUS).'],
          ['Drug Licence No', 'DRUG_LICENCE_NO (HIS) against Drug Licence No (FOCUS).'],
          ['MSME No', 'MSME_NUMBER (HIS) against MSME Reg No (FOCUS).'],
          ['MSME Type', 'ENTERPRISE_TYPE (HIS) against MSME Type (FOCUS).'],
          ['MSME Activity', 'ENTERPRISE_ACTIVITY (HIS) against MSME Activity (FOCUS).'],
          ['Bank Account No', 'BANK_ACCOUNT_NO (HIS) against Bank Account Number (FOCUS).'],
          ['IFSC', 'IFSC (HIS) against Bank IFSC Code (FOCUS).'],
          ['Payee Name', 'PAYEE_NAME (HIS) against Bank Account Name (FOCUS). FOCUS’s Bank Name is not used.'],
          ['Remarks', 'Every difference: “… missing in FOCUS”, “… missing in HIS”, “… mismatch”, “Bank Account No differs only in leading zeros”, or **All details match**. A Not in FOCUS row may add “same PAN is under code …”.'],
          ['Reco date', 'The day of the reco this vendor’s row comes from.'],
        ],
      },
    },
    {
      note:
        'Ids (PAN, GST, licence, MSME, IFSC) are compared on letters and digits only. NA, N/A, NIL, NULL, NONE, Not Applicable, Unregistered, Applied / PAN Applied, “-” and all-zero values count as blank.',
    },
    { h: 'Columns the files must have' },
    {
      table: {
        title: 'HIS Vendor Master (e.g. “00. VendorMasterReport from HIS.xlsx”)',
        intro:
          'The reco reads the sheet named **Active**, or else the first sheet with the header; the Vendor Master reads the **All** sheet when there is one. Spaces in headers are ignored but underscores are required: “VENDOR CODE” does not match.',
        head: ['Header', 'Required', 'Used for'],
        rows: [
          ['VENDOR_CODE', 'Yes', 'The matching key.'],
          ['VENDOR_NAME', 'Yes', 'Compared.'],
          ['PAN_NO', 'Yes', 'Compared.'],
          ['WAREHOUSE', 'No', 'Shown.'],
          ['STATUS', 'No', 'The Vendor Master’s cards.'],
          ['GST_NUMBER, DRUG_LICENCE_NO, MSME_NUMBER, ENTERPRISE_TYPE, ENTERPRISE_ACTIVITY, BANK_ACCOUNT_NO, IFSC, PAYEE_NAME', 'No', 'Compared. A missing column counts as blank.'],
          ['BANK_NAME, and any other column', 'No', 'Kept in the Vendor Master; not compared.'],
        ],
      },
    },
    {
      table: {
        title: 'Accounts Vendor List (the 010Account export, e.g. “02. 010Account.xlsx”)',
        intro: 'First sheet only; header within the first 30 rows.',
        head: ['Header', 'Required', 'Used for'],
        rows: [
          ['Code', 'Yes', 'The matching key. A code appearing twice is compared on its first row.'],
          ['Name', 'Yes', 'Compared.'],
          ['PAN No', 'Yes', 'Compared.'],
          ['GSTIN', 'Yes', 'Compared.'],
          ['Drug Licence No, MSME Reg No, MSME Type, MSME Activity, Bank Account Name, Bank Account Number, Bank IFSC Code', 'No', 'Compared.'],
          ['Account Type, Bank Name', 'No', 'Read; not used.'],
        ],
      },
    },
  ],
};

const USERS = {
  key: 'users',
  group: 'admin',
  title: 'User management',
  where: 'Administration',
  screen: 'users',
  grant: 'User management',
  path: '/users',
  lead:
    'Who has an account, its role, which screens it may open and which branch it may see. A standard user given this screen manages standard accounts only; administrator accounts stay with administrators.',
  blocks: [
    { h: 'Managing accounts' },
    {
      steps: [
        'Press **New account**, fill in the form and press **Create account**.',
        'Tick the screens under **Screen access**. An active standard user needs at least one. **Edit cheque details** and **Ph-Edit cheque details** are permissions rather than screens: they go with the screens that list the Accounts rows (Accounts Department or Results; Ph-Accounts or Pharmacy Results), where they let the account type over the cheque details of GRNs whose cheque is prepared, and on their own they open nothing and do not count as a screen.',
        'Hand the password to the person yourself: nobody is told.',
      ],
    },
    {
      list: [
        '**Edit** (pencil) changes an account; **Reset password** (key) sets a new one; **Deactivate** / **Activate** stops or allows sign-in at once; **Delete** (bin) asks first. A deleted person’s uploads and hand-overs stay, without the name.',
        'Deactivating takes effect on the account’s very next action. A password reset does not end a session already open; deactivate and activate to cut it short.',
        'You cannot change your own role, or deactivate or delete yourself, and the last active administrator cannot be demoted, deactivated or deleted.',
      ],
    },
    {
      table: {
        title: 'Accounts table',
        intro: 'Active accounts first, then by username; deactivated rows are greyed.',
        head: ['Column', 'What it shows'],
        rows: [
          ['User', 'Initials, full name and username. Your own row says “— you”.'],
          ['Department', 'Hospital, OP Pharmacy, CSD, Accounts, or Not stated. A label only.'],
          ['Branch', '**Every branch**, or the one branch Location the account is tied to.'],
          ['Role', '**Administrator** or **Standard user**.'],
          ['Screen access', 'The screens ticked; an administrator shows every screen. “No screens” when none.'],
          ['GRNS SPAN dates', '**Can edit** for administrators, **Read only** for everyone else. Follows the role.'],
          ['Uploads', 'How many hospital uploads (New uploads) this account has made. OP Pharmacy uploads are not counted.'],
          ['Created', 'The day the account was made.'],
          ['Status', '**Active** or **Deactivated**.'],
          ['Actions', 'Edit, Reset password, Deactivate/Activate, Delete.'],
        ],
      },
    },
    {
      table: {
        title: 'New account / Edit account form',
        head: ['Field', 'Required', 'Rules'],
        rows: [
          ['Username', 'Yes', 'Unique, whatever the case; sign-in ignores its case. Message: “… is already taken.”'],
          ['Full name', 'No', 'Shown in the sidebar and against uploads.'],
          ['Department', 'No', 'Hospital, OP Pharmacy, CSD or Accounts. Opens nothing.'],
          ['Branch access', 'No', '**All locations**, or one branch Location from Configuration. A permission: the account then sees only that branch on the results and CSD screens and in their exports. Not for administrators.'],
          ['Password', 'Yes (new accounts)', 'At least 6 characters; case matters.'],
          ['Role', 'Yes', '**Administrator** (every screen, manages users, can correct dates) or **Standard user** (only the screens ticked, dates read-only).'],
          ['Screen access', 'Yes (active standard user)', 'One tick box per screen, under Hospitals, OP Pharmacy, Vendor Reco and Administration, and two that open no screen: **Edit cheque details** (Hospitals) and **Ph-Edit cheque details** (OP Pharmacy), which do not count towards the one screen needed. Message: “Tick at least one screen, or this account will have nowhere to go.”'],
          ['Active', 'Edit only', 'Unticked, the account is refused at sign-in and on every request.'],
        ],
      },
    },
    {
      table: {
        title: 'Screen access tick boxes',
        head: ['Tick box', 'Under', 'Opens'],
        rows: [
          ['New uploads', 'Hospitals', 'Upload the monthly reports and run a reconciliation.'],
          ['Results', 'Hospitals', 'Pending, Valid GRNs and the GRNS SPAN turnaround report.'],
          ['Accounts Department', 'Hospitals', 'Accounts and the PR-to-Bank ageing, without the pending half (the sidebar calls it Accounts).'],
          ['Edit cheque details', 'Hospitals', 'No screen: lets the account type over Cheque No, Cheque Date and PaymentDocNo on GRNs whose cheque is prepared (Accounts and Cheque Prepared, on Accounts Department and on Results), the earlier values staying shown beneath. Nothing without one of those two screens. Administrators hold it.'],
          ['Hospital CSD', 'Hospitals', 'The hospital hand-over queue on CS Department.'],
          ['Configuration', 'Hospitals', 'Branch codes, locations and bank accounts, and which branches are in scope.'],
          ['Pharmacy Uploads', 'OP Pharmacy', 'Upload the pharmacy reports and run their reconciliation.'],
          ['Pharmacy Results', 'OP Pharmacy', 'Total GRNS, BPAD, Accounts, Pending GRNS and the GRN age report.'],
          ['Ph-Accounts', 'OP Pharmacy', 'Accounts and the GRN age report, without the pending half.'],
          ['Ph-Edit cheque details', 'OP Pharmacy', 'No screen: the same for GRNs whose cheque is prepared on Ph-Accounts and Pharmacy Results. Nothing without one of those two screens. Administrators hold it.'],
          ['OP Pharmacy CSD', 'OP Pharmacy', 'The OP Pharmacy hand-over queue on CS Department.'],
          ['Ph-Configuration', 'OP Pharmacy', 'Branch codes, unit names, BPAD locations and bank accounts, and which branches are in scope.'],
          ['Vendor Master', 'Vendor Reco', 'Every HIS vendor with its latest details.'],
          ['HIS vs FOCUS Reco', 'Vendor Reco', 'HIS vendor master against the FOCUS vendor list.'],
          ['User management', 'Administration', 'Create and edit standard accounts.'],
          ['Activity logs', 'Administration', 'Who did what and when, including deletions.'],
        ],
      },
    },
  ],
};

const LOGS = {
  key: 'logs',
  group: 'admin',
  title: 'Activity logs',
  where: 'Administration',
  screen: 'logs',
  grant: 'Activity logs',
  path: '/logs',
  lead: 'Who did what and when, newest first. Read-only; entries are kept for 90 days.',
  blocks: [
    { h: 'Using it' },
    {
      list: [
        '**Select View**: **Hospital logs** (everything not OP Pharmacy, accounts and vendor screens included) or **Pharmacy logs**.',
        '**Cards**: **Today** (since midnight, with the last 7 days under it), **Deleted** (uploads, files, vendor recos, users, branches), and one per category. Press one to filter by it.',
        'Filter by category, by user, by **From** and **To** dates (both included), or **Search GRN, cheque, user or text**.',
        '**Export Excel** lists the cards as sheets to tick, **All entries**, **Deleted** and one per category, with the card pressed on screen ticked; **Download** writes one workbook of the ticked ones. With **Deleted** and a category both pressed, the list starts with a sheet of just that category’s deletions (for example **Deleted Users**), ticked on its own, since that is what the table shows. Each sheet holds every entry matching the search, user and dates, up to the newest 10,000, with columns Time, User, Username, Category, Action, Target, Summary, Details.',
        'Not logged: sign-in, sign-out, failed sign-ins, exports, page views, and saves that changed nothing.',
      ],
    },
    {
      table: {
        title: 'Log table',
        head: ['Column', 'What it shows'],
        rows: [
          ['Time', 'When it happened, dd/mm/yyyy HH:mm.'],
          ['User', 'Who did it: full name, with the username under it.'],
          ['Category', 'Uploads, CSD, Accounts, Records, Date corrections, Users, Configuration, HIS vs FOCUS Reco or Vendor Master.'],
          ['Action', 'What was done, e.g. Uploaded reports, Sent to CSD, Moved CSD stage, Accounts received, Corrected stage dates, Edited cheque details, Updated branch, Ran HIS vs FOCUS reco.'],
          ['Target', 'What it was done to: a GRN number, a username, a branch code, a file name.'],
          ['Details', 'A one-line summary. **Details** opens the full record, with changes as “Field: before → after”.'],
        ],
      },
    },
  ],
};

const STATUSES = {
  key: 'statuses',
  group: 'reference',
  title: 'Statuses and actions',
  lead:
    'What the **Status** and **Action** columns can say on Results, Accounts and their OP Pharmacy twins, in the order a bill meets them.',
  blocks: [
    {
      table: {
        title: 'Status column',
        head: ['Status', 'Meaning'],
        rows: [
          ['Not sent', 'In Accounts, not yet sent to CSD or Records.'],
          ['Sent to CSD', 'Waiting in the CSD queue. With CSD steps off: sent, and not yet received by Accounts.'],
          ['CSD received', 'CSD have the bill.'],
          ['CSD approved', 'CSD cleared it.'],
          ['CSD rejected', 'CSD sent it back; the reason shows under it (**Read more** for all of it). It reads as unsent again once an upload carries the GRN.'],
          ['Handover by CSD', 'CSD moved it to accounts; Accounts have not received it yet.'],
          ['Accounts received', 'Accounts have it back.'],
          ['Sent to Bank / Sent to Vendor / Sent to Purchase Dept / Sent to Others / Sent to Courier', 'Forwarded. Point at it for who it went to, their mobile or the docket number, and the date.'],
          ['Sent to Records', 'Sent to Records instead of CSD.'],
          ['Cheque cleared', 'The bank statement’s last movement for this cheque number is a withdrawal; point at it for the date. The hand-over status shows under it.'],
          ['Stale', 'Not cleared, and the Cheque Date is more than 90 days before the **Ageing as of** date (today unless changed). Wherever the GRN has been sent, or not sent at all; the hand-over status shows under it. Point at it for the cheque date and the days. Shown instead of Uncleared when both apply. Never on a cash payment.'],
          ['Uncleared', 'Sent to Bank, Vendor, Purchase Dept, Others or Courier, and not cleared yet; the hand-over status shows under it. Point at it for the details.'],
          ['Rejected before …', 'A note under the status: CSD rejected an earlier hand-over of this GRN, with that reason.'],
        ],
      },
    },
    {
      note:
        '**Cleared** is read off the bank statements uploaded with the reports: a cheque whose account has no statement on file, or only part of one, reads **Stale** or **Uncleared** until the statement that shows it paid is uploaded. A cheque the bank returned says so when you point at its status. The **Cheque Prepared** view has a card for each: **Cheque Cleared**, **Uncleared** and **Stale**, the last two counted to the **Ageing as of** date as the column is. The Excel export’s **Cheque Status** column (**Bank** on OP Pharmacy sheets) says the same: Cleared, Stale or Uncleared, with “(returned)” added where the bank returned the cheque, or Returned on its own.',
    },
    {
      table: {
        title: 'Action column',
        head: ['Button', 'What it does'],
        rows: [
          ['Send to… › Send to CSD', 'Puts the GRN in the CSD queue. Offered once its cheque is prepared.'],
          ['Send to… › Send to Records', 'Sends it to Records. Always offered.'],
          ['Take back', 'Brings it back as unsent: from CSD while it is queued or received, from Records at any time. Asks first.'],
          ['Sent', 'Greyed: CSD has approved or rejected it, so it can no longer be taken back.'],
          ['Queued › Received', 'Accounts receive the GRN CSD handed back.'],
          ['Received › Send to Bank / Send to Vendor / Send to Courier', 'Forwards it. Vendor and Courier ask for the details in a form.'],
          ['Delete', 'Administrators, with CSD steps off: deletes a hand-over that can no longer be taken back, and everything recorded on it. Cannot be undone.'],
        ],
      },
    },
    {
      table: {
        title: 'Colours',
        head: ['Colour', 'Used for'],
        rows: [
          ['Orange', 'Total GRNS; Handover by CSD; the **All** day-range tab.'],
          ['Amber', 'Pending, Pending GRNs at GRN Store, Sent to CSD, CSD Pending, Uncleared: work outstanding. The **61–90 days** and **91–180 days** tabs, and the **Uncleared** card.'],
          ['Green', 'Moved to accounts, Accounts, CSD approved, Accounts received, Sent to …, Cheque cleared. The **0–30 days** and **31–60 days** tabs, and the **Cheque Cleared** card.'],
          ['Blue', 'BPAD, CSD received, Sent to Records.'],
          ['Red', 'CSD rejected, Stale, Not Integrated in Accounts, a negative number of days. The **181–365 days** and **Above 365 days** tabs, and the **Stale** card.'],
        ],
      },
    },
  ],
};

const COMMON = {
  key: 'common',
  group: 'reference',
  title: 'Common controls and messages',
  lead: 'What works the same on every screen, and the messages any screen can show.',
  blocks: [
    {
      list: [
        '**Pager**: “Showing 1–20 of N”, **Rows per page** (20, 50, 100 or 200, remembered for every screen), **Previous** and **Next**.',
        'A search waits a moment after you stop typing, then goes back to page 1. **Clear filters** appears once a filter is set.',
        'Pressing a card filters by it; pressing the first card of a row goes back to all of them.',
        '**Loading…** over a table means its new rows are on the way, after a card, filter, search, sort, date or page change. The rows on screen fade and can’t be clicked until the new ones arrive; you can still scroll them. Opening a screen or view shows **Loading…** in the middle of the page instead.',
        '**Escape** closes a pop-up form; clicking outside it does not.',
        'Dates read dd-MM-yyyy (report dates) or dd/MM/yyyy (dates the app stamps); amounts read ₹ with Indian grouping, e.g. ₹ 1,23,456.00. “—” means no value.',
        '**Export Excel** opens a list of the page’s sheets, the one on screen already ticked. Tick more, or **Select all**, and press **Download**: one workbook of just the ticked sheets, each with every row that matches, not only the page on screen. A single sheet’s file is named after it. **Escape**, a click elsewhere or tabbing out of the list closes it.',
        'In that list, the view’s own sheet reads **The whole view**; on CS Department, Vendor Master, HIS vs FOCUS Reco and Activity logs each sheet shows how many rows it holds. While the file is being made the button reads **Preparing…**.',
      ],
    },
    {
      table: {
        title: 'Messages',
        head: ['Message', 'What to do'],
        rows: [
          ['Could not reach the server. Check your connection and try again.', 'The network or the server is down. Try again shortly.'],
          ['You have not been given access to this screen.', 'Your account no longer holds this screen. Ask an administrator.'],
          ['You do not have access to do that.', 'Your account may view this but not do this. Ask an administrator.'],
          ['Login restricted. Please contact the administrator.', 'Your account has been deactivated.'],
          ['Your session has expired. Please sign in again.', 'Sign in again; you return where you were.'],
          ['Something went wrong on our end. Please try again.', 'Try again; if it keeps happening, tell an administrator what you pressed.'],
          ['The settings / OP Pharmacy / cheque details tables in the database are missing or out of date…', 'The server needs updating (npm run migrate). Tell an administrator. On Results and Accounts shown by GRNs, “cheque details tables” means the migration that adds the “Was …” history has not been run yet.'],
          ['Too many requests. Please wait a moment and try again.', 'Wait a few seconds.'],
        ],
      },
    },
  ],
};

export const DOCS = [
  GETTING_STARTED,
  WHATS_NEW,
  UPLOAD,
  RESULTS,
  ACCOUNTS,
  CONFIG,
  PH_UPLOAD,
  PH_RESULTS,
  PH_ACCOUNTS,
  PH_CONFIG,
  CSD,
  VENDOR_MASTER,
  MSME_RECO,
  USERS,
  LOGS,
  STATUSES,
  COMMON,
];
