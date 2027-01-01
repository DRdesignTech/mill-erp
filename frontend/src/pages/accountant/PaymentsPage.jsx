import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuPlus,
  LuCircleCheck,
  LuCircleX,
  LuBan,
  LuPrinter,
  LuSend,
  LuRefreshCw,
  LuPaperclip,
  LuUpload,
  LuWallet,
  LuCreditCard,
  LuClock,
} from 'react-icons/lu';
import {
  vendorsSelectors,
  customersSelectors,
  fetchPartiesThunk,
} from '@/store/slices/mastersSlice';
import {
  fetchPaymentsThunk,
  fetchReceiptsThunk,
  savePaymentThunk,
  submitPaymentThunk,
  approvePaymentThunk,
  rejectPaymentThunk,
  cancelPaymentThunk,
} from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import * as purchaseService from '@/services/purchaseService';
import { TODAY_ISO } from '@/utils/constants';
import { isNotFutureDate } from '@/utils/validators';
import { formatINR, formatCompactINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import AdvancePaymentModal from '@/components/shared/AdvancePaymentModal';
import { validatePaymentDetails } from '@/utils/paymentValidation';

const PAYMENT_MODES = ['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];

export default function PaymentsPage() {
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();

  const payments = useSelector((state) => state.salesFinance.payments || []);
  const receipts = useSelector((state) => state.salesFinance.receipts || []);
  const loading = useSelector((state) => state.salesFinance.loading);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);

  const [tab, setTab] = useState(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'received' || t === 'advances' || t === 'paid') return t;
    } catch {
      // ignore
    }
    return 'paid';
  }); // 'paid' | 'received' | 'advances'
  const [advanceModalType, setAdvanceModalType] = useState(null); // 'CUSTOMER' | 'VENDOR' | null

  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    payeeType: 'ALL',
    mode: 'ALL',
    status: 'ALL',
    pageSize: 12,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [payDetails, setPayDetails] = useState({ mode: 'NEFT', transactionId: '', rrn: '', utr: '', remarks: '' });
  const [form, setForm] = useState({
    payeeType: 'VENDOR',
    partyId: '',
    paymentDate: TODAY_ISO,
    amountPaise: 0,
  });
  const [payFiles, setPayFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [attModal, setAttModal] = useState(null); // payment row
  const [attDetail, setAttDetail] = useState(null);
  const [attLoading, setAttLoading] = useState(false);
  const attFileInputRef = useRef(null);

  const [confirmState, setConfirmState] = useState(null); // { type: 'reject'|'cancel', row }
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [paymentsAll, setPaymentsAll] = useState(null);
  const [receiptsAll, setReceiptsAll] = useState(null);
  const [vendorDue, setVendorDue] = useState({ count: 0, paise: 0 });
  const [customerDue, setCustomerDue] = useState({ count: 0, paise: 0 });

  const fetchAllPages = async (fetcher, baseParams = {}) => {
    const first = await fetcher({ ...baseParams, page: 1, pageSize: 100 });
    const items = [...(first?.items || [])];
    const total = Number(first?.meta?.total || items.length);
    const totalPages = Math.ceil(total / 100);
    for (let page = 2; page <= totalPages; page += 1) {
      const next = await fetcher({ ...baseParams, page, pageSize: 100 });
      items.push(...(next?.items || []));
    }
    return items;
  };

  const loadSummaries = async () => {
    try {
      const tasks = [
        fetchAllPages(salesFinanceService.fetchPayments)
          .then((list) => setPaymentsAll(list))
          .catch(() => {}),
      ];
      if (can('receipts.view')) {
        tasks.push(
          fetchAllPages(salesFinanceService.fetchReceipts)
            .then((list) => setReceiptsAll(list))
            .catch(() => {})
        );
      }
      if (can('purchases.view')) {
        tasks.push(
          fetchAllPages(purchaseService.fetchPurchases, { status: 'APPROVED' })
            .then((list) => {
              const unpaid = list.filter((p) => (p.balancePayablePaise || 0) > 0);
              setVendorDue({
                count: unpaid.length,
                paise: unpaid.reduce((s, p) => s + (p.balancePayablePaise || 0), 0),
              });
            })
            .catch(() => {})
        );
      }
      if (canAny(['sales.view', 'sales.invoice.view'])) {
        tasks.push(
          fetchAllPages(salesFinanceService.fetchSalesInvoices, { status: 'APPROVED' })
            .then((list) => {
              const unpaid = list.filter((i) => (i.balancePaise || 0) > 0);
              setCustomerDue({
                count: unpaid.length,
                paise: unpaid.reduce((s, i) => s + (i.balancePaise || 0), 0),
              });
            })
            .catch(() => {})
        );
      }
      await Promise.all(tasks);
    } catch {
      // ignore summary fetch error; falls back to loaded list
    }
  };

  const loadPayments = () => {
    const params = { pageSize: 100 };
    if (filters.payeeType !== 'ALL') params.payeeType = filters.payeeType;
    if (filters.mode !== 'ALL') params.paymentMode = filters.mode;
    if (filters.status !== 'ALL') {
      const map = {
        Draft: 'DRAFT',
        'Pending Approval': 'PENDING_APPROVAL',
        Approved: 'APPROVED',
        Rejected: 'REJECTED',
        Cancelled: 'CANCELLED',
      };
      params.status = map[filters.status] || filters.status;
    }
    if (filters.q) params.q = filters.q;
    dispatch(fetchPaymentsThunk(params));
  };

  const loadReceipts = () => {
    const params = { pageSize: 100 };
    if (filters.mode !== 'ALL') params.paymentMode = filters.mode;
    if (filters.status !== 'ALL') {
      const map = {
        Draft: 'DRAFT',
        'Pending Approval': 'PENDING_APPROVAL',
        Approved: 'APPROVED',
        Rejected: 'REJECTED',
        Cancelled: 'CANCELLED',
      };
      params.status = map[filters.status] || filters.status;
    }
    if (filters.q) params.q = filters.q;
    dispatch(fetchReceiptsThunk(params));
  };

  useEffect(() => {
    if (can('vendors.view')) dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
    if (can('customers.view')) dispatch(fetchPartiesThunk({ type: 'CUSTOMER', isActive: 'true', pageSize: 100 }));
    loadSummaries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  useEffect(() => {
    loadPayments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.payeeType, filters.mode, filters.status, filters.q]);

  useEffect(() => {
    if (can('receipts.view')) loadReceipts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.mode, filters.status, filters.q]);

  const rows = useMemo(() => {
    const q = (filters.q || '').toLowerCase();
    return (payments || []).filter((p) => {
      if (filters.payeeType !== 'ALL' && String(p.payeeType || 'VENDOR').toUpperCase() !== filters.payeeType) return false;
      if (filters.status !== 'ALL' && p.status !== filters.status && p.rawStatus !== filters.status) return false;
      if (
        q &&
        !String(p.voucherNumber || p.paymentNumber || '').toLowerCase().includes(q) &&
        !String(p.party?.name || p.partyName || '').toLowerCase().includes(q) &&
        !String(p.utr || '').toLowerCase().includes(q) &&
        !String(p.rrn || '').toLowerCase().includes(q) &&
        !String(p.transactionId || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [payments, filters]);

  const receivedRows = useMemo(() => {
    const q = (filters.q || '').toLowerCase();
    return (receipts || []).filter((r) => {
      if (filters.status !== 'ALL' && r.status !== filters.status && r.rawStatus !== filters.status) return false;
      if (
        q &&
        !String(r.receiptNumber || r.voucherNumber || '').toLowerCase().includes(q) &&
        !String(r.customer?.name || r.customerName || '').toLowerCase().includes(q) &&
        !String(r.utr || '').toLowerCase().includes(q) &&
        !String(r.rrn || '').toLowerCase().includes(q) &&
        !String(r.transactionId || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [receipts, filters]);

  const receivedKpi = useMemo(() => {
    const source = Array.isArray(receiptsAll) ? receiptsAll : receipts;
    const approved = source.filter((r) => r.rawStatus === 'APPROVED' || r.status === 'Approved');
    const pending = source.filter((r) => r.rawStatus === 'PENDING_APPROVAL' || r.status === 'Pending Approval');
    return {
      totalCount: source.length,
      approvedCount: approved.length,
      approvedPaise: approved.reduce((s, r) => s + (r.amountPaise || 0), 0),
      unallocatedPaise: approved.reduce((s, r) => s + (r.unallocatedPaise || 0), 0),
      allocatedPaise: approved.reduce((s, r) => s + (r.allocatedPaise || 0), 0),
      pendingCount: pending.length,
      pendingPaise: pending.reduce((s, r) => s + (r.amountPaise || 0), 0),
    };
  }, [receiptsAll, receipts]);

  const kpi = useMemo(() => {
    const source = Array.isArray(paymentsAll) ? paymentsAll : payments;
    const approved = source.filter((p) => p.rawStatus === 'APPROVED' || p.status === 'Approved');
    const pending = source.filter((p) => p.rawStatus === 'PENDING_APPROVAL' || p.status === 'Pending Approval');
    return {
      totalCount: source.length,
      approvedCount: approved.length,
      approvedPaise: approved.reduce((s, p) => s + (p.amountPaise || 0), 0),
      allocatedPaise: approved.reduce((s, p) => s + (p.allocatedPaise || 0), 0),
      unallocatedPaise: approved.reduce((s, p) => s + (p.unallocatedPaise || 0), 0),
      pendingCount: pending.length,
      pendingPaise: pending.reduce((s, p) => s + (p.amountPaise || 0), 0),
    };
  }, [paymentsAll, payments]);

  const partyOptions = useMemo(() => {
    const list = form.payeeType === 'CUSTOMER' ? customers : vendors;
    return list.map((p) => ({ value: p.id, label: `${p.code ? `${p.code} · ` : ''}${p.name}` }));
  }, [form.payeeType, vendors, customers]);

  const openCreate = () => {
    setError('');
    setPayFiles([]);
    setPayDetails({ mode: 'NEFT', transactionId: '', rrn: '', utr: '', remarks: '' });
    setForm({
      payeeType: 'VENDOR',
      partyId: vendors[0]?.id || '',
      paymentDate: TODAY_ISO,
      amountPaise: 0,
    });
    setModalOpen(true);
  };

  const handleCreatePayment = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.partyId) return setError('Please select a vendor or customer.');
    if (!form.paymentDate || !isNotFutureDate(form.paymentDate)) {
      return setError('Payment date cannot be in the future.');
    }
    if (!(form.amountPaise > 0)) {
      return setError('Amount must be greater than ₹0.00.');
    }
    const payCheck = validatePaymentDetails(payDetails);
    if (!payCheck.valid) {
      return setError(payCheck.firstError);
    }

    setSaving(true);
    try {
      const isCash = String(payDetails.mode || '').toUpperCase() === 'CASH';
      const created = await dispatch(
        savePaymentThunk({
          payeeType: form.payeeType,
          partyId: form.partyId,
          paymentDate: form.paymentDate,
          amount: (form.amountPaise / 100).toFixed(2),
          paymentMode: salesFinanceService.toApiMode(payDetails.mode),
          companyBankAccountId: payDetails.companyBankAccountId || payDetails.bankAccountId || null,
          transactionId: payDetails.transactionId?.trim() || null,
          rrn: payDetails.rrn?.trim() || null,
          utr: payDetails.utr?.trim() || null,
          bankUpiDetails: payDetails.bankUpiDetails?.trim() || null,
          instrumentNumber: payDetails.instrumentNumber?.trim() || null,
          instrumentDate: payDetails.instrumentDate || null,
          remarks: payDetails.remarks?.trim() || null,
          submit: true,
        })
      ).unwrap();

      const paymentId = created?.id || created?.payment?.id;
      if (!isCash && paymentId && payFiles.length > 0) {
        for (const f of payFiles) {
          try {
            await salesFinanceService.uploadPaymentAttachment(paymentId, f, 'payment_proof');
          } catch {
            dispatch(pushToast({ type: 'warning', title: 'Attachment Failed', message: `Could not upload ${f.name}.` }));
          }
        }
      }

      setModalOpen(false);
      setPayFiles([]);
      loadPayments();
      loadSummaries();
      for (const w of created?.warnings || []) {
        dispatch(pushToast({ type: 'warning', title: 'Cash Limit / Warning', message: w.message || String(w) }));
      }
      dispatch(pushToast({ type: 'success', title: 'Payment Recorded', message: `${formatINR(form.amountPaise)} saved.` }));
    } catch (err) {
      setError(err?.message || 'Failed to record payment.');
    } finally {
      setSaving(false);
    }
  };

  const openAttachments = async (row, kind = 'payment') => {
    setAttModal({ ...row, _kind: kind });
    setAttLoading(true);
    try {
      const detail =
        kind === 'receipt'
          ? await salesFinanceService.fetchReceiptById(row.id)
          : await salesFinanceService.fetchPaymentById(row.id);
      setAttDetail(detail);
    } catch {
      setAttDetail(row);
    } finally {
      setAttLoading(false);
    }
  };

  const handleUploadExtraAttachment = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !attModal) return;
    setAttLoading(true);
    try {
      if (attModal._kind === 'receipt') {
        await salesFinanceService.uploadReceiptAttachment(attModal.id, file, 'payment_screenshot');
        const detail = await salesFinanceService.fetchReceiptById(attModal.id);
        setAttDetail(detail);
      } else {
        await salesFinanceService.uploadPaymentAttachment(attModal.id, file, 'payment_proof');
        const detail = await salesFinanceService.fetchPaymentById(attModal.id);
        setAttDetail(detail);
      }
      dispatch(pushToast({ type: 'success', message: 'Attachment uploaded.' }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Upload failed.' }));
    } finally {
      setAttLoading(false);
    }
  };

  const handlePrintPdf = async (row, kind = 'payment') => {
    try {
      const { blob, filename } =
        kind === 'receipt'
          ? await salesFinanceService.downloadReceiptPdf(row.id, `${row.receiptNumber || row.voucherNumber || 'receipt'}.pdf`)
          : await salesFinanceService.downloadPaymentPdf(row.id, `${row.voucherNumber || 'payment'}.pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Unable to download PDF.' }));
    }
  };

  const payCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    payCol({
      key: 'voucherNumber',
      label: 'Payment #',
      sortable: true,
      render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber || r.paymentNumber || 'DRAFT'}</span>,
    }),
    payCol({
      key: 'date',
      label: 'Date',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDate(r.date || r.paymentDate),
    }),
    payCol({
      key: 'partyName',
      label: 'Paid To',
      sortable: true,
      render: (r) => {
        const rawType = String(r.party?.type || '').toUpperCase();
        const code = String(r.party?.code || '');
        const isTransporter = rawType === 'TRANSPORTER' || code.startsWith('TRN-');
        const isCustomer = r.payeeType === 'CUSTOMER' || rawType === 'CUSTOMER' || code.startsWith('CUS-');
        const badgeLabel = isCustomer ? 'Customer' : isTransporter ? 'Transporter' : 'Vendor';
        const badgeClass = isCustomer
          ? 'border-info/40 bg-info/10 text-info'
          : isTransporter
            ? 'border-warning/40 bg-warning/10 text-warning'
            : 'border-accent/40 bg-accent/10 text-accent';
        return (
          <div className="min-w-0 flex items-center gap-1.5">
            <div className="min-w-0">
              {renderTruncated(r.party?.name || r.partyName || '—', 'max-w-[140px] xl:max-w-[210px] font-medium')}
            </div>
            <span className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
              {badgeLabel}
            </span>
          </div>
        );
      },
    }),
    payCol({
      key: 'mode',
      label: 'Mode',
      render: (r) => (
        <div className="text-xs">
          <span className="font-medium">{r.mode || r.paymentMode}</span>
          {(r.utr || r.rrn || r.transactionId) && (
            <span className="block text-[10px] text-muted tabular-nums-slashed truncate max-w-[130px]" title={r.utr || r.rrn || r.transactionId}>
              {r.utr || r.rrn || r.transactionId}
            </span>
          )}
        </div>
      ),
    }),
    payCol({
      key: 'payingBank',
      label: 'Bank',
      render: (r) => renderTruncated(r.payingBank || '—', 'max-w-[120px] xl:max-w-[160px]'),
    }),
    payCol({
      key: 'amountPaise',
      label: 'Amount (₹)',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed font-bold',
      render: (r) => formatINR(r.amountPaise),
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.amountPaise || 0), 0)),
    }),
    payCol({
      key: 'unallocatedPaise',
      label: 'Advance Left',
      align: 'right',
      cellClassName: 'tabular-nums-slashed text-muted',
      render: (r) => (r.unallocatedPaise > 0 ? formatINR(r.unallocatedPaise) : '—'),
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.unallocatedPaise || 0), 0)),
    }),
    payCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    payCol({
      key: 'actions',
      label: 'Action',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPaperclip}
            title="Payment Proof & Attachments"
            onClick={() => openAttachments(r)}
          />
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPrinter}
            title="Download PDF"
            onClick={() => handlePrintPdf(r)}
          />
          {can('payments.create') && r.rawStatus === 'DRAFT' && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-accent"
              icon={LuSend}
              title="Submit"
              onClick={async () => {
                await dispatch(submitPaymentThunk({ id: r.id })).unwrap();
                loadPayments();
                loadSummaries();
              }}
            />
          )}
          {can('payments.approve') && r.rawStatus === 'PENDING_APPROVAL' && (
            <>
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-success"
                icon={LuCircleCheck}
                title="Approve"
                onClick={async () => {
                  await dispatch(approvePaymentThunk({ id: r.id })).unwrap();
                  loadPayments();
                  loadSummaries();
                }}
              />
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-danger"
                icon={LuCircleX}
                title="Reject"
                onClick={() => setConfirmState({ type: 'reject', row: r })}
              />
            </>
          )}
          {can('payments.cancel') && r.rawStatus !== 'CANCELLED' && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-danger"
              icon={LuBan}
              title="Cancel Payment"
              onClick={() => setConfirmState({ type: 'cancel', row: r })}
            />
          )}
        </div>
      ),
    }),
  ];

  const receivedColumns = [
    payCol({
      key: 'receiptNumber',
      label: 'Receipt #',
      sortable: true,
      render: (r) => <span className="font-bold tabular-nums-slashed">{r.receiptNumber || r.voucherNumber || 'DRAFT'}</span>,
    }),
    payCol({
      key: 'date',
      label: 'Date',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDate(r.date || r.receiptDate),
    }),
    payCol({
      key: 'customerName',
      label: 'Received From',
      sortable: true,
      render: (r) => (
        <div className="min-w-0 flex items-center gap-1.5">
          <div className="min-w-0">
            {renderTruncated(r.customer?.name || r.customerName || '—', 'max-w-[140px] xl:max-w-[210px] font-medium')}
          </div>
          <span className="shrink-0 inline-flex items-center rounded-full border border-info/40 bg-info/10 text-info px-2 py-0.5 text-[10px] font-semibold">
            Customer
          </span>
        </div>
      ),
    }),
    payCol({
      key: 'mode',
      label: 'Mode',
      render: (r) => (
        <div className="text-xs">
          <span className="font-medium">{r.mode || r.paymentMode}</span>
          {(r.utr || r.rrn || r.transactionId) && (
            <span className="block text-[10px] text-muted tabular-nums-slashed truncate max-w-[130px]" title={r.utr || r.rrn || r.transactionId}>
              {r.utr || r.rrn || r.transactionId}
            </span>
          )}
        </div>
      ),
    }),
    payCol({
      key: 'receivingBank',
      label: 'Bank',
      render: (r) => renderTruncated(r.receivingBank || r.bankName || '—', 'max-w-[120px] xl:max-w-[160px]'),
    }),
    payCol({
      key: 'amountPaise',
      label: 'Received (₹)',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed font-bold text-success',
      render: (r) => formatINR(r.amountPaise),
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.amountPaise || 0), 0)),
    }),
    payCol({
      key: 'unallocatedPaise',
      label: 'Advance Left',
      align: 'right',
      cellClassName: 'tabular-nums-slashed text-muted',
      render: (r) => (r.unallocatedPaise > 0 ? formatINR(r.unallocatedPaise) : '—'),
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.unallocatedPaise || 0), 0)),
    }),
    payCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    payCol({
      key: 'actions',
      label: 'Action',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPaperclip}
            title="Payment Proof & Attachments"
            onClick={() => openAttachments(r, 'receipt')}
          />
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPrinter}
            title="Download PDF"
            onClick={() => handlePrintPdf(r, 'receipt')}
          />
        </div>
      ),
    }),
  ];

  const advanceRows = useMemo(() => {
    const q = (filters.q || '').toLowerCase();
    const vendorAdvs = (Array.isArray(paymentsAll) ? paymentsAll : payments)
      .filter((p) => {
        const isVendor = String(p.payeeType || 'VENDOR').toUpperCase() === 'VENDOR';
        const isUnalloc = (p.unallocatedPaise || 0) > 0 || (p.allocatedPaise || 0) === 0;
        return isVendor && isUnalloc;
      })
      .map((p) => ({
        ...p,
        _advKind: 'VENDOR',
        _voucher: p.voucherNumber || p.paymentNumber || '—',
        _partyName: p.party?.name || p.partyName || '—',
        _mode: p.paymentMode || p.mode || '—',
        _date: p.paymentDate || p.date,
      }));
    const customerAdvs = (Array.isArray(receiptsAll) ? receiptsAll : receipts)
      .filter((r) => (r.unallocatedPaise || 0) > 0 || (r.allocatedPaise || 0) === 0)
      .map((r) => ({
        ...r,
        _advKind: 'CUSTOMER',
        _voucher: r.receiptNumber || r.voucherNumber || '—',
        _partyName: r.customer?.name || r.customerName || '—',
        _mode: r.paymentMode || r.mode || '—',
        _date: r.receiptDate || r.date,
      }));
    return [...vendorAdvs, ...customerAdvs]
      .filter((row) => {
        if (filters.payeeType === 'VENDOR' && row._advKind !== 'VENDOR') return false;
        if (filters.payeeType === 'CUSTOMER' && row._advKind !== 'CUSTOMER') return false;
        if (filters.status !== 'ALL' && row.status !== filters.status && row.rawStatus !== filters.status) return false;
        if (filters.mode !== 'ALL' && String(row._mode || '').toUpperCase() !== filters.mode) return false;
        if (
          q &&
          !String(row._voucher || '').toLowerCase().includes(q) &&
          !String(row._partyName || '').toLowerCase().includes(q) &&
          !String(row.utr || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => String(b._date || '').localeCompare(String(a._date || '')));
  }, [paymentsAll, payments, receiptsAll, receipts, filters]);

  const advanceKpi = useMemo(() => {
    const approvedVendor = advanceRows.filter(
      (r) => r._advKind === 'VENDOR' && (r.rawStatus === 'APPROVED' || r.status === 'Approved')
    );
    const approvedCustomer = advanceRows.filter(
      (r) => r._advKind === 'CUSTOMER' && (r.rawStatus === 'APPROVED' || r.status === 'Approved')
    );
    const pending = advanceRows.filter(
      (r) => r.rawStatus === 'PENDING_APPROVAL' || r.status === 'Pending Approval'
    );
    return {
      vendorLeftPaise: approvedVendor.reduce((s, r) => s + (r.unallocatedPaise || 0), 0),
      vendorCount: approvedVendor.length,
      customerLeftPaise: approvedCustomer.reduce((s, r) => s + (r.unallocatedPaise || 0), 0),
      customerCount: approvedCustomer.length,
      pendingCount: pending.length,
      pendingPaise: pending.reduce((s, r) => s + (r.amountPaise || 0), 0),
    };
  }, [advanceRows]);

  const advanceColumns = [
    alignCol({ key: '_voucher', label: 'Voucher #', cellClassName: 'tabular-nums-slashed font-bold' }),
    alignCol({
      key: '_advKind',
      label: 'Type',
      render: (r) => (
        <Badge tone={r._advKind === 'CUSTOMER' ? 'success' : 'info'}>
          {r._advKind === 'CUSTOMER' ? 'Customer Advance' : 'Vendor Advance'}
        </Badge>
      ),
    }),
    alignCol({ key: '_date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r._date) }),
    alignCol({ key: '_partyName', label: 'Party', render: (r) => renderTruncated(r._partyName, 'max-w-[180px]') }),
    alignCol({ key: '_mode', label: 'Mode', render: (r) => String(r._mode || '—').replace('_', ' ') }),
    alignCol({ key: 'amountPaise', label: 'Total Advance', align: 'right', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => formatINR(r.amountPaise || 0) }),
    alignCol({ key: 'allocatedPaise', label: 'Adjusted', align: 'right', cellClassName: 'tabular-nums-slashed text-muted', render: (r) => (r.allocatedPaise > 0 ? formatINR(r.allocatedPaise) : '—') }),
    alignCol({ key: 'unallocatedPaise', label: 'Advance Left', align: 'right', cellClassName: 'tabular-nums-slashed font-bold text-accent', render: (r) => (r.unallocatedPaise > 0 ? formatINR(r.unallocatedPaise) : '—') }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> }),
  ];

  const activeKpi = tab === 'received' ? receivedKpi : kpi;

  return (
    <div>
      <PageHeader
        title="Payments & Advances"
        subtitle="Track outgoing payments to vendors/transporters and incoming payments received from customers"
        actions={
          <div className="flex flex-wrap gap-2">
            {tab === 'advances' && can('receipts.create') && (
              <Button size="sm" variant="outline" icon={LuWallet} onClick={() => setAdvanceModalType('CUSTOMER')}>
                Receive Customer Advance
              </Button>
            )}
            {tab === 'advances' && can('payments.create') && (
              <Button size="sm" icon={LuWallet} onClick={() => setAdvanceModalType('VENDOR')}>
                Send Vendor Advance
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              icon={LuRefreshCw}
              loading={loading}
              onClick={() => {
                loadPayments();
                if (can('receipts.view')) loadReceipts();
                loadSummaries();
              }}
            >
              Refresh
            </Button>
            {/* {tab === 'paid' && can('payments.create') && (
              <Button size="sm" icon={LuPlus} onClick={openCreate}>
                Record Payment
              </Button>
            )} */}
          </div>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setFilter('page', 1);
        }}
        className="mb-4"
        tabs={[
          { key: 'paid', label: 'Paid Out (Vendors & Transporters)', count: rows.length },
          { key: 'received', label: 'Received Payments (Customers)', count: receivedRows.length },
          { key: 'advances', label: 'Advances (On-Account)', count: advanceRows.length },
        ]}
      />

      {tab === 'advances' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <StatCard
            label="Vendor Advances Left"
            value={formatCompactINR(advanceKpi.vendorLeftPaise)}
            subtext={`${advanceKpi.vendorCount} voucher(s) • ${formatINR(advanceKpi.vendorLeftPaise)}`}
            icon={LuWallet}
            tone="info"
          />
          <StatCard
            label="Customer Advances Left"
            value={formatCompactINR(advanceKpi.customerLeftPaise)}
            subtext={`${advanceKpi.customerCount} receipt(s) • ${formatINR(advanceKpi.customerLeftPaise)}`}
            icon={LuCreditCard}
            tone="success"
          />
          <StatCard
            label="Pending Advance Approvals"
            value={String(advanceKpi.pendingCount)}
            subtext={formatINR(advanceKpi.pendingPaise)}
            icon={LuClock}
            tone="warning"
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <StatCard
          label={tab === 'received' ? 'Approved Received' : 'Approved Payments'}
          value={formatCompactINR(activeKpi.approvedPaise)}
          subtext={`${activeKpi.approvedCount} ${tab === 'received' ? 'receipt(s)' : 'voucher(s)'} • ${formatINR(activeKpi.approvedPaise)}`}
          icon={LuCreditCard}
          tone="success"
        />
        <StatCard
          label="Unallocated Advances"
          value={formatCompactINR(activeKpi.unallocatedPaise)}
          subtext={`Allocated: ${formatCompactINR(activeKpi.allocatedPaise)}`}
          icon={LuWallet}
          tone="info"
        />
        <StatCard
          label={tab === 'received' ? 'To Receive from Customers' : 'To Pay to Vendors'}
          value={formatCompactINR(tab === 'received' ? customerDue.paise : vendorDue.paise)}
          subtext={
            tab === 'received'
              ? `${customerDue.count} invoice(s) pending • ${formatINR(customerDue.paise)}`
              : `${vendorDue.count} bill(s) pending • ${formatINR(vendorDue.paise)}`
          }
          icon={LuClock}
          tone="warning"
        />
      </div>
      )}

      <FilterBar
        searchValue={filters.q}
        onSearchChange={(v) => setFilter('q', v)}
        searchPlaceholder={tab === 'received' ? 'Search receipt #, customer, UTR, RRN...' : 'Search payment #, vendor, UTR, RRN...'}
        onReset={resetFilters}
      >
        {tab === 'paid' && (
          <Select
            value={filters.payeeType}
            onChange={(e) => setFilter('payeeType', e.target.value)}
            options={[
              { value: 'ALL', label: 'All Payees' },
              { value: 'VENDOR', label: 'Vendors / Transporters' },
              { value: 'CUSTOMER', label: 'Customer Refunds' },
            ]}
          />
        )}
        <Select
          value={filters.mode}
          onChange={(e) => setFilter('mode', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Modes' },
            ...PAYMENT_MODES.map((m) => ({ value: m, label: m.replace('_', ' ') })),
          ]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Statuses' },
            { value: 'Draft', label: 'Draft' },
            { value: 'Pending Approval', label: 'Pending Approval' },
            { value: 'Approved', label: 'Approved' },
            { value: 'Rejected', label: 'Rejected' },
            { value: 'Cancelled', label: 'Cancelled' },
          ]}
        />
      </FilterBar>

      {tab === 'paid' ? (
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          sortBy={filters.sortBy}
          sortDir={filters.sortDir}
          onSort={setSort}
          page={filters.page}
          pageSize={filters.pageSize}
          onPageChange={(p) => setFilter('page', p)}
          onPageSizeChange={(size) => setFilter('pageSize', size)}
          pageSizeOptions={[8, 12, 20, 50]}
          alwaysShowPagination
          showTotals
          itemLabel="payments"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => openAttachments(r, 'payment')}
          exportFileName="mill-erp-payments"
        />
      ) : tab === 'received' ? (
        <DataTable
          columns={receivedColumns}
          data={receivedRows}
          loading={loading}
          sortBy={filters.sortBy}
          sortDir={filters.sortDir}
          onSort={setSort}
          page={filters.page}
          pageSize={filters.pageSize}
          onPageChange={(p) => setFilter('page', p)}
          onPageSizeChange={(size) => setFilter('pageSize', size)}
          pageSizeOptions={[8, 12, 20, 50]}
          alwaysShowPagination
          showTotals
          itemLabel="receipts"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => openAttachments(r, 'receipt')}
          exportFileName="mill-erp-received-payments"
        />
      ) : (
        <DataTable
          columns={advanceColumns}
          data={advanceRows}
          loading={loading}
          sortBy={filters.sortBy}
          sortDir={filters.sortDir}
          onSort={setSort}
          page={filters.page}
          pageSize={filters.pageSize}
          onPageChange={(p) => setFilter('page', p)}
          onPageSizeChange={(size) => setFilter('pageSize', size)}
          pageSizeOptions={[8, 12, 20, 50]}
          alwaysShowPagination
          itemLabel="advances"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => openAttachments(r, r._advKind === 'CUSTOMER' ? 'receipt' : 'payment')}
          exportFileName="mill-erp-advances"
        />
      )}

      <AdvancePaymentModal
        open={Boolean(advanceModalType)}
        onClose={() => setAdvanceModalType(null)}
        partyType={advanceModalType || 'VENDOR'}
        parties={advanceModalType === 'CUSTOMER' ? customers : vendors}
        onSaved={() => {
          loadPayments();
          if (can('receipts.view')) loadReceipts();
          loadSummaries();
        }}
      />

      {/* Record Payment Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Vendor Payment / Advance" size="lg">
        <form onSubmit={handleCreatePayment} className="space-y-3">
          {error && (
            <div className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Payee Type"
              value={form.payeeType}
              onChange={(e) => {
                const nextType = e.target.value;
                const nextList = nextType === 'CUSTOMER' ? customers : vendors;
                setForm({ ...form, payeeType: nextType, partyId: nextList[0]?.id || '' });
              }}
              options={[
                { value: 'VENDOR', label: 'Vendor / Transporter' },
                { value: 'CUSTOMER', label: 'Customer Refund' },
              ]}
            />
            <Select
              label={form.payeeType === 'CUSTOMER' ? 'Customer' : 'Vendor / Transporter'}
              required
              value={form.partyId}
              onChange={(e) => setForm({ ...form, partyId: e.target.value })}
              options={partyOptions}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Payment Date"
              type="date"
              required
              value={form.paymentDate}
              onChange={(e) => setForm({ ...form, paymentDate: e.target.value })}
            />
            <MoneyInput
              label="Payment Amount"
              required
              valuePaise={form.amountPaise}
              onChangePaise={(v) => setForm({ ...form, amountPaise: v })}
            />
          </div>
          <PaymentDetailsForm
            value={payDetails}
            onChange={(next) => {
              if (String(next?.mode || '').toUpperCase() === 'CASH') setPayFiles([]);
              setPayDetails(next);
            }}
          />
          {String(payDetails.mode || '').toUpperCase() !== 'CASH' && (
            <div className="space-y-1.5 rounded-xl border border-dashed border-border bg-surface-alt/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-main">Payment Proof Attachment (PDF / Image)</p>
                  <p className="text-[11px] text-muted">Optional — upload bank receipt, screenshot, or PDF (JPG, PNG, PDF)</p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold text-main hover:border-accent hover:text-accent transition-colors">
                  <span>Choose File(s)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length > 0) setPayFiles((prev) => [...prev, ...picked]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {payFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {payFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs">
                      <span className="truncate font-medium text-main">{f.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10.5px] text-muted">{(f.size / 1024).toFixed(1)} KB</span>
                        <button
                          type="button"
                          onClick={() => setPayFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[11px] font-semibold text-danger hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Payment</Button>
          </div>
        </form>
      </Modal>

      {/* Payment / Receipt Detail & Proof Attachments Modal */}
      <Modal
        open={Boolean(attModal)}
        onClose={() => { setAttModal(null); setAttDetail(null); }}
        title={`Payment Proof — ${attModal?.receiptNumber || attModal?.voucherNumber || attModal?.paymentNumber || 'Payment'}`}
        size="md"
      >
        {attModal && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-surface-alt/40 p-3">
              <div><span className="text-muted block">Party</span><strong>{attDetail?.customer?.name || attDetail?.party?.name || attModal.customerName || attModal.partyName || '—'}</strong></div>
              <div><span className="text-muted block">Amount</span><strong>{formatINR(attDetail?.amountPaise ?? attModal.amountPaise)}</strong></div>
              <div><span className="text-muted block">Mode</span><strong>{attDetail?.mode || attModal.mode}</strong></div>
              <div><span className="text-muted block">Date</span><strong>{formatDate(attDetail?.date || attModal.date)}</strong></div>
            </div>
            {(attModal._kind === 'receipt'
              ? canAny(['receipts.attachments.upload', 'receipts.screenshots', 'receipts.create'])
              : canAny(['payments.attachments.upload', 'payments.create'])) && attModal.rawStatus !== 'CANCELLED' && (
              <div className="flex justify-end">
                <input ref={attFileInputRef} type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={handleUploadExtraAttachment} />
                <Button size="xs" variant="outline" icon={LuUpload} loading={attLoading} onClick={() => attFileInputRef.current?.click()}>
                  Upload Proof
                </Button>
              </div>
            )}
            <AttachmentViewer
              attachments={attDetail?.attachments || []}
              emptyText={attLoading ? 'Loading attachments...' : 'No payment proof uploaded yet.'}
              customGetUrl={(att) =>
                attModal._kind === 'receipt'
                  ? salesFinanceService.getReceiptAttachmentUrl(attModal.id, att.id)
                  : salesFinanceService.getPaymentAttachmentUrl(attModal.id, att.id)
              }
              onDelete={
                (attModal._kind === 'receipt'
                  ? canAny(['receipts.attachments.upload', 'receipts.edit', 'receipts.create'])
                  : canAny(['payments.attachments.upload', 'payments.edit', 'payments.create']))
                  ? async (att) => {
                      if (attModal._kind === 'receipt') {
                        await salesFinanceService.deleteReceiptAttachment(attModal.id, att.id);
                        const detail = await salesFinanceService.fetchReceiptById(attModal.id);
                        setAttDetail(detail);
                      } else {
                        await salesFinanceService.deletePaymentAttachment(attModal.id, att.id);
                        const detail = await salesFinanceService.fetchPaymentById(attModal.id);
                        setAttDetail(detail);
                      }
                    }
                  : undefined
              }
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmState)}
        onClose={() => !confirmBusy && setConfirmState(null)}
        loading={confirmBusy}
        requireReason
        reasonLabel="Reason"
        reasonPlaceholder="Enter reason (min 3 characters)..."
        title={confirmState?.type === 'reject' ? 'Reject Payment?' : 'Cancel Payment?'}
        message={`Provide a reason to ${confirmState?.type === 'reject' ? 'reject' : 'cancel'} ${confirmState?.row?.voucherNumber || 'this payment'}.`}
        confirmLabel={confirmState?.type === 'reject' ? 'Reject' : 'Cancel Payment'}
        confirmVariant="danger"
        onConfirm={async (reason) => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            if (confirmState.type === 'reject') {
              await dispatch(rejectPaymentThunk({ id: confirmState.row.id, comment: reason })).unwrap();
            } else {
              await dispatch(cancelPaymentThunk({ id: confirmState.row.id, reason })).unwrap();
            }
            setConfirmState(null);
            loadPayments();
            loadSummaries();
          } catch (err) {
            dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
}
