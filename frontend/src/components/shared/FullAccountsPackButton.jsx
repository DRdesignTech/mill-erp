import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { LuFileDown, LuFileSpreadsheet, LuFileText } from 'react-icons/lu';
import { accountingService } from '@/services/accountingService';
import { getTodayIstIso } from '@/utils/validators';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';

function getCurrentFyStart() {
  const today = getTodayIstIso();
  const [y, m] = today.split('-').map(Number);
  const startYear = m >= 4 ? y : y - 1;
  return `${startYear}-04-01`;
}

function getCurrentMonthStart() {
  const today = getTodayIstIso();
  return `${today.slice(0, 7)}-01`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Reusable one-click "Full Accounts Report" button + date range modal
 * that exports the complete Accounts Department MIS Pack as:
 *  - PDF with vector charts (P&L, Spend Donut, Monthly Cash Flow, AR/AP Aging)
 *  - Multi-sheet Excel workbook (.xlsx) with formulas
 */
export default function FullAccountsPackButton({ size = 'sm', variant = 'primary', label = 'Full Accounts Report' }) {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const [open, setOpen] = useState(false);
  const [fromDate, setFromDate] = useState(getCurrentFyStart);
  const [toDate, setToDate] = useState(getTodayIstIso);
  const [busyPdf, setBusyPdf] = useState(false);
  const [busyExcel, setBusyExcel] = useState(false);
  const [busyBoth, setBusyBoth] = useState(false);

  if (!can('accounting.reports.view')) return null;

  const downloadFormat = async (format) => {
    if (format === 'pdf') setBusyPdf(true);
    else if (format === 'excel') setBusyExcel(true);
    else setBusyBoth(true);

    try {
      if (format === 'pdf' || format === 'both') {
        const res = await accountingService.downloadFullAccountsPackPdf({ from: fromDate, to: toDate });
        triggerDownload(res.blob, res.filename || `Accounts-Report-${fromDate}-to-${toDate}.pdf`);
      }
      if (format === 'excel' || format === 'both') {
        const res = await accountingService.downloadFullAccountsPackExcel({ from: fromDate, to: toDate });
        triggerDownload(res.blob, res.filename || `Accounts-Report-${fromDate}-to-${toDate}.xlsx`);
      }
      dispatch(
        pushToast({
          type: 'success',
          title: 'Report Downloaded',
          message:
            format === 'both'
              ? 'PDF (with charts) and Excel workbook downloaded.'
              : format === 'pdf'
                ? 'PDF Accounts Report (with charts) downloaded.'
                : 'Excel Accounts Workbook (.xlsx) downloaded.',
        })
      );
      setOpen(false);
    } catch (err) {
      dispatch(
        pushToast({
          type: 'error',
          title: 'Download Failed',
          message: err?.message || 'Unable to generate accounts report.',
        })
      );
    } finally {
      if (format === 'pdf') setBusyPdf(false);
      else if (format === 'excel') setBusyExcel(false);
      else setBusyBoth(false);
    }
  };

  return (
    <>
      <Button size={size} variant={variant} icon={LuFileDown} onClick={() => setOpen(true)}>
        {label}
      </Button>

      <Modal
        open={open}
        onClose={() => !busyPdf && !busyExcel && !busyBoth && setOpen(false)}
        title="Download Full Accounts Department Report"
        size="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted leading-relaxed">
            Includes every rupee in plain language: <strong>Capital / Investment</strong>,{' '}
            <strong>Sales &amp; Purchases</strong>, <strong>All Expenses</strong> (in-house + purchase charges),{' '}
            <strong>Vendors, Transporters &amp; Customers</strong>, <strong>Cash &amp; Bank balances</strong>,{' '}
            <strong>Profit &amp; Loss</strong>, and <strong>charts</strong> in the PDF.
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setFromDate(getCurrentMonthStart());
                setToDate(getTodayIstIso());
              }}
            >
              This Month
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setFromDate(getCurrentFyStart());
                setToDate(getTodayIstIso());
              }}
            >
              This Financial Year
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="From Date"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <Input
              label="To Date"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={busyPdf}
              onClick={() => downloadFormat('pdf')}
              className="flex items-center gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-left transition-colors hover:border-accent hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger/10 text-danger">
                <LuFileText className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-main">
                  {busyPdf ? 'Generating PDF...' : 'PDF Report (with Charts)'}
                </p>
                <p className="text-[11px] text-muted">Visual summary, P&amp;L, aging &amp; parties</p>
              </div>
            </button>

            <button
              type="button"
              disabled={busyExcel}
              onClick={() => downloadFormat('excel')}
              className="flex items-center gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-left transition-colors hover:border-success hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
                <LuFileSpreadsheet className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-main">
                  {busyExcel ? 'Generating Excel...' : 'Excel Workbook (.xlsx)'}
                </p>
                <p className="text-[11px] text-muted">12 sheets with live formulas, Aging &amp; Checks</p>
              </div>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              icon={LuFileDown}
              loading={busyBoth}
              onClick={() => downloadFormat('both')}
            >
              Download Both (PDF + Excel)
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
