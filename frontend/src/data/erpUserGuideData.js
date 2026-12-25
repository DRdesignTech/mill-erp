/**
 * Complete, plain-English ERP User Manual & Working Flow Guide data.
 * Covers every module, route, action, role, safety guard, and step-by-step workflow
 * across Julfkar Agro Milling Industries Pvt. Ltd. — Mill ERP.
 */

export const GUIDE_CATEGORIES = [
  { key: 'all', label: 'All Flows' },
  { key: 'start', label: 'Getting Started' },
  { key: 'purchase', label: 'Purchases & Imports' },
  { key: 'returns', label: 'Returns & Notes' },
  { key: 'store', label: 'Store & Milling' },
  { key: 'sales', label: 'Sales & Receipts' },
  { key: 'accounts', label: 'Payments & Accounts' },
  { key: 'admin', label: 'Parties & Admin' },
];

export const GUIDE_ROLES = [
  { code: 'OW', name: 'Owner / Super Admin', access: 'Full access to all modules, approvals, settings, Excel self-approval (in Super Admin Only Mode), bank management, and reports.' },
  { code: 'PM', name: 'Purchase Manager', access: 'Vendors, Transporters, Excel import review/approval, mapping templates, purchase approvals, and purchase returns.' },
  { code: 'PE', name: 'Purchase Executive', access: 'Upload mandi Excel sheets, map columns, create draft purchases, upload bill proofs, and record material pickups.' },
  { code: 'SM', name: 'Store Manager', access: 'Godowns/warehouses, product catalog, stock overview, inward/outward, transfers, adjustments, and milling production batches.' },
  { code: 'SE', name: 'Sales Executive', access: 'Customers, sales invoices (with godown stock & GST/Jute-Bori), PDF/WhatsApp/Email sharing, and payment collection entries.' },
  { code: 'AC', name: 'Accountant', access: 'Receipts, payments, in-house expenses, account list, manual journals/contra, ledgers, books, profit summary, bank matching, and Full Accounts Report.' },
];

