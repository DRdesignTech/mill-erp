import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate, useSearchParams } from 'react-router';
import {
  LuSave,
  LuArrowLeft,
  LuPackageCheck,
  LuTruck,
  LuBan,
  LuSlidersHorizontal,
} from 'react-icons/lu';
import {
  transportersSelectors,
  warehousesSelectors,
  fetchPartiesThunk,
  fetchWarehousesThunk,
} from '@/store/slices/mastersSlice';
import { fetchPurchasesThunk } from '@/store/thunks/purchaseThunks';
import {
  fetchPickupByIdThunk,
  savePickupThunk,
  markPickedUpThunk,
  markInTransitThunk,
  deliverPickupThunk,
  cancelPickupThunk,
  correctPickupReceiptThunk,
  uploadPickupAttachmentThunk,
  deletePickupAttachmentThunk,
  fetchPurchaseReceiptSummaryThunk,
  lookupTransporterVehiclesThunk,
} from '@/store/thunks/pickupThunks';
import { clearSelectedPickup } from '@/store/slices/pickupsSlice';
import { fileService } from '@/services/fileService';
import { TODAY_ISO } from '@/utils/constants';
import { formatDateTime } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import FileUploader from '@/components/shared/FileUploader';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import Modal from '@/components/ui/Modal';

function getUnitToKgFactor(line) {
  const unit = String(line?.unit || 'KG').toUpperCase();
  if (unit === 'QUINTAL') return 100;
  if (unit === 'TON') return 1000;
  if (unit === 'BAG') return Number(line?.bagWeightKg || line?.product?.bagWeightKg || 50);
  return 1;
}

