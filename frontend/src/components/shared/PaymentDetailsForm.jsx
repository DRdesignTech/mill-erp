import { useSelector } from 'react-redux';
import { PAYMENT_MODES } from '@/utils/constants';
import { ACCOUNT_IDS } from '@/utils/accounting';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';

/**
 * Shared Payment Details Form reused by Invoice, Receipt, Payment & Expense screens.
 * Keeps RRN, UTR, Transaction ID as strings to preserve leading zeros.
 */
export default function PaymentDetailsForm({ value = {}, onChange, duplicateWarning }) {
  const banks = useSelector((state) => state.admin?.companySettings?.banks || []);
  const mode = value.mode || 'UPI';

  const setField = (k, v) => {
    onChange({ ...value, [k]: v });
  };

  const bankOptions = [
    { value: ACCOUNT_IDS.CASH, label: 'Cash Counter' },
    ...banks.map((b) => ({ value: b.id, label: `${b.bankName} (${b.accountNumber.slice(-4)})` })),
  ];

  const showUPI = mode === 'UPI';
  const showIMPS = mode === 'IMPS';
  const showBankTransfer = mode === 'NEFT' || mode === 'RTGS' || mode === 'Bank Transfer';
  const showCheque = mode === 'Cheque';
  const showOther = mode === 'Other';

  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface-alt/40 p-3.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <Select
          label="Mode of Payment"
          required
          options={PAYMENT_MODES}
          value={mode}
          onChange={(e) => {
            const nextMode = e.target.value;
            onChange({
              ...value,
              mode: nextMode,
              bankAccountId: nextMode === 'Cash' ? ACCOUNT_IDS.CASH : value.bankAccountId === ACCOUNT_IDS.CASH ? banks[0]?.id || ACCOUNT_IDS.BANK_HDFC : value.bankAccountId || banks[0]?.id || ACCOUNT_IDS.BANK_HDFC,
            });
          }}
        />

        {mode !== 'Cash' && (
          <Select
            label="Bank / Account"
            options={bankOptions}
            value={value.bankAccountId || ACCOUNT_IDS.BANK_HDFC}
            onChange={(e) => setField('bankAccountId', e.target.value)}
          />
        )}

        {(showUPI || showIMPS || showBankTransfer || showOther) && (
          <Input
            label="Transaction ID / Reference"
            value={value.transactionId || ''}
            onChange={(e) => setField('transactionId', e.target.value)}
            placeholder="e.g. TXN2026120401"
            className="tabular-nums-slashed"
          />
        )}

        {(showUPI || showIMPS) && (
          <Input
            label="RRN Number (Optional)"
            value={value.rrn || ''}
            onChange={(e) => setField('rrn', e.target.value)}
            placeholder="12-digit RRN string"
            className="tabular-nums-slashed"
            helperText={duplicateWarning && value.rrn ? duplicateWarning : undefined}
          />
        )}

        {(showUPI || showBankTransfer) && (
          <Input
            label="UTR Number (Optional)"
            value={value.utr || ''}
            onChange={(e) => setField('utr', e.target.value)}
            placeholder="Bank UTR string"
            className="tabular-nums-slashed"
            helperText={duplicateWarning && value.utr ? duplicateWarning : undefined}
          />
        )}

        {showUPI && (
          <Input
            label="UPI Handle / Details"
            value={value.bankUpiDetails || ''}
            onChange={(e) => setField('bankUpiDetails', e.target.value)}
            placeholder="party@okaxis"
          />
        )}

        {showCheque && (
          <>
            <Input
              label="Cheque Number"
              value={value.chequeNumber || ''}
              onChange={(e) => setField('chequeNumber', e.target.value)}
              placeholder="6-digit cheque no"
              className="tabular-nums-slashed"
            />
            <Input
              label="Cheque Date"
              type="date"
              value={value.chequeDate || ''}
              onChange={(e) => setField('chequeDate', e.target.value)}
            />
          </>
        )}

        <Input
          label="Payment Remarks"
          value={value.remarks || ''}
          onChange={(e) => setField('remarks', e.target.value)}
          placeholder="Notes about payment..."
          containerClassName={mode === 'Cash' ? 'sm:col-span-2' : ''}
        />
      </div>

      {duplicateWarning && (
        <p className="text-xs text-warning font-medium">{duplicateWarning}</p>
      )}
    </div>
  );
}