export const GUIDE_SECTIONS = [
  {
    id: 'getting-started',
    category: 'start',
    title: 'Getting Started, Navigation & Roles',
    subtitle: 'Login, Topbar, Global Search, Theme, Profile & Logout',
    route: '/dashboard',
    roles: ['OW', 'PM', 'PE', 'SM', 'SE', 'AC'],
    overview:
      'Every user logs in with their email and password. Depending on your assigned role, the sidebar automatically shows only the modules you have permission to use. The Topbar stays visible at the top with quick search (Ctrl + K), Quick Create (+), Notifications, Light/Dark mode, this User Guide, your Profile, and Logout.',
    steps: [
      { title: 'Sign In', detail: 'Open /login, enter your email and password, and click Sign In. If Super Admin Only Mode is turned on, only the Owner (OW) can log in.' },
      { title: 'Global Search (Ctrl + K)', detail: 'Press Ctrl + K or click the search box in the Topbar to jump straight to any Purchase, Sales Invoice, Vendor, or Customer.' },
      { title: 'Quick Create (+)', detail: 'Click the + button in the Topbar to instantly open New Excel Upload, Purchase, Pickup, Sales Invoice, or Customer Receipt.' },
      { title: 'Profile & Password', detail: 'Click your name badge on the top right → Profile & Password to view your account details or change your password.' },
      { title: 'Logout Safely', detail: 'Always click your name badge → Logout when leaving a shared mill computer.' },
    ],
    actions: [
      { name: 'Forgot / Reset Password', path: '/forgot-password', desc: 'Request a password reset link if you cannot sign in.' },
      { name: 'Profile & Password', path: '/profile', desc: 'Update your password and verify your assigned role code.' },
      { name: 'Notifications', path: '/notifications', desc: 'See alerts for approvals, low stock, and system updates.' },
    ],
    rules: [
      'Never share your login — every creation, edit, approval, and cancellation is permanently recorded under your name in the immutable Activity Log.',
      'Number input fields start blank (no prefilled 0) and arrow keys do not accidentally change numbers.',
    ],
    tips: [
      'Use Ctrl + K to find any voucher number like PUR/26-27/0020 or INV/26-27/0007 in one second.',
    ],
  },
  {
    id: 'dashboard-approvals',
    category: 'start',
    title: 'Dashboard & Approvals Inbox',
    subtitle: 'Daily mill KPIs, Stock by Category, Low-Stock Alerts & Maker-Checker approvals',
    route: '/dashboard',
    roles: ['OW', 'PM', 'AC', 'PE', 'SM', 'SE'],
    overview:
      'The Dashboard gives the owner and team a live snapshot of cash received, upcoming/overdue customer payments, vendor payables, godown stock by category, low-stock alerts, and recent activity. Clicking any KPI card takes you straight to that filtered list.',
    steps: [
      { title: 'Check Daily Cash & Sales KPIs', detail: 'Income counts actual customer payments received (cash basis). Unpaid issued invoices appear under Upcoming Payment, and past-due invoices appear under Due Amount (Overdue).' },
      { title: 'Filter Stock by Godown', detail: 'On the Stock by Category card, pick any warehouse/godown from the dropdown and toggle between Quintals (Qtl) and %.' },
      { title: 'Act on Low-Stock Alerts', detail: 'Top 5 varieties below minimum level appear with animated bars. Click View all to jump straight to /inventory/stock?lowOnly=LOW with the Low Stock tab active.' },
      { title: 'Review Approvals Inbox', detail: 'Open /approvals to Approve, Reject, or Return pending Purchases, Purchase Returns, Imports, Receipts, Payments, and Expenses. (Hidden automatically when Super Admin Only Mode is enabled.)' },
    ],
    actions: [
      { name: 'Dashboard', path: '/dashboard', desc: 'Live KPI cards, Stock by Category chart, Low-Stock Alerts & Recent Activity.' },
      { name: 'Approvals Inbox', path: '/approvals', desc: 'Central queue for pending approvals across all modules.' },
    ],
    rules: [
      'Maker-Checker: The person who creates or submits a document CANNOT approve their own document (except OW when Super Admin Only Mode is ON, which is always logged as SELF_APPROVAL_SUPER_ADMIN_MODE).',
      'Rejecting or Returning requires a clear written reason (minimum 3 characters).',
    ],
    tips: [
      'Click Upcoming Payment or Due Amount KPI cards on the Dashboard to jump directly to those filtered invoices.',
    ],
  },
  {
    id: 'excel-purchase-import',
    category: 'purchase',
    title: 'Mandi Excel Purchase Import Flow',
    subtitle: 'Bulk upload mandi/supplier Excel bills, map columns, review & approve',
    route: '/purchase-imports/new',
    roles: ['PE', 'PM', 'OW'],
    overview:
      'Instead of typing dozens of mandi purchase lines one by one, upload the Excel/CSV file directly. The system maps columns using saved templates, detects duplicates, groups rows into purchase bills, and submits them for manager approval.',
    steps: [
      { title: 'Upload Excel File', detail: 'Go to Excel Upload (/purchase-imports/new), select the file (xlsx/csv), optional vendor, and upload.' },
      { title: 'Map Columns', detail: 'On Column Mapping (/purchase-imports/:id/mapping), match Excel columns to Date, Product, Qty, Unit, Rate, Transport, Loading, Labour, Commission, and Other charges. Save as a reusable Mapping Template.' },
      { title: 'Review & Fix Warnings', detail: 'Open Review & Approve (/purchase-imports/:id/review). Check matched vendor aliases, product names, totals, and any duplicate warnings.' },
      { title: 'Approve & Generate Purchases', detail: 'Approve the import group to automatically create approved Purchase vouchers and post accounting entries.' },
      { title: 'Track Upload History', detail: 'Visit Upload History (/purchase-imports) anytime to view status. Only Super Admin (OW) can delete CANCELLED import files.' },
    ],
    actions: [
      { name: 'Excel Upload', path: '/purchase-imports/new', desc: 'Upload a new mandi/supplier Excel or CSV sheet.' },
      { name: 'Upload History', path: '/purchase-imports', desc: 'View all uploaded files, status, and delete cancelled files (OW only).' },
      { name: 'Mapping Templates', path: '/purchase-imports/templates', desc: 'Manage saved column mappings and vendor aliases.' },
    ],
    rules: [
      'Duplicate Excel files are flagged automatically during upload.',
      'Only CANCELLED upload files can be deleted, and only by Super Admin (OW).',
      'In Super Admin Only Mode, OW can approve their own uploaded purchase Excel file without waiting for a second approver.',
    ],
    tips: [
      'Save a Mapping Template for each regular mandi/arhatiya so future uploads take seconds.',
    ],
  },
  {
    id: 'purchases-pickups',
    category: 'purchase',
    title: 'Purchases & Material Pickups Flow',
    subtitle: 'Create bills, handle duplicate checks, record vendor payments & track weighbridge pickups',
    route: '/purchases',
    roles: ['PE', 'PM', 'AC', 'OW'],
    overview:
      'Manual purchases record raw grain/pulses bought from vendors along with extra charges (Loading, Transportation, Labour, Commission, Other). Once approved, the bill posts to the vendor ledger (2001) and becomes ready for Material Pickup and Vendor Payment.',
    steps: [
      { title: 'Create Purchase Draft', detail: 'Open Purchases → New Purchase (/purchases/new). Pick Vendor, Purchase Date, Bill #, lines (Product, Qty, Unit, Rate), and extra charges.' },
      { title: 'Handle Duplicate Warning', detail: 'If another bill (even from a different vendor) has the same amount & charges within 3 days, the server returns HTTP 409 and asks for a typed Duplicate Reason (min 5 chars) before saving.' },
      { title: 'Submit & Approve', detail: 'Click Save & Submit. A voucher number (PUR/YY-YY/XXXX) is assigned automatically. The approver also sees the duplicate check at approval time and must type a reason if matching bills exist.' },
      { title: 'Record Material Pickup', detail: 'Open Material Pickups (/pickups) to assign transporter, vehicle, driver, and weighbridge gross/tare/actual weight. Variance % is automatically calculated.' },
      { title: 'Record Vendor Payment', detail: 'On the approved Purchase Detail page, click Record Payment. The remaining balance is prefilled automatically. For non-Cash modes (UPI/NEFT/RTGS/Cheque), attach the bank receipt/UTR screenshot — it appears inside Purchase Attachments.' },
      { title: 'Cancel If Needed', detail: 'DRAFT, RETURNED, and PENDING_APPROVAL purchases can be cancelled cleanly (pending approvals close automatically). Cancelling an APPROVED purchase reverses its accounting entry.' },
    ],
    actions: [
      { name: 'Purchases List', path: '/purchases', desc: 'View all purchases, payment status, and total weight footer.' },
      { name: 'New Purchase', path: '/purchases/new', desc: 'Enter a manual purchase bill with extra charges.' },
      { name: 'Material Pickups', path: '/pickups', desc: 'Track transporter dispatch, vehicle, driver, and weighbridge variance.' },
    ],
    rules: [
      'A purchase only enters Accounts & Vendor Payable AFTER it is Approved (so cancelling drafts never pollutes accounts).',
      'Duplicate check runs at BOTH Save time and Approval time across ALL vendors within 3 days (cancelled bills excluded).',
      'Cash payments above ₹10,000/day per vendor (₹35,000 transporter — confirm with CA) trigger a legal limit warning.',
    ],
    tips: [
      'Check the Paid (₹), Balance (₹), and Remarks columns on the Purchase Detail lines table for complete receipt progress.',
    ],
  },
  {
    id: 'purchase-returns',
    category: 'returns',
    title: 'Purchase Returns Flow',
    subtitle: 'Return damaged, rejected, or short-weight goods back to vendors',
    route: '/purchase-returns',
    roles: ['PM', 'AC', 'OW'],
    overview:
      'When raw material from an approved purchase bill must be returned to the vendor (quality rejection, moisture, short delivery), create a Purchase Return. Approving it automatically reduces the amount owed to that vendor in Ledger 2001.',
    steps: [
      { title: 'Open Purchase Returns', detail: 'Go to Procurement & Pickup → Purchase Returns (/purchase-returns).' },
      { title: 'Pick Approved Purchase', detail: 'Select the original approved Purchase voucher and vendor.' },
      { title: 'Enter Returned Qty & Reason', detail: 'Specify which product lines, quantity/weight returned, and the reason.' },
      { title: 'Submit & Approve', detail: 'Submit for approval (PRT/YY-YY/XXXX). Once approved, a reversal posting debits Sundry Creditors (2001) and credits Purchase Returns (5002).' },
    ],
    actions: [
      { name: 'Purchase Returns', path: '/purchase-returns', desc: 'Create, submit, approve, and track vendor returns.' },
    ],
    rules: [
      'You cannot return more quantity than was purchased on the original bill.',
      'Only APPROVED purchases can have a Purchase Return created against them.',
    ],
    tips: [
      'Returned amounts automatically reduce the vendor balance in Vendors Summary, Balance Sheet, and Full Accounts Report.',
    ],
  },
  {
    id: 'store-milling',
    category: 'store',
    title: 'Store Management, Godowns & Milling Flow',
    subtitle: 'Stock overview, products, godowns, inward/outward, transfers & production batches',
    route: '/inventory/stock',
    roles: ['SM', 'OW'],
    overview:
      'The Store Manager tracks every bag and quintal across godowns (warehouses), manages product varieties & minimum stock thresholds, moves stock between godowns, and records milling batches (converting raw paddy/pulses into finished rice/dal + tracking waste/by-products like bhusa, polish, broken rice).',
    steps: [
      { title: 'Set Up Godowns & Products', detail: 'Use Warehouses / Godowns (/inventory/warehouses) and Categories & Varieties (/inventory/products) to define storage locations, HSN codes, units, and min stock levels.' },
      { title: 'Monitor Stock Overview', detail: 'Open Stock Overview (/inventory/stock) to inspect live godown-wise quantities. Use the Low Stock tab (?lowOnly=LOW) to see items below threshold.' },
      { title: 'Record Inward / Outward', detail: 'Use Inward & Outward (/inventory/movements) to log stock receipts, dispatches, and review the full movement ledger.' },
      { title: 'Godown-to-Godown Transfer', detail: 'Open Transfers & Adjustments (/inventory/transfers). Pick From Godown — the product dropdown automatically filters to items stored in that godown. Pick To Godown, quantity, and submit.' },
      { title: 'Record Milling Production Batch', detail: 'Open Production / Milling (/production). Pick From Godown (and optional To Godown for finished goods — defaults to From Godown). Select the merged raw material (auto-fills Raw Input Weight KG), enter finished output + by-products (bhusa, polish, tute chawal), and submit.' },
    ],
    actions: [
      { name: 'Stock Overview', path: '/inventory/stock', desc: 'Live stock by godown, product, and Low-Stock alerts tab.' },
      { name: 'Categories & Varieties', path: '/inventory/products', desc: 'Manage rice, dal, paddy, pulses, units & HSN codes.' },
      { name: 'Warehouses / Godowns', path: '/inventory/warehouses', desc: 'Add or manage mill godowns and storage locations.' },
      { name: 'Inward & Outward', path: '/inventory/movements', desc: 'Log stock movements and check dispatch history.' },
      { name: 'Transfers & Adjustments', path: '/inventory/transfers', desc: 'Move stock between godowns, post opening stock, or adjust quantities.' },
      { name: 'Production / Milling', path: '/production', desc: 'Record raw → finished milling batches with MBT voucher series.' },
    ],
    rules: [
      'Products in Transfers, Production, and Sales Invoices are strictly tied to the selected godown.',
      'Recording a milling batch automatically reduces raw material stock and increases finished product stock in the chosen godown.',
      'You cannot delete a warehouse that still holds non-zero stock.',
    ],
    tips: [
      'Long godown names automatically truncate cleanly with "..." — hover over them to read the full name.',
      'Track milling differences (e.g., 50 Qtl paddy → 30 Qtl rice) by recording the remaining 20 Qtl under by-products (Bhusa/Husk, Polish/Bran, Broken Rice).',
    ],
  },
  {
    id: 'sales-invoices',
    category: 'sales',
    title: 'Sales Invoices, Jute/Bori, PDF & Sharing Flow',
    subtitle: 'Create GST invoices tied to godown stock, collect payments & share links on WhatsApp/Email',
    route: '/sales/invoices',
    roles: ['SE', 'AC', 'OW'],
    overview:
      'Create Tax Invoices or Bills of Supply with automatic godown-tied stock display, CGST/SGST (intra-state) or IGST (inter-state), Transport, Loading, Jute/Bori Charges, and Other charges. Share invoices via WhatsApp or Email using a secure 14-day public PDF download link.',
    steps: [
      { title: 'Create Invoice Draft', detail: 'Go to Sales Invoices → New Invoice (/sales/invoices/new). Pick Customer, Invoice Date, Due Date, and Billing/Shipping details.' },
      { title: 'Add Product Lines (Godown-Linked)', detail: 'Pick a Godown on each line — the Product / Variety dropdown shows only items tied to that godown along with live available stock.' },
      { title: 'Enter Extra Charges & Jute/Bori', detail: 'Add Transport, Loading, Jute/Bori Charges, and Other charges inside Invoice Totals. If Transport + Loading exceeds 20% of goods value, the system shows a warning toast.' },
      { title: 'Submit & Approve', detail: 'Save & Submit to assign invoice number (INV/YY-YY/XXXX). Once approved, it posts to Customer Receivables (1100), Sales (4001), Other Income (4100), and GST Output accounts.' },
      { title: 'Share on WhatsApp / Email', detail: 'On Invoice Detail, click WhatsApp or Email to share a 14-day public PDF download link (no unwanted local download is triggered). Click PDF only when you want to download locally.' },
      { title: 'Record Customer Payment', detail: 'Click Record Payment on the Invoice Detail page. For non-Cash modes, attach PDF/Image payment proof — it appears inside Invoice Supporting Attachments.' },
    ],
    actions: [
      { name: 'Sales Invoices', path: '/sales/invoices', desc: 'List, filter by status (Issued, Paid, Overdue), and view totals.' },
      { name: 'New Sales Invoice', path: '/sales/invoices/new', desc: 'Create a GST invoice with godown-tied stock and Jute/Bori charges.' },
    ],
    rules: [
      'No default attachment is auto-attached when creating an invoice — only files you actually upload appear.',
      'Freight + loading recovery above 20% of goods value triggers a FREIGHT_LOADING_HIGH warning.',
      'Sales income counts toward Dashboard profit only when customer payment is received (unpaid bills show as Upcoming / Due).',
      'WhatsApp, Email, and PDF Download buttons run independently — clicking one never activates the others.',
    ],
    tips: [
      'Verify HSN codes and tax treatment on freight/Jute-Bori with your CA (INV/26-27/0001, 0002, and 0007 are flagged for CA review in /api/v1/accounting/reports/ca-review).',
    ],
  },
  {
    id: 'sales-returns-receipts',
    category: 'returns',
    title: 'Sales Returns, Credit/Debit Notes & Receipts',
    subtitle: 'Handle customer returns, adjustments, and payment screenshot verification',
    route: '/sales/returns',
    roles: ['SE', 'AC', 'OW'],
    overview:
      'Use Returns & Notes when a customer returns goods or needs a price adjustment (Credit Note / Debit Note). Use Receipts & Screenshots to record incoming customer payments, allocate them against invoices, and attach UPI/NEFT/RTGS screenshots.',
    steps: [
      { title: 'Record Sales Return', detail: 'Open Returns & Notes (/sales/returns), select the approved Sales Invoice, enter returned quantities, reason, and submit for approval.' },
      { title: 'Create Credit / Debit Note', detail: 'Use the Notes tab to issue price difference or freight adjustment notes linked to a customer or vendor invoice.' },
      { title: 'Record Customer Receipt', detail: 'Open Receipts & Screenshots (/receipts/new). Pick Customer, Date, Amount, Payment Mode (Cash/UPI/NEFT/RTGS/Cheque), Company Bank, UTR/RRN, and attach proof screenshot.' },
      { title: 'Allocate to Invoices', detail: 'Allocate received funds against one or more approved invoices — any leftover amount stays safely as an unallocated advance.' },
    ],
    actions: [
      { name: 'Returns & Notes', path: '/sales/returns', desc: 'Sales returns, Credit Notes, and Debit Notes.' },
      { name: 'Receipts & Screenshots', path: '/receipts', desc: 'Track incoming customer receipts and payment proofs.' },
    ],
    rules: [
      'Cash receipts of ₹2,00,000 or more per customer per day trigger a Sec 269ST warning (confirm with CA).',
      'Payment screenshots can be previewed in-app or downloaded using secure signed URLs.',
    ],
    tips: [
      'Manual journal receipts against Sundry Debtors (1100) are tracked as "On Account" and automatically included in the Full Accounts Report.',
    ],
  },
  {
    id: 'payments-expenses-accounts',
    category: 'accounts',
    title: 'Payments, Expenses, Accounting & Full Reports',
    subtitle: 'Paid Out vs Received tabs, In-House Expenses, Simple Ledgers, Books, Full PDF/Excel Report & Bank Matching',
    route: '/payments',
    roles: ['AC', 'OW'],
    overview:
      'All money tracking is written in simple, plain English (no confusing CA jargon). Track Paid Out & Received payments on one page, record standalone in-house mill expenses, inspect Party/Account Statements, check Cash/Bank Books, reconcile bank statements, and download the complete Accounts Department Report (PDF with charts + 12-sheet Excel with live formula Checks).',
    steps: [
      { title: 'Payments & Advances (/payments)', detail: 'Switch between Paid Out (Vendors & Transporters) and Received Payments (Customers). Party badges clearly label Vendor, Transporter, and Customer. Top 3 cards show unfiltered totals: Approved, Unallocated Advances, and To Pay to Vendors / To Receive from Customers.' },
      { title: 'In-House Mill Expenses (/expenses)', detail: 'Click New Expense to record standalone expenses (electricity, diesel, repairs, wages, tea/snacks). Include Unit/Area, Bill/Meter #, optional GST + IGST, and attach proof (hidden for Cash). Purchase extra charges stay inside Purchases and appear in Ledger Expenses automatically.' },
      { title: 'Ledgers & Statements (/accounting/ledgers)', detail: 'View Vendors (To Pay), Customers (To Collect), All Accounts, Purchases, Sales, and Expenses — every filter includes an "All" option and reads strictly live DB data.' },
      { title: 'Daily, Cash & Bank Books (/accounting/books)', detail: 'Inspect Day Book, Cash Book, Bank Book, and General Ledger across any date range.' },
      { title: 'Profit & Business Summary (/accounting/statements)', detail: 'Check Trial Balance, Profit & Loss, What You Own vs Owe (Balance Sheet), and Stock Value. Negative Cash/Bank appears cleanly under Liabilities with red warning banners.' },
      { title: 'Download Full Accounts Report', detail: 'Click Full Accounts Report on Statements, Ledgers, or Books. Choose This Month, This FY, or Custom Dates, then click PDF (with Charts), Excel (.xlsx — 12 sheets with live formulas & Checks), or Download Both. Each button runs independently.' },
      { title: 'Bank Matching (/bank/statements)', detail: 'Upload bank statement CSV/Excel files and reconcile against recorded payments, receipts, and expenses.' },
    ],
    actions: [
      { name: 'Payments & Advances', path: '/payments', desc: 'Paid Out & Received tabs, KPI totals, proofs, and PDF vouchers.' },
      { name: 'Expenses', path: '/expenses', desc: 'Standalone in-house mill expenses & category manager.' },
      { name: 'Account List', path: '/accounting/accounts', desc: 'Chart of Accounts grouped by Assets, Liabilities, Equity, Income & Expense.' },
      { name: 'Manual Entries & Transfers', path: '/accounting/vouchers', desc: 'Manual journal entries and bank-to-cash Contra transfers.' },
      { name: 'Party & Account Statements', path: '/accounting/ledgers', desc: 'Live statements for vendors, customers, purchases, sales, and expenses.' },
      { name: 'Daily, Cash & Bank Books', path: '/accounting/books', desc: 'Day Book, Cash Book, Bank Book, and General Ledger.' },
      { name: 'Profit & Business Summary', path: '/accounting/statements', desc: 'Trial Balance, P&L, Balance Sheet & Stock Value.' },
      { name: 'Bank Matching', path: '/bank/statements', desc: 'Import and match bank statements against ERP vouchers.' },
    ],
    rules: [
      'Cash Guard: The server blocks ANY entry (same-day, back-dated, or reversal) that makes Cash in Hand (1001) negative on ANY date, or pushes a Bank account below its configured overdraft limit. Row locking (FOR UPDATE) prevents concurrent payments from racing past zero.',
      'Reversals Only: Posted journal entries can NEVER be edited or deleted (enforced by 8 PostgreSQL triggers). Corrections must be posted as reversals.',
      'Tie-Out Gate: Full Accounts Report downloads are blocked automatically if any independent ledger tie-out check fails.',
      'Profit stays labeled "Provisional - closing stock not updated" until a finalized stock valuation is saved.',
    ],
    tips: [
      'Check the Checks tab inside the downloaded Excel workbook — every single row uses live Excel formulas showing PASS/FAIL.',
    ],
  },
  {
    id: 'parties-admin',
    category: 'admin',
    title: 'Parties, Reports, Documents & Administration',
    subtitle: 'Vendors, Customers, Transporters, Document Centre, Users, Roles, Activity Log & Company Settings',
    route: '/admin/settings',
    roles: ['OW', 'PM', 'SE', 'AC'],
    overview:
      'Manage master records (Vendors + Bank Accounts, Customers, Transporters), browse all uploaded proofs in the Document Centre, and control security from Administration (Users, Roles & Permissions, Approval Rules, immutable Activity Log, and Company Settings).',
    steps: [
      { title: 'Manage Parties', detail: 'Add or import Vendors (/vendors), Customers (/customers), and Transporters (/transporters). Add vendor bank details (IFSC, Account #, UPI) on Vendor Detail — encrypted at rest.' },
      { title: 'Use Document Centre', detail: 'Open /documents to find every uploaded bill, weighbridge slip, and payment screenshot across Purchases, Pickups, Invoices, Receipts, Payments, and Expenses.' },
      { title: 'Configure Company Bank Accounts', detail: 'In Company Settings (/admin/settings), add, edit, activate/deactivate, or delete inactive zero-balance unused bank accounts.' },
      { title: 'Super Admin Only Mode', detail: 'Toggle Super Admin Only Mode inside Company Settings to restrict login & approvals strictly to Owner (OW) during maintenance or audits. Non-OW users see a neutral temporary-unavailability message.' },
      { title: 'Review Audit Trail', detail: 'Open Activity Log (/admin/activity) to inspect every user action, timestamp, IP, and before/after values (append-only, cannot be switched off).' },
    ],
    actions: [
      { name: 'Vendors', path: '/vendors', desc: 'Supplier master, opening balance, payment terms & bank details.' },
      { name: 'Customers', path: '/customers', desc: 'Customer master, GSTIN, credit limit & statements.' },
      { name: 'Transporters', path: '/transporters', desc: 'Transporter directory and linked pickup vehicles.' },
      { name: 'Reports Hub', path: '/reports', desc: 'Operational and financial reports explorer.' },
      { name: 'Document Centre', path: '/documents', desc: 'Central archive of all bills, slips & payment proofs.' },
      { name: 'Users', path: '/admin/users', desc: 'Create, activate/deactivate staff accounts and assign roles.' },
      { name: 'Roles & Permissions', path: '/admin/roles', desc: 'Fine-tune module permissions per role.' },
      { name: 'Activity Log', path: '/admin/activity', desc: 'Immutable append-only audit trail.' },
      { name: 'Approval Rules', path: '/admin/approvals', desc: 'Configure multi-level approval policies.' },
      { name: 'Company Settings', path: '/admin/settings', desc: 'Company profile, bank accounts, Super Admin Only Mode & period settings.' },
    ],
    rules: [
      'Inactive bank accounts can only be deleted if they are non-default, have zero opening balance, and have zero linked transactions.',
      'Never share Super Admin credentials; every action is permanently logged.',
    ],
    tips: [
      'Set party payment terms (paymentTermsDays) accurately on Vendors & Customers so aging buckets stay accurate.',
    ],
  },
];