export default function PickupDetailPage() {
  const { id } = useParams();
  const isNew = !id;
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();

  const existing = useSelector((state) => {
    if (!id) return null;
    if (state.pickups.selectedPickup?.id === id) return state.pickups.selectedPickup;
    return state.pickups.pickups.find((p) => p.id === id) || null;
  });
  const loading = useSelector((state) => state.pickups.loading);
  const receiptSummary = useSelector((state) => state.pickups.purchaseReceiptSummary);
  const vehiclesLookup = useSelector((state) => state.pickups.vehiclesLookup);

  const approvedPurchases = useSelector((state) =>
    state.purchases.purchases.filter((p) => p.status === 'Approved' || p.rawStatus === 'APPROVED')
  );
  const transporters = useSelector(transportersSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [formDraft, setFormDraft] = useState(null);
  const [lineQtyMap, setLineQtyMap] = useState({});
  const [deliverDraft, setDeliverDraft] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deliverConfirm, setDeliverConfirm] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [correctOpen, setCorrectOpen] = useState(false);
  const [correctReason, setCorrectReason] = useState('');

  useEffect(() => {
    dispatch(fetchWarehousesThunk());
    dispatch(fetchPartiesThunk({ type: 'TRANSPORTER', pageSize: 100 }));
    dispatch(lookupTransporterVehiclesThunk());
    if (isNew) {
      dispatch(clearSelectedPickup());
      dispatch(fetchPurchasesThunk({ status: 'APPROVED', pageSize: 100 }));
    } else if (id) {
      dispatch(fetchPickupByIdThunk(id));
    }
    return () => {
      dispatch(clearSelectedPickup());
    };
  }, [dispatch, id, isNew]);

  const defaultWhId = useMemo(() => (warehouses.find((w) => w.isDefault) || warehouses[0])?.id || '', [warehouses]);
  const defaultPurchaseId = searchParams.get('purchaseId') || approvedPurchases[0]?.id || '';

  const form = useMemo(() => {
    const base = !isNew && existing && existing.id === id
      ? {
          purchaseId: existing.purchaseId || '',
          warehouseId: existing.warehouseId || '',
          pickupDate: existing.pickupDate || TODAY_ISO,
          expectedDeliveryDate: existing.expectedDeliveryDate || '',
          pickupPersonName: existing.pickupPersonName || existing.pickupPerson || '',
          pickupPersonMobile: existing.pickupPersonMobile || existing.pickupMobile || '',
          transporterId: existing.transporterId || '',
          vehicleId: existing.vehicleId || '',
          vehicleNumber: existing.vehicleNumber || '',
          driverName: existing.driverName || '',
          driverMobile: existing.driverMobile || '',
          remarks: existing.remarks || '',
        }
      : {
          purchaseId: defaultPurchaseId,
          warehouseId: defaultWhId,
          pickupDate: TODAY_ISO,
          expectedDeliveryDate: '',
          pickupPersonName: currentUser?.name || '',
          pickupPersonMobile: currentUser?.mobile || '',
          transporterId: '',
          vehicleId: '',
          vehicleNumber: '',
          driverName: '',
          driverMobile: '',
          remarks: '',
        };
    return { ...base, ...(formDraft || {}) };
  }, [isNew, existing, id, defaultPurchaseId, defaultWhId, currentUser, formDraft]);

  const setForm = (updater) => {
    setFormDraft((prev) => {
      const curr = prev ? { ...form, ...prev } : form;
      return typeof updater === 'function' ? updater(curr) : updater;
    });
  };

  useEffect(() => {
    if (isNew && form.purchaseId) {
      dispatch(fetchPurchaseReceiptSummaryThunk(form.purchaseId));
    }
  }, [dispatch, isNew, form.purchaseId]);

  const deliverForm = useMemo(() => {
    const defaultActuals = {};
    (existing?.lines || []).forEach((l) => {
      defaultActuals[l.id] = {
        actualQuantity:
          l.actualQuantity !== null && l.actualQuantity !== undefined
            ? String(l.actualQuantity)
            : String(l.orderedQuantity ?? 0),
        varianceReason: l.varianceReason || '',
      };
    });
    const base = {
      deliveryDate: TODAY_ISO,
      weighbridgeSlipNumber: existing?.weighbridgeSlipNumber || '',
      grossWeightKg: existing?.grossWeightKg ? String(existing.grossWeightKg) : '',
      tareWeightKg: existing?.tareWeightKg ? String(existing.tareWeightKg) : '',
      remarks: existing?.remarks || '',
      lineActuals: defaultActuals,
    };
    if (!deliverDraft) return base;
    return {
      ...base,
      ...deliverDraft,
      lineActuals: { ...defaultActuals, ...(deliverDraft.lineActuals || {}) },
    };
  }, [existing, deliverDraft]);

  const setDeliverForm = (updater) => {
    setDeliverDraft((prev) => {
      const curr = prev ? { ...deliverForm, ...prev } : deliverForm;
      return typeof updater === 'function' ? updater(curr) : updater;
    });
  };

  const getLineOrderedQty = (purchaseLineId, fallbackQty) => {
    if (Object.prototype.hasOwnProperty.call(lineQtyMap, purchaseLineId)) {
      return lineQtyMap[purchaseLineId];
    }
    return fallbackQty ?? '0';
  };

  const rawStatus = existing?.rawStatus || existing?.status || 'PENDING';
  const canEditPickup = isNew || (rawStatus === 'PENDING' || rawStatus === 'PICKED_UP');
  const isDelivered = rawStatus === 'DELIVERED';
  const isCancelled = rawStatus === 'CANCELLED';

  const transporterVehicles = useMemo(() => {
    if (!form.transporterId) return vehiclesLookup;
    return vehiclesLookup.filter((v) => v.partyId === form.transporterId);
  }, [vehiclesLookup, form.transporterId]);

  const activeReceiptSummary = useMemo(
    () => (isNew && receiptSummary?.purchaseId === form.purchaseId ? receiptSummary : null),
    [isNew, receiptSummary, form.purchaseId]
  );

  const orderedWeightKg = useMemo(() => {
    if (activeReceiptSummary) {
      return (activeReceiptSummary.lines || []).reduce((sum, l) => {
        const q = Number(
          Object.prototype.hasOwnProperty.call(lineQtyMap, l.purchaseLineId)
            ? lineQtyMap[l.purchaseLineId]
            : l.remainingToPickQuantity
        ) || 0;
        const origQty = Number(l.orderedQuantity) || 1;
        const origWt = Number(l.orderedWeightKg) || 0;
        return sum + (origQty > 0 ? (q / origQty) * origWt : 0);
      }, 0);
    }
    return Number(existing?.orderedWeightKg || 0);
  }, [activeReceiptSummary, lineQtyMap, existing]);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.purchaseId) return setError('Linked approved purchase is required.');
    if (!form.warehouseId) return setError('Delivery godown is required.');
    if (!form.pickupPersonName.trim()) return setError('Pickup person name is required.');

    setSaving(true);
    try {
      const payload = {
        isEdit: !isNew,
        id: existing?.id,
        version: existing?.version,
        purchaseId: form.purchaseId,
        warehouseId: form.warehouseId,
        pickupDate: form.pickupDate,
        expectedDeliveryDate: form.expectedDeliveryDate || null,
        pickupPersonName: form.pickupPersonName.trim(),
        pickupPersonMobile: form.pickupPersonMobile?.trim() || null,
        transporterId: form.transporterId || null,
        vehicleId: form.vehicleId || null,
        vehicleNumber: form.vehicleNumber?.trim() ? form.vehicleNumber.trim().toUpperCase() : null,
        driverName: form.driverName?.trim() || null,
        driverMobile: form.driverMobile?.trim() || null,
        remarks: form.remarks?.trim() || null,
      };

      if (isNew) {
        const lines = (activeReceiptSummary?.lines || [])
          .map((l) => ({
            purchaseLineId: l.purchaseLineId,
            orderedQuantity: Number(getLineOrderedQty(l.purchaseLineId, l.remainingToPickQuantity)) || 0,
          }))
          .filter((l) => l.orderedQuantity > 0);
        if (lines.length === 0) {
          setError('Enter ordered quantity > 0 on at least one purchase line.');
          setSaving(false);
          return;
        }
        payload.lines = lines;
      } else if (rawStatus === 'PENDING' && existing?.lines?.length) {
        const lines = existing.lines
          .map((l) => ({
            purchaseLineId: l.purchaseLineId,
            orderedQuantity: Number(getLineOrderedQty(l.purchaseLineId, l.orderedQuantity)) || 0,
          }))
          .filter((l) => l.orderedQuantity > 0);
        if (lines.length > 0) payload.lines = lines;
      }

      const saved = await dispatch(savePickupThunk(payload)).unwrap();
      setFormDraft(null);
      if (isNew) navigate(`/pickups/${saved.id}`, { replace: true });
    } catch (err) {
      const msg = err?.message || 'Failed to save pickup.';
      setError(msg);
      dispatch(pushToast({ type: 'error', message: msg }));
    } finally {
      setSaving(false);
    }
  };

  const buildDeliverLines = () =>
    (existing?.lines || []).map((l) => {
      const entry = deliverForm.lineActuals?.[l.id] || {};
      return {
        pickupLineId: l.id,
        actualQuantity: Number(entry.actualQuantity ?? l.orderedQuantity ?? 0),
        varianceReason: entry.varianceReason?.trim() || null,
      };
    });

  const handleConfirmDelivery = async () => {
    if (!existing) return;
    setSaving(true);
    setError('');
    try {
      await dispatch(
        deliverPickupThunk({
          id: existing.id,
          deliveryDate: deliverForm.deliveryDate,
          weighbridgeSlipNumber: deliverForm.weighbridgeSlipNumber || null,
          grossWeightKg: deliverForm.grossWeightKg || null,
          tareWeightKg: deliverForm.tareWeightKg || null,
          remarks: deliverForm.remarks || null,
          lines: buildDeliverLines(),
        })
      ).unwrap();
      setDeliverConfirm(false);
    } catch (err) {
      const msg = err?.message || 'Failed to record delivery.';
      setError(msg);
      dispatch(pushToast({ type: 'error', message: msg }));
      setDeliverConfirm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCorrectReceipt = async (e) => {
    e.preventDefault();
    if (!existing || !correctReason.trim()) return;
    setSaving(true);
    setError('');
    try {
      await dispatch(
        correctPickupReceiptThunk({
          id: existing.id,
          reason: correctReason.trim(),
          correctionDate: deliverForm.deliveryDate,
          weighbridgeSlipNumber: deliverForm.weighbridgeSlipNumber || null,
          grossWeightKg: deliverForm.grossWeightKg || null,
          tareWeightKg: deliverForm.tareWeightKg || null,
          lines: buildDeliverLines(),
        })
      ).unwrap();
      setCorrectOpen(false);
      setCorrectReason('');
    } catch (err) {
      const msg = err?.message || 'Failed to correct receipt.';
      setError(msg);
      dispatch(pushToast({ type: 'error', message: msg }));
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async (action) => {
    if (!existing) return;
    setSaving(true);
    try {
      if (action === 'PICKED_UP') {
        await dispatch(markPickedUpThunk({ id: existing.id })).unwrap();
      } else if (action === 'IN_TRANSIT') {
        await dispatch(markInTransitThunk({ id: existing.id })).unwrap();
      }
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Transition failed.' }));
    } finally {
      setSaving(false);
    }
  };

  const handleAttachmentUpload = async (files) => {
    const first = files?.[0]?.rawFile || files?.[0]?.file || files?.[0];
    if (!first || !existing?.id || !(first instanceof File || first instanceof Blob)) return;
    try {
      await dispatch(uploadPickupAttachmentThunk({ pickupId: existing.id, file: first })).unwrap();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Upload failed.' }));
    }
  };

  if (!isNew && loading && !existing) {
    return <div className="p-8 text-center text-xs text-muted">Loading pickup details...</div>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <PageHeader
        title={isNew ? 'Schedule Material Pickup' : existing?.pickupNumber || 'Pickup'}
        subtitle={
          existing
            ? `Purchase: ${existing.purchaseVoucher} • Vendor: ${existing.vendorName}${existing.isOverdue ? ' • OVERDUE' : ''}`
            : 'Assign pickup staff, transporter/vehicle, and target godown for an approved purchase'
        }
        badge={!isNew && existing ? <Badge status={existing.status} /> : null}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/pickups')}>
              Back
            </Button>
            {isNew && (
              <Button type="submit" size="sm" icon={LuSave} loading={saving}>
                Create Pickup
              </Button>
            )}
            {!isNew && canAny(['pickups.update', 'pickups.edit']) && canEditPickup && (
              <Button type="submit" variant="secondary" size="sm" icon={LuSave} loading={saving}>
                Save Changes
              </Button>
            )}
            {!isNew && canAny(['pickups.update', 'pickups.edit']) && rawStatus === 'PENDING' && (
              <Button type="button" size="sm" icon={LuTruck} loading={saving} onClick={() => handleTransition('PICKED_UP')}>
                Mark Picked Up
              </Button>
            )}
            {!isNew && canAny(['pickups.update', 'pickups.edit']) && rawStatus === 'PICKED_UP' && (
              <Button type="button" size="sm" icon={LuTruck} loading={saving} onClick={() => handleTransition('IN_TRANSIT')}>
                Mark In Transit
              </Button>
            )}
            {!isNew && can('pickups.receive') && rawStatus === 'IN_TRANSIT' && (
              <Button type="button" size="sm" icon={LuPackageCheck} onClick={() => setDeliverConfirm(true)}>
                Deliver &amp; Update Stock
              </Button>
            )}
            {!isNew && can('pickups.cancel') && !isDelivered && !isCancelled && (
              <Button type="button" size="sm" variant="danger" icon={LuBan} onClick={() => setCancelOpen(true)}>
                Cancel Pickup
              </Button>
            )}
            {!isNew && can('pickups.receipt.correct') && isDelivered && (
              <Button type="button" size="sm" variant="outline" icon={LuSlidersHorizontal} onClick={() => setCorrectOpen(true)}>
                Correct Receipt
              </Button>
            )}
          </div>
        }
      />

      {error && <p className="rounded-lg border border-danger/40 bg-danger-soft/30 px-3 py-2 text-xs text-danger font-medium">{error}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="1. Pickup Assignment & Purchase Link">
          <div className="space-y-3">
            {isNew ? (
              <Select
                label="Linked Approved Purchase"
                required
                value={form.purchaseId}
                onChange={(e) => {
                  setLineQtyMap({});
                  setError('');
                  setForm({ ...form, purchaseId: e.target.value });
                }}
                options={approvedPurchases.map((p) => ({
                  value: p.id,
                  label: `${p.voucherNumber} — ${p.vendorName || p.vendor?.name || ''}`,
                }))}
              />
            ) : (
              <Input label="Linked Purchase" disabled value={`${existing?.purchaseVoucher || ''} — ${existing?.vendorName || ''}`} />
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Pickup Person" required disabled={!canEditPickup} value={form.pickupPersonName} onChange={(e) => setForm({ ...form, pickupPersonName: e.target.value })} />
              <Input label="Pickup Mobile" disabled={!canEditPickup} value={form.pickupPersonMobile} onChange={(e) => setForm({ ...form, pickupPersonMobile: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Pickup Date" type="date" required disabled={!canEditPickup} value={form.pickupDate} onChange={(e) => setForm({ ...form, pickupDate: e.target.value })} />
              <Input label="Expected Delivery Date" type="date" disabled={!canEditPickup} value={form.expectedDeliveryDate} onChange={(e) => setForm({ ...form, expectedDeliveryDate: e.target.value })} />
            </div>
          </div>
        </Card>

        <Card title="2. Transporter, Vehicle & Godown">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Transporter"
                disabled={!canEditPickup}
                value={form.transporterId}
                onChange={(e) => setForm({ ...form, transporterId: e.target.value, vehicleId: '' })}
                options={[{ value: '', label: 'Own / Unassigned' }, ...transporters.map((t) => ({ value: t.id, label: t.name }))]}
              />
              <Select
                label="Saved Vehicle"
                disabled={!canEditPickup}
                value={form.vehicleId}
                onChange={(e) => {
                  const v = transporterVehicles.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    vehicleId: e.target.value,
                    transporterId: v?.partyId || form.transporterId,
                    vehicleNumber: v?.vehicleNumber || form.vehicleNumber,
                    driverName: v?.driverName || form.driverName,
                    driverMobile: v?.driverMobile || form.driverMobile,
                  });
                }}
                options={[{ value: '', label: 'Custom / Select vehicle' }, ...transporterVehicles.map((v) => ({ value: v.id, label: `${v.vehicleNumber}${v.driverName ? ` (${v.driverName})` : ''}` }))]}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input label="Vehicle Number" disabled={!canEditPickup} value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })} />
              <Input label="Driver Name" disabled={!canEditPickup} value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} />
              <Input label="Driver Mobile" disabled={!canEditPickup} value={form.driverMobile} onChange={(e) => setForm({ ...form, driverMobile: e.target.value })} />
            </div>
            <Select
              label="Destination Godown"
              required
              disabled={!canEditPickup}
              value={form.warehouseId}
              onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </div>
        </Card>

        <Card title="3. Pickup Line Quantities & Weighbridge Verification" className="lg:col-span-2">
          {isNew ? (
            <div className="overflow-x-auto rounded border border-border mb-4">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Variety</th>
                    <th className="p-2 text-right">Purchased</th>
                    <th className="p-2 text-right">Remaining to Pick</th>
                    <th className="p-2 text-right w-40">Pickup Quantity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {!activeReceiptSummary ? (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-muted">
                        {form.purchaseId ? 'Loading purchase lines...' : 'Select an approved purchase above.'}
                      </td>
                    </tr>
                  ) : (activeReceiptSummary.lines || []).map((l) => (
                    <tr key={l.purchaseLineId}>
                      <td className="p-2 font-medium">{l.product?.name}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{l.orderedQuantity} {l.unit}</td>
                      <td className="p-2 text-right tabular-nums-slashed font-semibold">{l.remainingToPickQuantity} {l.unit}</td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          max={l.remainingToPickQuantity}
                          value={getLineOrderedQty(l.purchaseLineId, l.remainingToPickQuantity)}
                          onChange={(e) => setLineQtyMap((prev) => ({ ...prev, [l.purchaseLineId]: e.target.value }))}
                          className="h-7 w-28 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto rounded border border-border mb-4">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Variety</th>
                    <th className="p-2 text-right">Ordered</th>
                    <th className="p-2 text-right">Ordered (KG)</th>
                    <th className="p-2 text-right">Actual Qty</th>
                    <th className="p-2 text-right">Actual (KG)</th>
                    <th className="p-2 text-right">Variance (KG)</th>
                    <th className="p-2 text-left">Variance Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(existing?.lines || []).map((l) => {
                    const act = deliverForm.lineActuals?.[l.id] || {};
                    const editableActual = rawStatus === 'IN_TRANSIT' && can('pickups.receive');
                    const unitFactor = getUnitToKgFactor(l);
                    const orderedKg = Number(l.orderedWeightKg || 0);
                    const displayActualKg = act.actualWeightKg !== undefined && act.actualWeightKg !== ''
                      ? Number(act.actualWeightKg)
                      : (act.actualQuantity !== undefined && act.actualQuantity !== '' ? Number(act.actualQuantity) * unitFactor : null);
                    const liveVarianceKg = editableActual && displayActualKg !== null && Number.isFinite(displayActualKg)
                      ? displayActualKg - orderedKg
                      : l.varianceKg;

                    const updateLineActual = (lineId, patch) => {
                      setDeliverForm((prev) => {
                        const nextLineActuals = {
                          ...prev.lineActuals,
                          [lineId]: { ...(prev.lineActuals?.[lineId] || {}), ...patch },
                        };
                        const totalActualKg = (existing?.lines || []).reduce((sum, row) => {
                          const entry = nextLineActuals[row.id] || {};
                          if (entry.actualWeightKg !== undefined && entry.actualWeightKg !== '') {
                            return sum + (Number(entry.actualWeightKg) || 0);
                          }
                          if (entry.actualQuantity !== undefined && entry.actualQuantity !== '') {
                            return sum + (Number(entry.actualQuantity) || 0) * getUnitToKgFactor(row);
                          }
                          return sum;
                        }, 0);
                        const tareNum = Number(prev.tareWeightKg || 0);
                        const nextGross = totalActualKg > 0 ? (totalActualKg + (Number.isFinite(tareNum) ? tareNum : 0)).toFixed(3) : prev.grossWeightKg;
                        return {
                          ...prev,
                          lineActuals: nextLineActuals,
                          grossWeightKg: nextGross,
                        };
                      });
                    };

                    return (
                      <tr key={l.id}>
                        <td className="p-2 font-medium">{l.productName}</td>
                        <td className="p-2 text-right tabular-nums-slashed">{l.orderedQuantity} {l.unit}</td>
                        <td className="p-2 text-right tabular-nums-slashed">{orderedKg.toFixed(3)}</td>
                        <td className="p-2 text-right">
                          {editableActual ? (
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={act.actualQuantity ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const kg = raw === '' ? '' : (Number(raw) * unitFactor).toFixed(3);
                                updateLineActual(l.id, { actualQuantity: raw, actualWeightKg: kg });
                              }}
                              className="h-7 w-24 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                            />
                          ) : (
                            <span>{l.actualQuantity !== null ? `${l.actualQuantity} ${l.unit}` : '—'}</span>
                          )}
                        </td>
                        <td className="p-2 text-right tabular-nums-slashed">
                          {editableActual ? (
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={
                                act.actualWeightKg !== undefined
                                  ? act.actualWeightKg
                                  : (act.actualQuantity !== undefined && act.actualQuantity !== '' ? (Number(act.actualQuantity) * unitFactor).toFixed(3) : '')
                              }
                              onChange={(e) => {
                                const rawKg = e.target.value;
                                const qty = rawKg === '' ? '' : (Number(rawKg) / unitFactor).toFixed(3);
                                updateLineActual(l.id, { actualWeightKg: rawKg, actualQuantity: qty });
                              }}
                              className="h-7 w-28 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                            />
                          ) : (
                            <span>{l.actualWeightKg !== null ? Number(l.actualWeightKg).toFixed(3) : '—'}</span>
                          )}
                        </td>
                        <td className={`p-2 text-right tabular-nums-slashed font-medium ${(liveVarianceKg || 0) < 0 ? 'text-danger' : 'text-success'}`}>
                          {liveVarianceKg !== null && liveVarianceKg !== undefined ? `${liveVarianceKg > 0 ? '+' : ''}${Number(liveVarianceKg).toFixed(3)}` : '—'}
                        </td>
                        <td className="p-2">
                          {editableActual ? (
                            <input
                              type="text"
                              value={act.varianceReason || ''}
                              onChange={(e) =>
                                setDeliverForm((prev) => ({
                                  ...prev,
                                  lineActuals: {
                                    ...prev.lineActuals,
                                    [l.id]: { ...(prev.lineActuals?.[l.id] || {}), varianceReason: e.target.value },
                                  },
                                }))
                              }
                              placeholder="Shortage/moisture note..."
                              className="h-7 w-full rounded border border-border bg-surface px-2 text-xs"
                            />
                          ) : (
                            <span>{l.varianceReason || '—'}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {(() => {
            const liveActualTotalKg = (existing?.lines || []).reduce((sum, row) => {
              const entry = deliverForm.lineActuals?.[row.id] || {};
              if (rawStatus === 'IN_TRANSIT' && can('pickups.receive')) {
                if (entry.actualWeightKg !== undefined && entry.actualWeightKg !== '') {
                  return sum + (Number(entry.actualWeightKg) || 0);
                }
                if (entry.actualQuantity !== undefined && entry.actualQuantity !== '') {
                  return sum + (Number(entry.actualQuantity) || 0) * getUnitToKgFactor(row);
                }
                return sum;
              }
              return sum + (row.actualWeightKg !== null && row.actualWeightKg !== undefined ? Number(row.actualWeightKg) : 0);
            }, 0);
            const hasActual = rawStatus === 'DELIVERED' || liveActualTotalKg > 0;
            const totalVarianceKg = hasActual ? liveActualTotalKg - orderedWeightKg : null;
            const totalVariancePct = hasActual && orderedWeightKg > 0
              ? ((liveActualTotalKg - orderedWeightKg) / orderedWeightKg) * 100
              : null;

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
                <Input label="Ordered Total (KG)" disabled value={orderedWeightKg.toFixed(3)} className="tabular-nums-slashed" />
                {!isNew && (
                  <>
                    <Input
                      label="Delivery Date"
                      type="date"
                      disabled={rawStatus !== 'IN_TRANSIT'}
                      value={deliverForm.deliveryDate}
                      onChange={(e) => setDeliverForm({ ...deliverForm, deliveryDate: e.target.value })}
                    />
                    <Input
                      label="Actual Received (KG)"
                      disabled
                      value={hasActual ? liveActualTotalKg.toFixed(3) : '—'}
                      className="tabular-nums-slashed font-semibold"
                    />
                    <Input
                      label="Variance (KG)"
                      disabled
                      value={totalVarianceKg !== null ? `${totalVarianceKg > 0 ? '+' : ''}${totalVarianceKg.toFixed(3)}` : '—'}
                      className={`tabular-nums-slashed font-semibold ${totalVarianceKg !== null && totalVarianceKg < 0 ? 'text-danger' : totalVarianceKg !== null && totalVarianceKg > 0 ? 'text-success' : ''}`}
                    />
                    <Input
                      label="Variance (%)"
                      disabled
                      value={totalVariancePct !== null ? `${totalVariancePct > 0 ? '+' : ''}${totalVariancePct.toFixed(2)}%` : '—'}
                      className={`tabular-nums-slashed font-semibold ${totalVariancePct !== null && totalVariancePct < 0 ? 'text-danger' : totalVariancePct !== null && totalVariancePct > 0 ? 'text-success' : ''}`}
                    />
                  </>
                )}
              </div>
            );
          })()}

          {!isNew && (
            <div className="space-y-3">
              {!isCancelled && canAny(['pickups.update', 'pickups.edit', 'pickups.receive']) && (
                <FileUploader
                  label="Upload Weighbridge Slip / Delivery Challan (PDF, JPG, PNG)"
                  multiple={false}
                  allowCamera
                  uploadToServer={false}
                  files={[]}
                  onChange={handleAttachmentUpload}
                />
              )}
              <AttachmentViewer
                attachments={existing?.attachments || []}
                emptyText="No weighbridge slips attached."
                customGetUrl={async (att) => (await fileService.getFileSignedUrl(att.id)).absoluteUrl}
                onDelete={
                  !isCancelled && canAny(['pickups.update', 'pickups.edit', 'pickups.receive'])
                    ? async (att) => {
                        await dispatch(deletePickupAttachmentThunk({ pickupId: existing.id, attachmentId: att.id })).unwrap();
                      }
                    : undefined
                }
              />
            </div>
          )}
        </Card>

        {!isNew && existing?.statusHistory?.length > 0 && (
          <Card title="4. Status Timeline" className="lg:col-span-2">
            <div className="space-y-2 text-xs">
              {existing.statusHistory.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2">
                  <div>
                    <Badge status={h.toStatus} className="mr-2" />
                    <span className="font-medium">{h.note || `${h.fromStatus || 'NEW'} -> ${h.toStatus}`}</span>
                  </div>
                  <span className="text-muted">
                    {h.changedBy?.name || 'System'} • {formatDateTime(h.changedAt)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={deliverConfirm}
        onClose={() => setDeliverConfirm(false)}
        onConfirm={handleConfirmDelivery}
        loading={saving}
        title="Confirm Delivery & Stock Receipt"
        message={`Mark ${existing?.pickupNumber} as Delivered? Stock in ${existing?.warehouseName || 'Godown'} will increase atomically by the line actual weights.`}
        confirmLabel="Confirm Delivery"
      />

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={async (reason) => {
          setSaving(true);
          try {
            await dispatch(cancelPickupThunk({ id: existing.id, reason })).unwrap();
            setCancelOpen(false);
          } finally {
            setSaving(false);
          }
        }}
        loading={saving}
        title="Cancel Active Pickup"
        message={`Cancel ${existing?.pickupNumber}? Remaining quantity on the purchase will become available for scheduling again.`}
        confirmLabel="Cancel Pickup"
        confirmVariant="danger"
        requireReason
      />

      <Modal open={correctOpen} onClose={() => setCorrectOpen(false)} title="Owner Receipt Correction" size="lg">
        <div className="space-y-3 text-xs">
          <p className="text-muted">
            Appends a new <code>PICKUP_RECEIPT</code> and reverses prior receipt movement(s) inside one transaction. Fails if stock was already dispatched.
          </p>
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full text-xs">
              <thead className="bg-surface-alt border-b border-border">
                <tr>
                  <th className="p-2 text-left">Variety</th>
                  <th className="p-2 text-right">Previous Qty</th>
                  <th className="p-2 text-right">Corrected Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {(existing?.lines || []).map((l) => {
                  const act = deliverForm.lineActuals?.[l.id] || {};
                  return (
                    <tr key={l.id}>
                      <td className="p-2 font-medium">{l.productName}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{l.actualQuantity} {l.unit}</td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          value={act.actualQuantity ?? ''}
                          onChange={(e) =>
                            setDeliverForm((prev) => ({
                              ...prev,
                              lineActuals: {
                                ...prev.lineActuals,
                                [l.id]: { ...(prev.lineActuals?.[l.id] || {}), actualQuantity: e.target.value },
                              },
                            }))
                          }
                          className="h-7 w-28 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Input label="Correction Reason" required value={correctReason} onChange={(e) => setCorrectReason(e.target.value)} placeholder="Explain weighbridge typo or audit adjustment..." />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCorrectOpen(false)}>Close</Button>
            <Button loading={saving} onClick={handleCorrectReceipt}>Apply Correction</Button>
          </div>
        </div>
      </Modal>
    </form>
  );
}
