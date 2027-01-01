import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuPencil, LuArrowLeft, LuPower, LuPowerOff, LuClipboardList, LuWallet } from 'react-icons/lu';
import { customersSelectors, togglePartyActiveThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import * as salesFinanceService from '@/services/salesFinanceService';
import { accountingService } from '@/services/accountingService';
import { insightService } from '@/services/insightService';
import { fetchSalesInvoicesThunk, fetchReceiptsThunk } from '@/store/thunks/salesFinanceThunks';
import { selectCustomerBalances, selectInvoiceBalances, selectLedgerPostings } from '@/store/selectors/erpSelectors';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Tabs from '@/components/ui/Tabs';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import DataTable from '@/components/shared/DataTable';
import StatCard from '@/components/shared/StatCard';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import PartyBankAccountsCard from '@/components/shared/PartyBankAccountsCard';
import AdvancePaymentModal from '@/components/shared/AdvancePaymentModal';

export default function CustomerDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [savedDeactivateReason, setSavedDeactivateReason] = useState(() => {
    try {
      return localStorage.getItem(`customer_deactivate_reason_${id}`) || '';
    } catch {
      return '';
    }
  });
  const [deactivating, setDeactivating] = useState(false);
  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
  const storeCustomer = useSelector((state) => customersSelectors.selectById(state, id));
  const [summary, setSummary] = useState(null);
  const [liveOutstanding, setLiveOutstanding] = useState(null);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [liveStatement, setLiveStatement] = useState(null);
  const [liveDocs, setLiveDocs] = useState([]);
  const customer = summary?.party || storeCustomer;

  useEffect(() => {
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    masterService.getPartySummary(id).then(setSummary).catch(() => {});
    salesFinanceService.fetchCustomerOutstanding(id).then(setLiveOutstanding).catch(() => {});
    salesFinanceService.fetchCustomerPaymentHistory(id, { pageSize: 50 }).then((r) => setPaymentHistory(r.items || [])).catch(() => {});
    accountingService.getPartyStatement({ partyId: id }).then(setLiveStatement).catch(() => {});
    insightService.getCustomerDocuments(id).then((items) => setLiveDocs(Array.isArray(items) ? items : [])).catch(() => {});
    dispatch(fetchSalesInvoicesThunk({ customerId: id, pageSize: 50 }));
    dispatch(fetchReceiptsThunk({ customerId: id, pageSize: 50 }));
  }, [dispatch, id]);
  const balances = useSelector(selectCustomerBalances);
  const invBalances = useSelector(selectInvoiceBalances);
  const invoices = useSelector((state) => state.salesFinance.invoices.filter((i) => i.customerId === id));
  const receipts = useSelector((state) => state.salesFinance.receipts.filter((r) => r.customerId === id));
  const postings = useSelector(selectLedgerPostings);
  const [tab, setTab] = useState('overview');

  const bal = liveOutstanding
    ? {
        openingPaise: toPaise(liveOutstanding.openingBalance || 0),
        invoicedPaise: toPaise(liveOutstanding.totalInvoiced || 0),
        receivedPaise: toPaise(liveOutstanding.totalReceived || 0),
        creditsPaise: toPaise(liveOutstanding.totalCredits || 0),
        balancePaise: toPaise(liveOutstanding.totalOutstanding ?? liveOutstanding.netOutstanding ?? 0),
      }
    : balances[id] || { openingPaise: 0, invoicedPaise: 0, receivedPaise: 0, creditsPaise: 0, balancePaise: 0 };

  const displayedReceipts = paymentHistory.length > 0 ? paymentHistory.map(salesFinanceService.normalizeReceipt) : receipts;

  const ledgerRows = useMemo(() => {
    if (Array.isArray(liveStatement?.lines) && liveStatement.lines.length > 0) {
      return liveStatement.lines.map((l, idx) => ({
        id: l.id || `cstmt-${idx}`,
        date: l.entryDate || l.date,
        voucherNumber: l.voucherNumber || '—',
        narration: l.narration || l.description || '—',
        debitPaise: toPaise(l.debit || 0),
        creditPaise: toPaise(l.credit || 0),
      }));
    }
    return postings.filter((p) => p.partyType === 'customer' && p.partyId === id);
  }, [liveStatement, postings, id]);

  const allScreenshots = useMemo(() => {
    if (liveDocs.length > 0) {
      return liveDocs.map((d) => ({
        id: d.documentId,
        rawId: d.rawId,
        name: d.fileName || d.originalName || 'attachment',
        fileName: d.fileName || d.originalName || 'attachment',
        mimeType: d.mimeType || '',
        type: d.mimeType || '',
        size: d.sizeBytes || 0,
        isServerFile: true,
        receiptNumber: d.linkedNumber || d.category,
        uploadedAt: d.uploadedAt,
      }));
    }
    return receipts.flatMap((r) => (r.screenshots || []).map((s) => ({ ...s, receiptNumber: r.receiptNumber })));
  }, [liveDocs, receipts]);

  if (!customer) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Customer not found.</p>
        <Button className="mt-3" onClick={() => navigate('/customers')}>Back to Customers</Button>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={customer.name}
        subtitle={`${customer.code} • Payment Terms: ${customer.paymentTerms}`}
        badge={<Badge status={customer.status} />}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/customers')}>Back</Button>
            {can('receipts.create') && customer.status === 'Active' && (
              <Button variant="outline" size="sm" icon={LuWallet} onClick={() => setAdvanceModalOpen(true)}>
                Receive Advance
              </Button>
            )}
            {can('customers.edit') && (
              <>
                <Button
                  size="sm"
                  icon={LuPencil}
                  className={customer.status !== 'Active' ? '!cursor-not-allowed opacity-60' : ''}
                  title={customer.status !== 'Active' ? 'Activate customer to edit' : undefined}
                  onClick={() => {
                    if (customer.status !== 'Active') return;
                    navigate(`/customers/${customer.id}/edit`);
                  }}
                >
                  Edit Customer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  icon={customer.status === 'Active' ? LuPowerOff : undefined}
                  className={
                    customer.status !== 'Active'
                      ? 'border-[#388E3C] bg-[#388E3C]/10 text-[#2E7D32] hover:bg-[#388E3C]/20 font-semibold'
                      : ''
                  }
                  onClick={async () => {
                    if (customer.status === 'Active') {
                      setDeactivateReason('');
                      setDeactivateModalOpen(true);
                      return;
                    }
                    try {
                      const updated = await dispatch(togglePartyActiveThunk({ id: customer.id, activate: true })).unwrap();
                      setSummary((prev) => (prev ? { ...prev, party: updated } : prev));
                      setSavedDeactivateReason('');
                      try { localStorage.removeItem(`customer_deactivate_reason_${customer.id}`); } catch {}
                      dispatch(pushToast({ type: 'success', message: `${customer.name} activated.` }));
                    } catch (err) {
                      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
                    }
                  }}
                >
                  {customer.status === 'Active' ? (
                    'Deactivate'
                  ) : (
                    <>
                      <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#388E3C] opacity-60" />
                        <LuPower className="relative h-3.5 w-3.5 text-[#2E7D32]" />
                      </span>
                      Activate
                    </>
                  )}
                </Button>
              </>
            )}
          </div>
        }
      />

      {customer.status !== 'Active' && savedDeactivateReason && (
        <div className="mb-4 rounded-lg border border-[#B71C1C]/40 bg-[#B71C1C]/10 px-3.5 py-2 text-xs text-[#B71C1C]">
          <strong>Deactivation Note:</strong> {savedDeactivateReason}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Opening Balance" value={formatINR(bal.openingPaise)} />
        <StatCard label="Total Invoiced" value={formatINR(bal.invoicedPaise)} />
        <StatCard label="Received & Credits" value={formatINR(bal.receivedPaise + bal.creditsPaise)} />
        <StatCard
          label="Outstanding Receivable"
          value={formatINR(bal.balancePaise)}
          tone={bal.balancePaise > customer.creditLimitPaise ? 'danger' : 'info'}
          subtext={`Credit Limit: ${formatINR(customer.creditLimitPaise)}`}
        />
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'history', label: 'Sales Invoices', count: invoices.length },
          { key: 'payments', label: 'Receipts & Proofs', count: receipts.length },
          { key: 'ledger', label: 'Ledger Statement', count: ledgerRows.length },
          { key: 'documents', label: 'Screenshots & Docs', count: allScreenshots.length },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card title="Contact & Tax Profile">
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-muted">Contact Person</dt><dd className="font-medium">{customer.contactPerson}</dd>
              <dt className="text-muted">Mobile</dt><dd className="tabular-nums-slashed">{customer.mobile}</dd>
              <dt className="text-muted">Email</dt><dd>{customer.email || '—'}</dd>
              <dt className="text-muted">GSTIN</dt><dd className="tabular-nums-slashed font-medium">{customer.gstin || '—'}</dd>
              <dt className="text-muted">Credit Limit</dt><dd className="tabular-nums-slashed">{formatINR(customer.creditLimitPaise)}</dd>
            </dl>
          </Card>
          <Card title="Billing & Shipping Addresses">
            <dl className="space-y-3 text-xs">
              <div>
                <dt className="text-muted">Billing Address</dt>
                <dd className="text-main mt-0.5">{customer.billingAddress}</dd>
              </div>
              <div>
                <dt className="text-muted">Shipping Address</dt>
                <dd className="text-main mt-0.5">{customer.shippingAddress}</dd>
              </div>
            </dl>
          </Card>
          <PartyBankAccountsCard
            partyId={customer.id}
            partyName={customer.name}
            canEdit={can('customers.edit')}
            isPartyInactive={customer.status !== 'Active'}
            canViewSensitive={can('vendors.sensitive')}
            initialAccounts={summary?.bankAccounts || customer.bankAccounts || []}
          />
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          data={invoices}
          onRowClick={(r) => navigate(`/sales/invoices/${r.id}`)}
          columns={[
            { key: 'invoiceNumber', label: 'Invoice #', render: (r) => <span className="font-bold">{r.invoiceNumber}</span> },
            { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
            { key: 'grandTotalPaise', label: 'Grand Total', align: 'right', render: (r) => formatINR(r.grandTotalPaise) },
            { key: 'balance', label: 'Balance Due', align: 'right', render: (r) => formatINR(invBalances[r.id]?.balancePaise || 0) },
            { key: 'status', label: 'Status', render: (r) => <Badge status={invBalances[r.id]?.isOverdue ? 'Overdue' : r.status} /> },
          ]}
        />
      )}

      {tab === 'payments' && (
        <DataTable
          data={displayedReceipts}
          onRowClick={(r) => navigate(`/receipts/${r.id}`)}
          columns={[
            { key: 'receiptNumber', label: 'Receipt #', render: (r) => <span className="font-bold">{r.receiptNumber}</span> },
            { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
            { key: 'mode', label: 'Mode' },
            { key: 'utr', label: 'RRN / UTR', render: (r) => <span className="tabular-nums-slashed">{r.utr || r.rrn || '—'}</span> },
            { key: 'amountPaise', label: 'Amount', align: 'right', render: (r) => formatINR(r.amountPaise) },
            { key: 'reconciled', label: 'Bank Status', render: (r) => <Badge status={r.reconciled ? 'Matched' : 'Not reconciled'}>{r.reconciled ? 'Bank Reconciled' : 'Not reconciled'}</Badge> },
            { key: 'status', label: 'Approval', render: (r) => <Badge status={r.status} /> },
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

      {tab === 'documents' && (
        <Card title="Customer Payment Screenshots & Supporting Evidence">
          {can('receipts.screenshots') ? (
            <AttachmentViewer
              attachments={allScreenshots}
              emptyText="No payment screenshots attached yet."
              customGetUrl={async (item) => {
                if (item.id && String(item.id).includes(':')) {
                  return insightService.previewDocument(item.id);
                }
                return null;
              }}
            />
          ) : (
            <p className="text-xs text-muted">Payment screenshot viewing is restricted by role permissions.</p>
          )}
        </Card>
      )}

      <Modal
        open={deactivateModalOpen}
        onClose={() => !deactivating && setDeactivateModalOpen(false)}
        title="Deactivate Customer"
        size="sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!deactivateReason.trim()) return;
            setDeactivating(true);
            try {
              const updated = await dispatch(togglePartyActiveThunk({ id: customer.id, activate: false })).unwrap();
              setSummary((prev) => (prev ? { ...prev, party: updated } : prev));
              const reasonText = deactivateReason.trim();
              setSavedDeactivateReason(reasonText);
              try { localStorage.setItem(`customer_deactivate_reason_${customer.id}`, reasonText); } catch {}
              dispatch(pushToast({ type: 'success', message: `${customer.name} deactivated.` }));
              setDeactivateModalOpen(false);
              setDeactivateReason('');
            } catch (err) {
              dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
            } finally {
              setDeactivating(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <p className="text-main">
            Deactivating <strong>{customer.name}</strong> ({customer.code}) will prevent new sales invoices, dispatches, and receipts with this customer.
          </p>
          <div>
            <label className="mb-1 flex items-center gap-1.5 font-medium text-main">
              <LuClipboardList className="h-3.5 w-3.5 shrink-0 text-truffle" aria-hidden="true" />
              Reason for deactivation <span className="text-red-600">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              placeholder="Enter reason (e.g., Business closed, payment default, duplicate customer)..."
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-main placeholder:text-muted focus:border-truffle focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setDeactivateModalOpen(false)} disabled={deactivating}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={deactivating} disabled={!deactivateReason.trim()}>
              Confirm Deactivate
            </Button>
          </div>
        </form>
      </Modal>
      <AdvancePaymentModal
        open={advanceModalOpen}
        onClose={() => setAdvanceModalOpen(false)}
        partyType="CUSTOMER"
        fixedParty={{ id: customer.id, name: customer.name }}
        onSaved={() => {
          salesFinanceService.fetchCustomerOutstanding(id).then(setLiveOutstanding).catch(() => {});
          salesFinanceService.fetchCustomerPaymentHistory(id, { pageSize: 50 }).then((r) => setPaymentHistory(r.items || [])).catch(() => {});
          accountingService.getPartyStatement({ partyId: id }).then(setLiveStatement).catch(() => {});
          insightService.getCustomerDocuments(id).then((items) => setLiveDocs(Array.isArray(items) ? items : [])).catch(() => {});
          dispatch(fetchReceiptsThunk({ customerId: id, pageSize: 50 }));
        }}
      />
    </div>
  );
}