export const GUIDE_FAQS = [
  {
    q: 'Why is /expenses empty even though /accounting/ledgers → Expenses shows entries?',
    a: 'The Expenses page (/expenses) only shows standalone in-house expense vouchers (electricity, diesel, repairs, staff tea/snacks). Entries shown in the Expenses ledger come automatically from extra charges (Transportation, Loading, Labour, Commission, Other) posted on approved Purchase bills.',
  },
  {
    q: 'Why did the system block my payment or reversal with "NEGATIVE_CASH_BLOCKED"?',
    a: 'The server checks your running Cash in Hand balance on every date from the entry date forward (including back-dated entries and reversals). If any date would drop below ₹0.00, the entry is blocked to protect cash accuracy. Inflows that improve an already-negative balance are still allowed.',
  },
  {
    q: 'Why is the "Possible Duplicate Purchase" dialog asking for a reason?',
    a: 'Another non-cancelled purchase (even from a different vendor) has the exact same net amount and total charges within 3 days. You must type a clear reason (minimum 5 characters) at BOTH save time and approval time so the override is audited.',
  },
  {
    q: 'Why does the Full Accounts Report label profit as "Provisional"?',
    a: 'Because closing stock has not yet been re-valued from a finalized physical stock valuation — the report is temporarily using the opening stock ledger balance (1200). Once stock valuation is posted, the Provisional warning disappears automatically.',
  },
  {
    q: 'Can I edit or delete a posted journal entry if I made a mistake?',
    a: 'No. Double-entry integrity is enforced by PostgreSQL triggers — posted entries are strictly immutable. Always correct a mistake by posting a Reversal entry and then recording the corrected voucher.',
  },
  {
    q: 'How do I remove an old inactive company bank account?',
    a: 'Go to Company Settings (/admin/settings). Only inactive, non-default bank accounts with zero opening balance and zero linked transactions can be permanently deleted. Used bank accounts stay preserved for audit history.',
  },
];
