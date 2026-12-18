import { useState, useEffect } from 'react';
import { masterService } from '@/services/masterService';
import { PAYMENT_MODES } from '@/utils/constants';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';

/**
 * Shared Payment Details Form reused by Invoice, Receipt, Payment & Expense screens.
 * Keeps RRN, UTR, Transaction ID as strings to preserve leading zeros and resolves
 * real Company Bank Account UUIDs from the backend.
 */
export default function PaymentDetailsForm({ value = {}, onChange, duplicateWarning }) {
  const [companyBanks, setCompanyBanks] = useState([]);
  const mode = value.mode || 'UPI';

  useEffect(() => {
    let active = true;
    masterService
      .listCompanyBankAccounts()
      .then((list) => {
        if (!active) return;
        const rows = Array.isArray(list) ? list.filter((b) => b.isActive !== false) : [];
        setCompanyBanks(rows);
        const currentBankId = value.companyBankAccountId || value.bankAccountId || '';
        const isUuid = /^[0-9a-f-]{36}$/i.test(currentBankId);
        if (mode !== 'Cash' && rows.length > 0 && !isUuid) {
          const def = rows.find((b) => b.isDefault) || rows[0];
          onChange({
            ...value,
            companyBankAccountId: def.id,
            bankAccountId: def.id,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setField = (k, v) => {
    onChange({ ...value, [k]: v });
  };

  const bankOptions = companyBanks.map((b) => ({
    value: b.id,
    label: `${b.label || b.bankName} (..${b.accountLast4 || '****'})`,
  }));

  const showUPI = mode === 'UPI';
  const showIMPS = mode === 'IMPS';
  const showBankTransfer = mode === 'NEFT' || mode === 'RTGS' || mode === 'Bank Transfer';
  const showCheque = mode === 'Cheque';
  const showOther = mode === 'Other';

  const selectedBankId = value.companyBankAccountId || value.bankAccountId || companyBanks[0]?.id || '';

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
            const defBankId = companyBanks.find((b) => b.isDefault)?.id || companyBanks[0]?.id || '';
            const nextBank = nextMode === 'Cash' ? '' : (/^[0-9a-f-]{36}$/i.test(selectedBankId) ? selectedBankId : defBankId);
            onChange({
              ...value,
              mode: nextMode,
              companyBankAccountId: nextBank || null,
              bankAccountId: nextBank || '',
            });
          }}
        />

        {mode !== 'Cash' && (
          <Select
            label="Company Bank Account"
            placeholder={bankOptions.length ? 'Select bank account' : 'No active bank accounts'}
            options={bankOptions}
            value={selectedBankId}
            onChange={(e) =>
              onChange({
                ...value,
                companyBankAccountId: e.target.value || null,
                bankAccountId: e.target.value,
              })
            }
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
              value={value.instrumentNumber || value.chequeNumber || ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  instrumentNumber: e.target.value,
                  chequeNumber: e.target.value,
                })
              }
              placeholder="6-digit cheque no"
              className="tabular-nums-slashed"
            />
            <Input
              label="Cheque Date"
              type="date"
              value={value.instrumentDate || value.chequeDate || ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  instrumentDate: e.target.value,
                  chequeDate: e.target.value,
                })
              }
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
