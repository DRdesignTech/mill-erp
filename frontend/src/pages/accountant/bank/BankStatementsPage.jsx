import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuUpload, LuEye, LuSparkles, LuRefreshCw } from 'react-icons/lu';
import { uploadBankStatementThunk } from '@/store/slices/accountingSlice';
import { ACCOUNT_IDS } from '@/utils/accounting';
import { formatDateTime } from '@/utils/formatters';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function BankStatementsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const statements = useSelector((state) => state.accounting.bankStatements);
  const receipts = useSelector((state) => state.salesFinance.receipts);
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [bankAccountId, setBankAccountId] = useState(ACCOUNT_IDS.BANK_HDFC);
  const [uploading, setUploading] = useState(false);

  const buildSimulatedStatementRows = () => {
    const latestInv = invoices.find((i) => i.grandTotalPaise === 5000000) || invoices[42] || invoices[0];
    const latestRct = receipts.find((r) => r.status !== 'Cancelled' && !r.reconciled) || receipts[0];
    return [
      {
        id: `bsr-${Date.now()}-1`,
        date: '2026-12-04',
        description: `NEFT CR-DECCAN SUPERBAZAAR-${latestRct?.utr || 'UTR26DEC50000'}`,
        reference: latestRct?.utr || 'UTR26DEC50000',
        debitPaise: 0,
        creditPaise: 5000000,
        balancePaise: 167450000,
        status: 'Suggested',
        matchedType: 'invoice',
        matchedId: latestInv?.id,
        matchedVoucherNumber: latestInv?.invoiceNumber || 'INV/26-27/0043',
        suggestedPartyName: 'Deccan SuperBazaar Pvt Ltd',
        matchReason: 'Exact ₹50,000.00 credit matches outstanding invoice & UTR reference',
      },
      {
        id: `bsr-${Date.now()}-2`,
        date: '2026-12-04',
        description: 'RTGS/NEFT PROCESSING FEE',
        reference: 'BANKCHG1204',
        debitPaise: 23600,
        creditPaise: 0,
        balancePaise: 167426400,
        status: 'Unmatched',
        matchedType: null,
        matchedId: null,
        matchedVoucherNumber: null,
        suggestedPartyName: null,
        matchReason: 'No matching expense voucher found',
      },
    ];
  };

  const handleUpload = async (fileName = 'HDFC_Dec2026_LiveDemo.csv') => {
    setUploading(true);
    try {
      const bankName = bankAccountId === ACCOUNT_IDS.BANK_SBI ? 'State Bank of India (..1650)' : 'HDFC Bank Ltd. (..9104)';
      const saved = await dispatch(
        uploadBankStatementThunk({
          fileName,
          bankAccountId,
          bankName,
          periodFrom: '2026-12-01',
          periodTo: '2026-12-04',
          uploadedBy: currentUser?.id,
          rows: buildSimulatedStatementRows(),
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Bank Reconciliation', action: 'Uploaded', details: `Uploaded bank statement ${saved.fileName}` }));
      dispatch(pushToast({ type: 'success', message: `Extracted ${saved.rows.length} transactions from ${saved.fileName}.` }));
      navigate(`/bank/reconcile/${saved.id}`);
    } finally {
      setUploading(false);
    }
  };

  const rows = statements.map((s) => ({
    ...s,
    totalRows: s.rows.length,
    matchedCount: s.rows.filter((r) => r.status === 'Matched').length,
    pendingCount: s.rows.filter((r) => r.status === 'Suggested' || r.status === 'Unmatched').length,
  }));

  const columns = [
    { key: 'fileName', label: 'Statement File', render: (r) => <span className="font-bold">{r.fileName}</span> },
    { key: 'bankName', label: 'Bank Account' },
    { key: 'uploadedAt', label: 'Uploaded At', render: (r) => formatDateTime(r.uploadedAt) },
    { key: 'totalRows', label: 'Rows', align: 'right', cellClassName: 'tabular-nums-slashed' },
    { key: 'matchedCount', label: 'Matched', align: 'right', render: (r) => <Badge status="Matched">{r.matchedCount}</Badge> },
    { key: 'pendingCount', label: 'Needs Review', align: 'right', render: (r) => <Badge status={r.pendingCount > 0 ? 'Suggested' : 'Matched'}>{r.pendingCount}</Badge> },
    {
      key: 'actions',
      label: 'Reconcile',
      render: (r) => (
        <Button size="xs" icon={LuEye} onClick={() => navigate(`/bank/reconcile/${r.id}`)}>
          Open Matching
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bank Statement Upload & Reconciliation"
        subtitle="Upload Excel, CSV, or PDF bank statements to match UTR/RRN transfers against invoices, receipts, and payments"
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={LuRefreshCw}
            onClick={() => dispatch(pushToast({ type: 'info', message: 'Bank statements refreshed.' }))}
          >
            Refresh
          </Button>
        }
      />

      <Card title="Upload New Bank Statement" subtitle="Supports .xlsx, .xls, .csv, and .pdf (simulated extraction)">
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Mill Bank Account"
            value={bankAccountId}
            onChange={(e) => setBankAccountId(e.target.value)}
            options={[
              { value: ACCOUNT_IDS.BANK_HDFC, label: 'HDFC Bank Ltd. (..9104)' },
              { value: ACCOUNT_IDS.BANK_SBI, label: 'State Bank of India (..1650)' },
            ]}
          />
          <label className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-border bg-surface-alt text-xs font-bold text-main cursor-pointer hover:bg-surface">
            <LuUpload className="h-4 w-4" />
            <span>Choose Statement File</span>
            <input
              type="file"
              accept=".csv,.xlsx,.xls,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUpload(f.name);
              }}
            />
          </label>
          <Button variant="secondary" size="sm" icon={LuSparkles} loading={uploading} onClick={() => handleUpload()}>
            Try Sample Bank Statement
          </Button>
        </div>
      </Card>

      <DataTable columns={columns} data={rows} onRowClick={(r) => navigate(`/bank/reconcile/${r.id}`)} />
    </div>
  );
}
