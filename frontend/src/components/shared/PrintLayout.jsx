import { useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPrinter } from 'react-icons/lu';
import { fetchCompanySettingsThunk } from '@/store/slices/adminSlice';
import Button from '@/components/ui/Button';

export default function PrintLayout({ documentTitle, voucherNumber, children, extraToolbar }) {
  const dispatch = useDispatch();
  const rawSettings = useSelector((state) => state.admin.companySettings);
  const company = rawSettings?.company || rawSettings || {};

  useEffect(() => {
    if (!company?.companyName && !company?.gstin) {
      dispatch(fetchCompanySettingsThunk());
    }
  }, [dispatch, company?.companyName, company?.gstin]);

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-end gap-2">
        {extraToolbar}
        <Button variant="secondary" size="sm" icon={LuPrinter} onClick={() => window.print()}>
          Print / Save PDF (A4)
        </Button>
      </div>

      <div className="print-container rounded-lg border border-border bg-surface p-6 sm:p-8 print:p-6 shadow-xs">
        <header className="flex flex-col sm:flex-row print:flex-row sm:items-start print:items-start sm:justify-between print:justify-between gap-6 border-b-2 border-border pt-1 pb-5 mb-6">
          <div className="space-y-1">
            <h2 className="text-lg font-bold font-heading-strict text-main">{company.companyName}</h2>
            <p className="text-xs text-muted">{company.address}</p>
            <p className="text-xs text-main tabular-nums-slashed">
              GSTIN: <span className="font-bold">{company.gstin}</span> • PAN: {company.pan} • Ph: {company.phone}
            </p>
          </div>
          <div className="sm:text-right print:text-right shrink-0 space-y-2">
            <span className="inline-block rounded bg-secondary text-secondary-fg px-3 py-1 text-xs font-bold uppercase tracking-wide">
              {documentTitle}
            </span>
            {voucherNumber && (
              <p className="text-sm font-bold text-main tabular-nums-slashed">{voucherNumber}</p>
            )}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
