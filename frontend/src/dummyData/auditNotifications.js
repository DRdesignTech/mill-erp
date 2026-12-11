import { SEED_USERS } from '@/dummyData/users';
import { dateDaysAgo } from '@/dummyData/seedRandom';

function buildActivityLogs() {
  const actions = [
    ['Purchase', 'Approved', 'Approved purchase voucher PUR/26-27/0065 (₹38,420.00)', 'usr-pm'],
    ['Excel Import', 'Uploaded', 'Uploaded ganesh_mandi_dec02_review.xlsx (3 rows)', 'usr-pe'],
    ['Pickup', 'Delivered', 'Marked pickup PKP/26-27/0020 delivered — 1,200.000 KG at Godown A', 'usr-pe'],
    ['Receipt', 'Created', 'Recorded receipt RCT/26-27/0045 (₹50,000.00) with payment screenshot', 'usr-ac'],
    ['Sales Invoice', 'Issued', 'Issued invoice INV/26-27/0054 for Golden Harvest Exports', 'usr-se'],
    ['Bank Reconciliation', 'Matched', 'Matched HDFC statement row UTR26HDFC20000 with RCT/26-27/0001', 'usr-ac'],
    ['Expense', 'Approved', 'Approved expense EXP/26-27/0034 (Electricity)', 'usr-ow'],
    ['Production', 'Completed', 'Completed milling batch MILL/26-27/0015 (73.0% yield)', 'usr-sm'],
    ['Purchase', 'Cancelled', 'Cancelled duplicate entry PUR/26-27/0079 with authorization', 'usr-ow'],
    ['Roles', 'Updated', 'Reviewed role permission matrix for Purchase Manager', 'usr-ow'],
    ['Payment', 'Approved', 'Approved vendor payment PAY/26-27/0031 (₹40,000.00 advance)', 'usr-ow'],
    ['Stock', 'Adjusted', 'Posted stock adjustment ADJ/26-27/0001 (-145.000 KG shrinkage)', 'usr-sm'],
  ];

  const logs = [];
  for (let i = 0; i < 32; i++) {
    const [module, action, details, userId] = actions[i % actions.length];
    const user = SEED_USERS.find((u) => u.id === userId) || SEED_USERS[0];
    const d = dateDaysAgo(Math.floor(i / 2));
    logs.push({
      id: `act-${i + 1}`,
      timestamp: `${d}T${String(9 + (i % 9)).padStart(2, '0')}:${String((i * 11) % 60).padStart(2, '0')}:00+05:30`,
      userId: user.id,
      userName: user.name,
      roleCode: user.roleCode,
      module,
      action,
      details,
    });
  }
  return logs;
}

export const SEED_ACTIVITY_LOGS = buildActivityLogs();

export const SEED_NOTIFICATIONS = [
  {
    id: 'ntf-1',
    type: 'Excel Uploaded',
    title: 'New Excel file uploaded',
    message: 'balaji_katni_dec04.xlsx uploaded by Vikram Pawar for processing.',
    route: '/purchase-imports',
    createdAt: '2026-12-04T09:10:00+05:30',
    read: false,
    roles: ['OW', 'PM', 'PE'],
  },
  {
    id: 'ntf-2',
    type: 'Excel Ready',
    title: 'Excel processing completed',
    message: 'ganesh_mandi_dec02_review.xlsx is ready for review (1 valid, 1 error, 1 duplicate).',
    route: '/purchase-imports/imp-5/review',
    createdAt: '2026-12-04T08:45:00+05:30',
    read: false,
    roles: ['OW', 'PM', 'PE'],
  },
  {
    id: 'ntf-3',
    type: 'Excel Failed',
    title: 'Failed Excel processing',
    message: 'corrupted_mandi_scan.xls failed: Worksheet header row could not be detected.',
    route: '/purchase-imports',
    createdAt: '2026-12-01T18:05:00+05:30',
    read: false,
    roles: ['OW', 'PM', 'PE'],
  },
  {
    id: 'ntf-4',
    type: 'Purchase Approval',
    title: 'Purchase entry awaiting approval',
    message: '5 purchase vouchers (PUR/26-27/0069 to 0073) are pending approval.',
    route: '/approvals',
    createdAt: '2026-12-04T08:20:00+05:30',
    read: false,
    roles: ['OW', 'PM', 'AC'],
  },
  {
    id: 'ntf-5',
    type: 'Duplicate Detected',
    title: 'Duplicate purchase detected',
    message: 'Row 3 in ganesh_mandi_dec02_review.xlsx matches existing purchase on 04-11-2026.',
    route: '/purchase-imports/imp-5/review',
    createdAt: '2026-12-02T16:42:00+05:30',
    read: false,
    roles: ['OW', 'PM'],
  },
  {
    id: 'ntf-6',
    type: 'Pickup Pending',
    title: 'Material pickup pending',
    message: '3 pickups (PKP/26-27/0028 to 0030) await market collection assignment.',
    route: '/pickups',
    createdAt: '2026-12-04T07:50:00+05:30',
    read: false,
    roles: ['OW', 'PM', 'PE', 'SM'],
  },
  {
    id: 'ntf-7',
    type: 'Material Received',
    title: 'Material received at the mill',
    message: 'PKP/26-27/0020 delivered to Godown A — weighbridge slip uploaded.',
    route: '/pickups/pkp-20',
    createdAt: '2026-12-03T17:45:00+05:30',
    read: true,
    roles: ['OW', 'PM', 'PE', 'SM'],
  },
  {
    id: 'ntf-8',
    type: 'Overdue Payment',
    title: 'Customer payment overdue',
    message: 'INV/26-27/0043 (Deccan SuperBazaar Pvt Ltd — ₹50,000.00) is past due date.',
    route: '/sales/invoices/inv-43',
    createdAt: '2026-12-04T08:00:00+05:30',
    read: false,
    roles: ['OW', 'AC', 'SE'],
  },
  {
    id: 'ntf-9',
    type: 'Vendor Due',
    title: 'Vendor payment due',
    message: '6 vendor purchase vouchers are overdue for settlement.',
    route: '/payments',
    createdAt: '2026-12-03T15:30:00+05:30',
    read: true,
    roles: ['OW', 'AC', 'PM'],
  },
  {
    id: 'ntf-10',
    type: 'Low Stock',
    title: 'Low stock alert (4 varieties)',
    message: '1121 Basmati Paddy, Basmati Tibar, Moong Dal Chilka & Urad Dal Gota are below reorder level.',
    route: '/inventory/stock',
    createdAt: '2026-12-04T07:30:00+05:30',
    read: false,
    roles: ['OW', 'SM', 'PM', 'SE'],
  },
];
