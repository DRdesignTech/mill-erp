import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate, useSearchParams } from 'react-router';
import { LuSave, LuArrowLeft, LuPackageCheck } from 'react-icons/lu';
import { vendorsSelectors, transportersSelectors, warehousesSelectors, productsSelectors } from '@/store/slices/mastersSlice';
import { savePickupThunk } from '@/store/slices/pickupsSlice';
import { markPickupDeliveredThunk } from '@/store/thunks/pickupThunks';
import { addActivityLog, pushToast } from '@/store/actions';
import { PICKUP_STATUSES, TODAY_ISO } from '@/utils/constants';
import { isValidMobile } from '@/utils/validators';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import FileUploader from '@/components/shared/FileUploader';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function PickupDetailPage() {
  const { id } = useParams();
  const isNew = !id;
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const existing = useSelector((state) => (id ? state.pickups.pickups.find((p) => p.id === id) : null));
  const approvedPurchases = useSelector((state) => state.purchases.purchases.filter((p) => p.status === 'Approved'));
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const transporters = useSelector(transportersSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const prePurchaseId = searchParams.get('purchaseId') || approvedPurchases[0]?.id || '';
  const [form, setForm] = useState(() =>
    existing
      ? { ...existing, actualWeightKg: existing.actualWeightKg || existing.orderedWeightKg }
      : {
          purchaseId: prePurchaseId,
          pickupPerson: currentUser?.name || 'Vikram Pawar',
          pickupMobile: currentUser?.mobile || '9822000004',
          transporterId: transporters[0]?.id || '',
          vehicleNumber: transporters[0]?.vehicles?.[0]?.vehicleNumber || '',
          driverName: transporters[0]?.vehicles?.[0]?.driverName || '',
          driverMobile: transporters[0]?.vehicles?.[0]?.driverMobile || '',
          warehouseId: warehouses[0]?.id || 'wh-1',
          pickupDate: TODAY_ISO,
          status: 'Pending',
          actualWeightKg: 0,
          remarks: '',
        }
  );
  const [slips, setSlips] = useState(() => (existing?.weighbridgeSlip ? [existing.weighbridgeSlip] : []));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deliverConfirm, setDeliverConfirm] = useState(false);

  const linkedPurchase = approvedPurchases.find((p) => p.id === form.purchaseId) || approvedPurchases[0];
  const linkedVendor = linkedPurchase ? vendorsMap[linkedPurchase.vendorId] : null;
  const firstLine = linkedPurchase?.lines?.[0] || {};
  const orderedWeightKg = existing?.orderedWeightKg || firstLine.weightKg || 1000;
  const diffKg = Math.round(((Number(form.actualWeightKg) || 0) - orderedWeightKg) * 1000) / 1000;

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.pickupPerson.trim()) return setError('Pickup person name is required.');
    if (!isValidMobile(form.pickupMobile)) return setError('Enter valid 10-digit mobile for pickup person.');
    if (!form.vehicleNumber.trim()) return setError('Vehicle number is required.');

    setSaving(true);
    try {
      const wh = warehouses.find((w) => w.id === form.warehouseId);
      const prod = products.find((p) => p.id === (existing?.productId || firstLine.productId));
      const payload = {
        ...(existing || {}),
        ...form,
        vehicleNumber: form.vehicleNumber.toUpperCase(),
        purchaseId: linkedPurchase?.id,
        purchaseVoucher: linkedPurchase?.voucherNumber,
        vendorId: linkedPurchase?.vendorId,
        pickupLocation: existing?.pickupLocation || linkedVendor?.address || 'Mandi Yard',
        deliveryLocation: wh?.name || 'Godown A',
        pickupDateTime: `${form.pickupDate}T11:30:00+05:30`,
        productId: prod?.id || firstLine.productId,
        productName: prod?.name || firstLine.productName,
        quantity: existing?.quantity || firstLine.quantity || 10,
        unit: existing?.unit || firstLine.unit || 'Quintal',
        orderedWeightKg,
        weighbridgeSlip: slips[0] || existing?.weighbridgeSlip || null,
        createdBy: existing?.createdBy || currentUser?.id,
        createdAt: existing?.createdAt || new Date().toISOString(),
      };
      const saved = await dispatch(savePickupThunk(payload)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Pickup',
          action: isNew ? 'Created' : 'Updated',
          details: `${isNew ? 'Created' : 'Updated'} pickup ${saved.pickupNumber}`,
        })
      );
      dispatch(pushToast({ type: 'success', message: `${saved.pickupNumber} saved.` }));
      navigate(`/pickups/${saved.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelivery = async () => {
    if (!existing) return;
    if (!(Number(form.actualWeightKg) > 0)) {
      setError('Actual weight must be greater than 0 KG.');
      setDeliverConfirm(false);
      return;
    }
    setSaving(true);
    try {
      await dispatch(
        markPickupDeliveredThunk({
          id: existing.id,
          actualWeightKg: Number(form.actualWeightKg),
          weighbridgeSlip: slips[0] || existing.weighbridgeSlip,
          remarks: form.remarks,
        })
      ).unwrap();
      setDeliverConfirm(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <PageHeader
        title={isNew ? 'Schedule Material Pickup' : `${existing?.pickupNumber || 'Pickup'}`}
        subtitle={linkedPurchase ? `Purchase: ${linkedPurchase.voucherNumber} • Vendor: ${linkedVendor?.name || ''}` : 'Market pickup & weighbridge receipt'}
        badge={!isNew && existing ? <Badge status={existing.status} /> : null}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/pickups')}>Back</Button>
            {can('pickups.edit') && existing?.status !== 'Delivered' && (
              <>
                <Button type="submit" variant="secondary" size="sm" icon={LuSave} loading={saving}>Save Details</Button>
                {!isNew && (
                  <Button type="button" size="sm" icon={LuPackageCheck} onClick={() => setDeliverConfirm(true)}>
                    Mark Delivered &amp; Update Stock
                  </Button>
                )}
              </>
            )}
            {isNew && (
              <Button type="submit" size="sm" icon={LuSave} loading={saving}>Create Pickup</Button>
            )}
          </div>
        }
      />

      {error && <p className="text-xs text-danger font-medium">{error}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="1. Pickup Person & Purchase Link">
          <div className="space-y-3">
            <Select
              label="Linked Approved Purchase"
              required
              disabled={!isNew}
              value={form.purchaseId}
              onChange={(e) => setForm({ ...form, purchaseId: e.target.value })}
              options={approvedPurchases.map((p) => ({
                value: p.id,
                label: `${p.voucherNumber} — ${vendorsMap[p.vendorId]?.name || ''} (${p.lines?.[0]?.productName})`,
              }))}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Pickup Person (Collected By)" required value={form.pickupPerson} onChange={(e) => setForm({ ...form, pickupPerson: e.target.value })} />
              <Input label="Pickup Mobile" required value={form.pickupMobile} onChange={(e) => setForm({ ...form, pickupMobile: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Pickup Date" type="date" value={form.pickupDate} onChange={(e) => setForm({ ...form, pickupDate: e.target.value })} />
              {!isNew && existing?.status !== 'Delivered' && (
                <Select
                  label="Current Status"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  options={PICKUP_STATUSES.filter((s) => s !== 'Delivered')}
                />
              )}
            </div>
          </div>
        </Card>

        <Card title="2. Vehicle, Driver & Godown">
          <div className="space-y-3">
            <Select
              label="Transporter"
              value={form.transporterId}
              onChange={(e) => {
                const t = transporters.find((x) => x.id === e.target.value);
                setForm({
                  ...form,
                  transporterId: e.target.value,
                  vehicleNumber: t?.vehicles?.[0]?.vehicleNumber || form.vehicleNumber,
                  driverName: t?.vehicles?.[0]?.driverName || form.driverName,
                  driverMobile: t?.vehicles?.[0]?.driverMobile || form.driverMobile,
                });
              }}
              options={transporters.map((t) => ({ value: t.id, label: t.name }))}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Vehicle Number" required value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })} />
              <Input label="Driver Name" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} />
            </div>
            <Select
              label="Delivery Godown / Mill"
              value={form.warehouseId}
              onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </div>
        </Card>

        <Card title="3. Weighbridge Verification & Difference" className="lg:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
            <Input label="Ordered Weight (KG)" disabled value={orderedWeightKg.toFixed(3)} className="tabular-nums-slashed" />
            <Input
              label="Actual Weighbridge Weight (KG)"
              type="number"
              step="0.001"
              disabled={existing?.status === 'Delivered'}
              value={form.actualWeightKg}
              onChange={(e) => setForm({ ...form, actualWeightKg: e.target.value })}
              className="tabular-nums-slashed font-bold"
            />
            <Input
              label="Ordered vs Received Variance (KG)"
              disabled
              value={`${diffKg > 0 ? '+' : ''}${diffKg.toFixed(3)} KG`}
              className={`tabular-nums-slashed font-bold ${diffKg < 0 ? 'text-danger' : 'text-success'}`}
            />
          </div>

          {existing?.status === 'Delivered' ? (
            <AttachmentViewer attachments={slips} emptyText="No weighbridge slip uploaded." />
          ) : (
            <FileUploader
              label="Weighbridge Slip / Transit Receipt (Camera supported on mobile)"
              multiple={false}
              allowCamera
              files={slips}
              onChange={setSlips}
            />
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={deliverConfirm}
        onClose={() => setDeliverConfirm(false)}
        onConfirm={handleConfirmDelivery}
        loading={saving}
        title="Confirm Delivery & Stock Inward"
        message={`Mark ${existing?.pickupNumber} as Delivered with actual weight ${Number(form.actualWeightKg || 0).toFixed(3)} KG? Stock in ${warehouses.find((w) => w.id === form.warehouseId)?.name || 'Godown'} will increase once by this exact weight.`}
        confirmLabel="Confirm Delivery"
      />
    </form>
  );
}
