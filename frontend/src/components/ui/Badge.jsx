import {
  LuCircleCheck,
  LuClock,
  LuTriangleAlert,
  LuCircleX,
  LuInfo,
  LuTruck,
  LuCopy,
  LuFileText,
  LuRotateCcw,
  LuBan,
  LuPackageCheck,
} from 'react-icons/lu';

const VARIANT_CLASSES = {
  success: 'bg-success-soft text-success border-success/25',
  warning: 'bg-warning-soft text-warning border-warning/25',
  danger: 'bg-danger-soft text-danger border-danger/25',
  info: 'bg-info-soft text-info border-info/25',
  neutral: 'bg-surface-alt text-muted border-border',
};

const STATUS_CONFIG = {
  // General & Approval
  Approved: { variant: 'success', icon: LuCircleCheck },
  Active: { variant: 'success', icon: LuCircleCheck },
  Completed: { variant: 'success', icon: LuCircleCheck },
  Valid: { variant: 'success', icon: LuCircleCheck },
  Paid: { variant: 'success', icon: LuCircleCheck },
  Matched: { variant: 'success', icon: LuCircleCheck },
  Delivered: { variant: 'success', icon: LuPackageCheck },

  // Pending / Partial / Suggested / Warning
  'Pending Approval': { variant: 'warning', icon: LuClock },
  Pending: { variant: 'warning', icon: LuClock },
  'Partially Paid': { variant: 'warning', icon: LuTriangleAlert },
  'Needs Mapping': { variant: 'warning', icon: LuTriangleAlert },
  'Ready for Review': { variant: 'info', icon: LuFileText },
  Suggested: { variant: 'warning', icon: LuTriangleAlert },
  'Not reconciled': { variant: 'warning', icon: LuClock },
  'Picked Up': { variant: 'info', icon: LuTruck },
  'In Transit': { variant: 'info', icon: LuTruck },
  Issued: { variant: 'info', icon: LuFileText },
  Uploaded: { variant: 'info', icon: LuInfo },
  Processing: { variant: 'info', icon: LuClock },

  // Errors / Overdue / Rejected / Cancelled
  Overdue: { variant: 'danger', icon: LuTriangleAlert },
  Error: { variant: 'danger', icon: LuCircleX },
  Failed: { variant: 'danger', icon: LuCircleX },
  Rejected: { variant: 'danger', icon: LuCircleX },
  Cancelled: { variant: 'danger', icon: LuBan },
  Duplicate: { variant: 'danger', icon: LuCopy },
  Unpaid: { variant: 'danger', icon: LuTriangleAlert },
  'Low Stock': { variant: 'danger', icon: LuTriangleAlert },

  // Neutral / Draft / Returned
  Draft: { variant: 'neutral', icon: LuFileText },
  Inactive: { variant: 'neutral', icon: LuBan },
  Unmatched: { variant: 'neutral', icon: LuInfo },
  Returned: { variant: 'warning', icon: LuRotateCcw },
  Manual: { variant: 'neutral', icon: LuFileText },
  Excel: { variant: 'info', icon: LuFileText },

  // Backend Canonical Enums (M3 / M4)
  APPROVED: { variant: 'success', icon: LuCircleCheck },
  ACTIVE: { variant: 'success', icon: LuCircleCheck },
  COMPLETED: { variant: 'success', icon: LuCircleCheck },
  VALID: { variant: 'success', icon: LuCircleCheck },
  IMPORTED: { variant: 'success', icon: LuCircleCheck },
  PAID: { variant: 'success', icon: LuCircleCheck },
  PENDING_APPROVAL: { variant: 'warning', icon: LuClock },
  PARTIAL: { variant: 'warning', icon: LuTriangleAlert },
  PARTIALLY_APPROVED: { variant: 'warning', icon: LuClock },
  WARNING: { variant: 'warning', icon: LuTriangleAlert },
  NEEDS_MAPPING: { variant: 'warning', icon: LuTriangleAlert },
  READY_FOR_REVIEW: { variant: 'info', icon: LuFileText },
  QUEUED: { variant: 'info', icon: LuClock },
  PROCESSING: { variant: 'info', icon: LuClock },
  UPLOADED: { variant: 'info', icon: LuInfo },
  DRAFT: { variant: 'neutral', icon: LuFileText },
  DRAFT_STAGED: { variant: 'neutral', icon: LuFileText },
  SKIPPED: { variant: 'neutral', icon: LuBan },
  SKIPPED_BLANK: { variant: 'neutral', icon: LuBan },
  SKIPPED_SUMMARY: { variant: 'neutral', icon: LuBan },
  RETURNED: { variant: 'warning', icon: LuRotateCcw },
  ERROR: { variant: 'danger', icon: LuCircleX },
  FAILED: { variant: 'danger', icon: LuCircleX },
  REJECTED: { variant: 'danger', icon: LuCircleX },
  CANCELLED: { variant: 'danger', icon: LuBan },
  UNPAID: { variant: 'danger', icon: LuTriangleAlert },
  MANUAL: { variant: 'neutral', icon: LuFileText },
  EXCEL_IMPORT: { variant: 'info', icon: LuFileText },

  // Backend M5 Enums (Pickups & Stock)
  PENDING: { variant: 'warning', icon: LuClock },
  PICKED_UP: { variant: 'info', icon: LuTruck },
  IN_TRANSIT: { variant: 'info', icon: LuTruck },
  DELIVERED: { variant: 'success', icon: LuPackageCheck },
  POSTED: { variant: 'success', icon: LuCircleCheck },
  REVERSED: { variant: 'danger', icon: LuRotateCcw },
  OPEN: { variant: 'danger', icon: LuTriangleAlert },
  ACKNOWLEDGED: { variant: 'warning', icon: LuClock },
  RESOLVED: { variant: 'success', icon: LuCircleCheck },
};

export default function Badge({ status, variant, icon, children, className = '' }) {
  const mapped = status ? STATUS_CONFIG[status] : null;
  const resolvedVariant = variant || mapped?.variant || 'neutral';
  const Icon = icon || mapped?.icon || LuInfo;
  const label = children || status;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
        VARIANT_CLASSES[resolvedVariant] || VARIANT_CLASSES.neutral
      } ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
