import { useState, useEffect, useMemo } from 'react';
import { masterService } from '@/services/masterService';
import { PAYMENT_MODES } from '@/utils/constants';
import { getPaymentFieldMeta, validatePaymentDetails } from '@/utils/paymentValidation';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';

/**
 * Shared Payment Details Form reused by Invoice, Receipt, Payment & Expense screens.
 * Keeps RRN, UTR, Transaction ID as strings to preserve leading zeros and resolves
 * real Company Bank Account UUIDs from the backend.
 */
export default function PaymentDetailsForm({ value = {}, onChange, duplicateWarning, showErrors = false }) {
  const [companyBanks, setCompanyBanks] = useState([]);
  const [touched, setTouched] = useState({});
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

  const meta = useMemo(() => getPaymentFieldMeta(mode), [mode]);
  const validation = useMemo(() => validatePaymentDetails({ ...value, mode }), [value, mode]);

  const markTouched = (k) => setTouched((prev) => (prev[k] ? prev : { ...prev, [k]: true }));
  const fieldErr = (k) => (showErrors || touched[k] ? validation.errors[k] : undefined);

  const setField = (k, v) => {
    markTouched(k);
    onChange({ ...value, [k]: v });
  };

  const bankOptions = companyBanks.map((b) => ({
    value: b.id,
    label: `${b.label || b.bankName} (..${b.accountLast4 || '****'})`,
  }));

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
            setTouched({});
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
            required={meta.bankRequired}
            placeholder={bankOptions.length ? 'Select bank account' : 'No active bank accounts'}
            options={bankOptions}
            value={selectedBankId}
            error={fieldErr('companyBankAccountId')}
            onChange={(e) => {
              markTouched('companyBankAccountId');
              onChange({
                ...value,
                companyBankAccountId: e.target.value || null,
                bankAccountId: e.target.value,
              });
            }}
          />
        )}

        {meta.transactionId.show && (
          <Input
            label={meta.transactionId.label}
            required={meta.transactionId.required}
            value={value.transactionId || ''}
            onChange={(e) => setField('transactionId', e.target.value)}
            onBlur={() => markTouched('transactionId')}
            placeholder={meta.transactionId.placeholder}
            maxLength={35}
            className="tabular-nums-slashed"
            error={fieldErr('transactionId')}
            helperText={meta.transactionId.hint}
          />
        )}

        {meta.rrn.show && (
          <Input
            label={meta.rrn.label}
            required={meta.rrn.required}
            value={value.rrn || ''}
            onChange={(e) => setField('rrn', e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12))}
            onBlur={() => markTouched('rrn')}
            placeholder={meta.rrn.placeholder}
            maxLength={12}
            className="tabular-nums-slashed"
            error={fieldErr('rrn')}
            helperText={duplicateWarning && value.rrn ? duplicateWarning : meta.rrn.hint}
          />
        )}

        {meta.utr.show && (
          <Input
            label={meta.utr.label}
            required={meta.utr.required}
            value={value.utr || ''}
            onChange={(e) => setField('utr', e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 22))}
            onBlur={() => markTouched('utr')}
            placeholder={meta.utr.placeholder}
            maxLength={22}
            className="tabular-nums-slashed"
            error={fieldErr('utr')}
            helperText={duplicateWarning && value.utr ? duplicateWarning : meta.utr.hint}
          />
        )}

        {meta.upiId.show && (
          <Input
            label={meta.upiId.label}
            value={value.bankUpiDetails || ''}
            onChange={(e) => setField('bankUpiDetails', e.target.value)}
            onBlur={() => markTouched('bankUpiDetails')}
            placeholder={meta.upiId.placeholder}
            error={fieldErr('bankUpiDetails')}
            helperText={meta.upiId.hint}
          />
        )}

        {meta.cheque.show && (
          <>
            <Input
              label="Cheque Number"
              required
              value={value.instrumentNumber || value.chequeNumber || ''}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                markTouched('instrumentNumber');
                onChange({
                  ...value,
                  instrumentNumber: digits,
                  chequeNumber: digits,
                });
              }}
              onBlur={() => markTouched('instrumentNumber')}
              placeholder="6-digit cheque no"
              maxLength={6}
              inputMode="numeric"
              className="tabular-nums-slashed"
              error={fieldErr('instrumentNumber')}
              helperText={meta.cheque.hint}
            />
            <Input
              label="Cheque Date"
              required
              type="date"
              value={value.instrumentDate || value.chequeDate || ''}
              onChange={(e) => {
                markTouched('instrumentDate');
                onChange({
                  ...value,
                  instrumentDate: e.target.value,
                  chequeDate: e.target.value,
                });
              }}
              onBlur={() => markTouched('instrumentDate')}
              error={fieldErr('instrumentDate')}
            />
          </>
        )}

        <Input
          label="Payment Remarks"
          value={value.remarks || ''}
          onChange={(e) => setField('remarks', e.target.value)}
          placeholder="Notes about payment (e.g. bank reference, bill details, partial payment note)..."
          containerClassName="sm:col-span-2 lg:col-span-3"
        />
      </div>

      {duplicateWarning && (
        <p className="text-xs text-warning font-medium">{duplicateWarning}</p>
      )}
    </div>
  );
}
