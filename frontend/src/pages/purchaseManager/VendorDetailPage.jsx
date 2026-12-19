import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuPencil, LuArrowLeft, LuPower, LuPowerOff } from 'react-icons/lu';
import { vendorsSelectors, togglePartyActiveThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import * as salesFinanceService from '@/services/salesFinanceService';
import { accountingService } from '@/services/accountingService';
import { insightService } from '@/services/insightService';
import { fetchVendorPurchaseHistoryThunk } from '@/store/thunks/purchaseThunks';
import { selectVendorBalances, selectLedgerPostings, selectAllDocuments } from '@/store/selectors/erpSelectors';
import { formatINR, formatDate, maskSensitive, toPaise } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Tabs from '@/components/ui/Tabs';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import DataTable from '@/components/shared/DataTable';
import StatCard from '@/components/shared/StatCard';
import PartyBankAccountsCard from '@/components/shared/PartyBankAccountsCard';

export default function VendorDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();
  const storeVendor = useSelector((state) => vendorsSelectors.selectById(state, id));
  const [summary, setSummary] = useState(null);
  const [liveOutstanding, setLiveOutstanding] = useState(null);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [liveDocs, setLiveDocs] = useState([]);
  const [liveStatement, setLiveStatement] = useState(null);
  const vendor = summary?.party || storeVendor;

  const vendorHistory = useSelector((state) => state.purchases.vendorHistory);
  const storePurchases = useSelector((state) => state.purchases.purchases.filter((p) => p.vendorId === id));
  const purchases = vendorHistory?.summary?.vendor?.id === id && Array.isArray(vendorHistory?.items)
    ? vendorHistory.items
    : storePurchases;

  useEffect(() => {
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    masterService.getPartySummary(id).then(setSummary).catch(() => {});
    salesFinanceService.fetchVendorOutstanding(id).then(setLiveOutstanding).catch(() => {});
    salesFinanceService.fetchVendorPaymentHistory(id, { pageSize: 50 }).then((r) => setPaymentHistory(r.items || [])).catch(() => {});
    insightService.getVendorDocuments(id).then((items) => setLiveDocs(Array.isArray(items) ? items : [])).catch(() => {});
    accountingService.getPartyStatement({ partyId: id }).then(setLiveStatement).catch(() => {});
    dispatch(fetchVendorPurchaseHistoryThunk({ vendorId: id, params: { pageSize: 50 } }));
  }, [dispatch, id]);
  const balances = useSelector(selectVendorBalances);
  const postings = useSelector(selectLedgerPostings);
  const allDocs = useSelector(selectAllDocuments);
  const [tab, setTab] = useState('overview');

  const bal = liveOutstanding
    ? {
        openingPaise: toPaise(liveOutstanding.openingBalance || 0),
        purchasedPaise: toPaise(liveOutstanding.totalPurchased || 0),
        paidPaise: toPaise(liveOutstanding.totalPaid || 0),
        returnsPaise: toPaise(liveOutstanding.totalReturns || liveOutstanding.totalDebits || 0),
        balancePaise: toPaise(liveOutstanding.totalOutstanding ?? liveOutstanding.netOutstanding ?? 0),
      }
    : balances[id] || { openingPaise: 0, purchasedPaise: 0, paidPaise: 0, returnsPaise: 0, balancePaise: 0 };
  const showSensitive = can('vendors.sensitive');

  const ledgerRows = useMemo(() => {
    if (Array.isArray(liveStatement?.lines) && liveStatement.lines.length > 0) {
      return liveStatement.lines.map((l, idx) => ({
        id: l.id || `stmt-${idx}`,
        date: l.entryDate || l.date,
        voucherNumber: l.voucherNumber || '—',
        narration: l.narration || l.description || '—',
        debitPaise: toPaise(l.debit || 0),
        creditPaise: toPaise(l.credit || 0),
      }));
    }
    return postings.filter((p) => p.partyType === 'vendor' && p.partyId === id);
  }, [liveStatement, postings, id]);

  const vendorDocs = useMemo(() => {
    if (liveDocs.length > 0) {
      return liveDocs.map((d) => ({
        id: d.documentId,
        date: d.uploadedAt || d.documentDate,
        docType: d.category,
        fileName: d.fileName,
        reference: d.linkedNumber || d.linkedType || '—',
      }));
    }
    return allDocs.filter((d) => purchases.some((p) => p.voucherNumber === d.reference));
  }, [liveDocs, allDocs, purchases]);

  if (!vendor) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Vendor not found.</p>
        <Button className="mt-3" onClick={() => navigate('/vendors')}>Back to Vendors</Button>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={vendor.name}
        subtitle={`${vendor.code} • ${vendor.vendorType}`}
        badge={<Badge status={vendor.status} />}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/vendors')}>Back</Button>
            {can('vendors.edit') && (
              <>
                <Button size="sm" icon={LuPencil} onClick={() => navigate(`/vendors/${vendor.id}/edit`)}>Edit Vendor</Button>
                <Button
                  size="sm"
                  variant="outline"
                  icon={vendor.status === 'Active' ? LuPowerOff : LuPower}
                  onClick={async () => {
                    const activate = vendor.status !== 'Active';
                    try {
                      const updated = await dispatch(togglePartyActiveThunk({ id: vendor.id, activate })).unwrap();
                      setSummary((prev) => (prev ? { ...prev, party: updated } : prev));
                      dispatch(pushToast({ type: 'success', message: `${vendor.name} ${activate ? 'activated' : 'deactivated'}.` }));
                    } catch (err) {
                      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
                    }
                  }}
                >
                  {vendor.status === 'Active' ? 'Deactivate' : 'Activate'}
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Opening Balance" value={formatINR(bal.openingPaise)} />
        <StatCard label="Total Purchased" value={formatINR(bal.purchasedPaise)} />
        <StatCard label="Paid & Returns" value={formatINR(bal.paidPaise + bal.returnsPaise)} />
        <StatCard label="Net Payable Outstanding" value={formatINR(bal.balancePaise)} tone={bal.balancePaise > 0 ? 'warning' : 'success'} />
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'history', label: 'Purchase History', count: purchases.length },
          { key: 'ledger', label: 'Ledger Statement', count: ledgerRows.length },
          { key: 'outstanding', label: 'Outstanding' },
          { key: 'documents', label: 'Documents', count: vendorDocs.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card title="Contact & Tax Registration">
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-muted">Contact Person</dt><dd className="font-medium">{vendor.contactPerson}</dd>
              <dt className="text-muted">Mobile</dt><dd className="tabular-nums-slashed">{vendor.mobile}</dd>
              <dt className="text-muted">GSTIN</dt><dd className="tabular-nums-slashed font-medium">{vendor.gstin || '—'}</dd>
              <dt className="text-muted">PAN</dt><dd className="tabular-nums-slashed">{showSensitive ? vendor.pan : maskSensitive(vendor.pan, 3)}</dd>
              <dt className="text-muted">Payment Terms</dt><dd>{vendor.paymentTerms}</dd>
              <dt className="text-muted">Address</dt><dd>{vendor.address}</dd>
            </dl>
          </Card>
          <PartyBankAccountsCard
            partyId={vendor.id}
            partyName={vendor.name}
            canEdit={can('vendors.edit')}
            canViewSensitive={showSensitive}
            initialAccounts={summary?.bankAccounts || vendor.bankAccounts || []}
          />
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          data={purchases}
          onRowClick={(r) => navigate(`/purchases/${r.id}`)}
          columns={[
            { key: 'voucherNumber', label: 'Voucher #', render: (r) => <span className="font-bold">{r.voucherNumber}</span> },
            { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
            { key: 'source', label: 'Source', render: (r) => <Badge status={r.source} /> },
            { key: 'finalAmountPaise', label: 'Final Amount', align: 'right', render: (r) => formatINR(r.finalAmountPaise) },
            { key: 'status', label: 'Approval', render: (r) => <Badge status={r.status} /> },
            { key: 'paymentStatus', label: 'Payment', render: (r) => <Badge status={r.paymentStatus} /> },
          ]}
        />
      )}

      {tab === 'ledger' && (
        <DataTable
          data={ledgerRows}
          columns={[
            { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
            { key: 'voucherNumber', label: 'Voucher #' },
            { key: 'narration', label: 'Particulars' },
            { key: 'debitPaise', label: 'Debit (₹)', align: 'right', render: (r) => (r.debitPaise ? formatINR(r.debitPaise) : '—') },
            { key: 'creditPaise', label: 'Credit (₹)', align: 'right', render: (r) => (r.creditPaise ? formatINR(r.creditPaise) : '—') },
          ]}
        />
      )}

      {tab === 'outstanding' && (
        <div className="space-y-4">
          <DataTable
            data={purchases.filter((p) => (p.status === 'Approved' || p.rawStatus === 'APPROVED') && p.paymentStatus !== 'PAID' && p.paymentStatus !== 'Paid')}
            onRowClick={(r) => navigate(`/purchases/${r.id}`)}
            columns={[
              { key: 'voucherNumber', label: 'Voucher #' },
              { key: 'date', label: 'Bill Date', render: (r) => formatDate(r.date) },
              { key: 'dueDate', label: 'Due Date', render: (r) => formatDate(r.dueDate) },
              { key: 'finalAmountPaise', label: 'Amount', align: 'right', render: (r) => formatINR(r.finalAmountPaise) },
              { key: 'paymentStatus', label: 'Status', render: (r) => <Badge status={r.paymentStatus} /> },
            ]}
          />
          {paymentHistory.length > 0 && (
            <Card title="Recent Payments History">
              <DataTable
                data={paymentHistory.map(salesFinanceService.normalizePayment)}
                columns={[
                  { key: 'voucherNumber', label: 'Payment #', render: (r) => <span className="font-bold">{r.voucherNumber}</span> },
                  { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
                  { key: 'mode', label: 'Mode' },
                  { key: 'utr', label: 'UTR / RRN', render: (r) => r.utr || r.rrn || '—' },
                  { key: 'amountPaise', label: 'Amount', align: 'right', render: (r) => formatINR(r.amountPaise) },
                  { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
                ]}
              />
            </Card>
          )}
        </div>
      )}

      {tab === 'documents' && (
        <DataTable
          data={vendorDocs}
          columns={[
            { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
            { key: 'docType', label: 'Type' },
            { key: 'fileName', label: 'File Name' },
            { key: 'reference', label: 'Voucher #' },
          ]}
        />
      )}
    </div>
  );
}
