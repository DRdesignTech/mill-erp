import { useSelector } from 'react-redux';
import { LuPrinter } from 'react-icons/lu';
import Button from '@/components/ui/Button';

export default function PrintLayout({ documentTitle, voucherNumber, children, extraToolbar }) {
  const company = useSelector((state) => state.admin.companySettings);

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-end gap-2">
        {extraToolbar}
        <Button variant="secondary" size="sm" icon={LuPrinter} onClick={() => window.print()}>
          Print / Save PDF (A4)
        </Button>
      </div>

      <div className="print-container rounded-lg border border-border bg-surface p-6 sm:p-8 shadow-xs">
        <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b-2 border-border pb-4 mb-5">
          <div>
            <h2 className="text-lg font-bold font-heading-strict text-main">{company.companyName}</h2>
            <p className="text-xs text-muted">{company.legalName}</p>
            <p className="text-xs text-muted mt-1">{company.address}</p>
            <p className="text-xs text-main mt-1 tabular-nums-slashed">
              GSTIN: <span className="font-bold">{company.gstin}</span> • PAN: {company.pan} • Ph: {company.phone}
            </p>
          </div>
          <div className="sm:text-right">
            <span className="inline-block rounded bg-secondary text-secondary-fg px-3 py-1 text-xs font-bold uppercase tracking-wide">
              {documentTitle}
            </span>
            {voucherNumber && (
              <p className="text-sm font-bold text-main mt-2 tabular-nums-slashed">{voucherNumber}</p>
            )}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
