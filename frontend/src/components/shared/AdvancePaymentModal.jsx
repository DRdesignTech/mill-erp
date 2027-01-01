import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { LuUpload, LuX } from 'react-icons/lu';
import * as salesFinanceService from '@/services/salesFinanceService';
import { savePaymentThunk, saveReceiptThunk } from '@/store/thunks/salesFinanceThunks';
import { getTodayIstIso, isNotFutureDate } from '@/utils/validators';
import { validatePaymentDetails } from '@/utils/paymentValidation';
import { formatINR } from '@/utils/formatters';
import { pushToast } from '@/store/actions';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';

/**
 * Reusable standalone Advance (On-Account) Payment modal.
 * Intentionally has NO invoice / purchase selector — saves with allocations: [].
 */
function AdvancePaymentFormInner({
  onClose,
  partyType = 'VENDOR',
  fixedParty = null,
  parties = [],
  onSaved,
}) {
  const dispatch = useDispatch();
  const isCustomer = partyType === 'CUSTOMER';

  const [partyId, setPartyId] = useState(() => fixedParty?.id || parties[0]?.id || '');
  const [txnDate, setTxnDate] = useState(() => getTodayIstIso());
  const [amountPaise, setAmountPaise] = useState(0);
  const [payDetails, setPayDetails] = useState({ mode: 'NEFT', transactionId: '', rrn: '', utr: '', remarks: '' });
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const isCash = String(payDetails.mode || '').toUpperCase() === 'CASH';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const resolvedPartyId = fixedParty?.id || partyId;
    if (!resolvedPartyId) {
      return setError(`Please select a ${isCustomer ? 'customer' : 'vendor'}.`);
    }
    if (!txnDate || !isNotFutureDate(txnDate)) {
      return setError('Date cannot be in the future.');
    }
    if (!(amountPaise > 0)) {
      return setError('Advance amount must be greater than ₹0.00.');
    }
    const payCheck = validatePaymentDetails(payDetails);
    if (!payCheck.valid) {
      return setError(payCheck.firstError);
    }

    setSaving(true);
    try {
      const amountStr = (amountPaise / 100).toFixed(2);
      const commonDetails = {
        paymentMode: salesFinanceService.toApiMode(payDetails.mode),
        companyBankAccountId: payDetails.companyBankAccountId || payDetails.bankAccountId || null,
        transactionId: payDetails.transactionId?.trim() || null,
        rrn: payDetails.rrn?.trim() || null,
        utr: payDetails.utr?.trim() || null,
        bankUpiDetails: payDetails.bankUpiDetails?.trim() || null,
        instrumentNumber: payDetails.instrumentNumber?.trim() || null,
        instrumentDate: payDetails.instrumentDate || null,
        remarks: payDetails.remarks?.trim() || `Advance payment (${isCustomer ? 'Customer' : 'Vendor'} on-account)`,
        allocations: [],
        submit: true,
      };

      const created = isCustomer
        ? await dispatch(
            saveReceiptThunk({
              customerId: resolvedPartyId,
              receiptDate: txnDate,
              receivedAmount: amountStr,
              ...commonDetails,
            })
          ).unwrap()
        : await dispatch(
            savePaymentThunk({
              payeeType: 'VENDOR',
              partyId: resolvedPartyId,
              paymentDate: txnDate,
              amount: amountStr,
              ...commonDetails,
            })
          ).unwrap();

      const recordId = created?.id || created?.receipt?.id || created?.payment?.id;
      if (!isCash && recordId && files.length > 0) {
        for (const f of files) {
          try {
            if (isCustomer) {
              await salesFinanceService.uploadReceiptAttachment(recordId, f, 'payment_proof');
            } else {
              await salesFinanceService.uploadPaymentAttachment(recordId, f, 'payment_proof');
            }
          } catch {
            dispatch(pushToast({ type: 'warning', title: 'Attachment Failed', message: `Could not upload ${f.name}.` }));
          }
        }
      }

      for (const w of created?.warnings || []) {
        dispatch(pushToast({ type: 'warning', title: 'Cash Limit / Warning', message: w.message || String(w) }));
      }

      dispatch(
        pushToast({
          type: 'success',
          title: isCustomer ? 'Customer Advance Recorded' : 'Vendor Advance Recorded',
          message: `${formatINR(amountPaise)} saved as unallocated advance (no bill linked).`,
        })
      );

      onSaved?.(created);
      onClose?.();
    } catch (err) {
      setError(err?.message || `Failed to save ${isCustomer ? 'customer' : 'vendor'} advance.`);
    } finally {
      setSaving(false);
    }
  };

  return (
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {fixedParty ? (
            <Input
              label={isCustomer ? 'Customer' : 'Vendor'}
              value={fixedParty.name}
              disabled
            />
          ) : (
            <Select
              label={isCustomer ? 'Customer' : 'Vendor'}
              required
              placeholder={`Select ${isCustomer ? 'customer' : 'vendor'}`}
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              options={parties.map((p) => ({ value: p.id, label: `${p.name}${p.code ? ` (${p.code})` : ''}` }))}
            />
          )}
          <Input
            label="Advance Date"
            type="date"
            required
            max={getTodayIstIso()}
            value={txnDate}
            onChange={(e) => setTxnDate(e.target.value)}
          />
          <MoneyInput
            label="Advance Amount"
            required
            valuePaise={amountPaise}
            onChangePaise={setAmountPaise}
          />
        </div>

        <PaymentDetailsForm
          value={payDetails}
          onChange={(next) => {
            if (String(next?.mode || '').toUpperCase() === 'CASH') setFiles([]);
            setPayDetails(next);
          }}
        />

        {!isCash && (
          <div className="space-y-2 rounded-xl border border-dashed border-border bg-surface-alt/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-main">Payment Proof Attachment (PDF / Image)</p>
                <p className="text-[11px] text-muted">Optional — upload bank slip, UTR screenshot, or PDF</p>
              </div>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-main hover:bg-surface-alt cursor-pointer">
                <LuUpload className="h-3.5 w-3.5" />
                <span>Add File</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []);
                    if (picked.length) setFiles((prev) => [...prev, ...picked]);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {files.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {files.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-main"
                  >
                    <span className="max-w-[180px] truncate">{f.name}</span>
                    <button
                      type="button"
                      className="text-muted hover:text-danger cursor-pointer"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <LuX className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {isCustomer ? 'Save Customer Advance' : 'Save Vendor Advance'}
          </Button>
        </div>
      </form>
  );
}

export default function AdvancePaymentModal({
  open,
  onClose,
  partyType = 'VENDOR', // 'VENDOR' | 'CUSTOMER'
  fixedParty = null, // { id, name }
  parties = [],
  onSaved,
}) {
  const isCustomer = partyType === 'CUSTOMER';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isCustomer
          ? `Receive Customer Advance${fixedParty?.name ? ` — ${fixedParty.name}` : ''}`
          : `Send Vendor Advance${fixedParty?.name ? ` — ${fixedParty.name}` : ''}`
      }
      subtitle="Recorded on-account with no invoice or purchase linked. Can be adjusted against future bills."
      size="lg"
    >
      {open && (
        <AdvancePaymentFormInner
          key={`${partyType}-${fixedParty?.id || 'any'}`}
          onClose={onClose}
          partyType={partyType}
          fixedParty={fixedParty}
          parties={parties}
          onSaved={onSaved}
        />
      )}
    </Modal>
  );
}
