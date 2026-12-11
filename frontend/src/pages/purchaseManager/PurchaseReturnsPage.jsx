import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus } from 'react-icons/lu';
import { vendorsSelectors } from '@/store/slices/mastersSlice';
import { savePurchaseReturnThunk } from '@/store/slices/purchasesSlice';
import { addActivityLog, pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function PurchaseReturnsPage() {
  const dispatch = useDispatch();
  const returns = useSelector((state) => state.purchases.purchaseReturns);
  const purchases = useSelector((state) => state.purchases.purchases.filter((p) => p.status === 'Approved'));
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter } = useTableFilters({ pageSize: 8 });

  const [open, setOpen] = useState(false);
  const [purchaseId, setPurchaseId] = useState(purchases[0]?.id || '');
  const [qty, setQty] = useState('2');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedPurchase = purchases.find((p) => p.id === purchaseId);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!selectedPurchase || !reason.trim()) return;
    setSaving(true);
    try {
      const line = selectedPurchase.lines[0];
      const q = Number(qty) || 1;
      const amountPaise = Math.round(q * (line?.ratePaise || 250000));
      const saved = await dispatch(
        savePurchaseReturnThunk({
          date: TODAY_ISO,
          purchaseId: selectedPurchase.id,
          vendorId: selectedPurchase.vendorId,
          productId: line?.productId,
          warehouseId: 'wh-1',
          quantity: q,
          unit: line?.unit || 'Quintal',
          qtyKg: q * 100,
          amountPaise,
          reason: reason.trim(),
          status: 'Approved',
          createdBy: currentUser?.id,
          approvedBy: currentUser?.id,
          createdAt: new Date().toISOString(),
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Purchase Return', action: 'Created', details: `Recorded purchase return ${saved.returnNumber}` }));
      dispatch(pushToast({ type: 'success', message: `Purchase return ${saved.returnNumber} recorded; stock & vendor ledger adjusted.` }));
      setOpen(false);
      setReason('');
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    alignCol({ key: 'returnNumber', label: 'Return #', render: (r) => <span className="font-bold tabular-nums-slashed">{r.returnNumber}</span> }),
    alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    alignCol({ key: 'vendorId', label: 'Vendor', render: (r) => renderTruncated(vendorsMap[r.vendorId]?.name || r.vendorId, 'max-w-[105px] xl:max-w-[175px]') }),
    alignCol({ key: 'qtyKg', label: 'Returned Weight', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.qtyKg).toFixed(1)} KG` }),
    alignCol({ key: 'amountPaise', label: 'Adjustment', align: 'right', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => formatINR(r.amountPaise) }),
    alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason, 'max-w-[140px] xl:max-w-[260px]') }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className="!px-1.5 !text-[11px]" /> }),
  ];

  return (
    <div>
      <PageHeader
        title="Purchase Returns"
        subtitle="Return damaged or off-grade grain lots to mandi vendors and adjust stock + payable ledger"
        actions={<Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>New Purchase Return</Button>}
      />
      <DataTable
        columns={columns}
        data={returns}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20]}
        alwaysShowPagination
        itemLabel="returns"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-purchase-returns"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Record Purchase Return" size="md">
        <form onSubmit={handleSave} className="space-y-3">
          <Select
            label="Purchase Voucher"
            required
            value={purchaseId}
            onChange={(e) => setPurchaseId(e.target.value)}
            options={purchases.map((p) => ({
              value: p.id,
              label: `${p.voucherNumber} — ${vendorsMap[p.vendorId]?.name || ''} (${p.lines?.[0]?.productName})`,
            }))}
          />
          <Input label="Return Quantity (Quintals)" required type="number" step="0.1" min="0.1" value={qty} onChange={(e) => setQty(e.target.value)} />
          <Input label="Reason for Return" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Excess moisture or foreign matter" />
          {selectedPurchase && (
            <p className="text-xs text-muted">
              Estimated credit adjustment: {formatINR(toPaise((Number(qty) || 0) * ((selectedPurchase.lines?.[0]?.ratePaise || 0) / 100)))}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Return</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
