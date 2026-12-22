import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import {
  LuArrowLeft,
  LuCircleCheck,
  LuCircleX,
  LuRefreshCw,
  LuDownload,
  LuFileSpreadsheet,
  LuSlidersHorizontal,
  LuLink,
  LuPencil,
  LuBan,
  LuCheck,
  LuRotateCcw,
} from 'react-icons/lu';
import {
  vendorsSelectors,
  productsSelectors,
  fetchPartiesThunk,
  fetchProductsThunk,
} from '@/store/slices/mastersSlice';
import { fetchApprovalPoliciesThunk } from '@/store/thunks/approvalThunks';
import {
  fetchImportLimitsThunk,
  fetchImportFileByIdThunk,
  fetchImportFileGroupsThunk,
  fetchImportGroupByIdThunk,
  editImportRowThunk,
  matchImportRowEntityThunk,
  skipImportGroupThunk,
  unskipImportGroupThunk,
  rejectImportGroupThunk,
  revalidateImportGroupThunk,
  approveImportGroupThunk,
  bulkApproveImportFileThunk,
  reprocessImportFileThunk,
  downloadImportFileOriginalThunk,
  downloadImportFileErrorReportThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import { formatINR, toPaise } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Tabs from '@/components/ui/Tabs';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function ImportReviewPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { canAny, isOwner } = usePermission();

  const file = useSelector((state) => state.purchaseImports.selectedFile);
  const groups = useSelector((state) => state.purchaseImports.groups);
  const importLimits = useSelector((state) => state.purchaseImports.limits);
  const loading = useSelector((state) => state.purchaseImports.loading);
  const actionLoading = useSelector((state) => state.purchaseImports.actionLoading);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const approvalPolicies = useSelector((state) => state.approvals.policies);

  const superAdminCanSelfApprove = Boolean(isOwner && importLimits?.superAdminOnlyMode);
  const requireDifferentApprover = Boolean(importLimits?.requireDifferentApprover);
  const isSelfUploader = Boolean(
    requireDifferentApprover &&
      !superAdminCanSelfApprove &&
      currentUser?.id &&
      file?.uploadedById &&
      currentUser.id === file.uploadedById
  );

  const purchasePolicies = useMemo(
    () =>
      (approvalPolicies || [])
        .filter((p) => p.entityType === 'PURCHASE' && p.isActive !== false)
        .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0)),
    [approvalPolicies]
  );

  const resolvePurchaseTier = (amountVal) => {
    const amt = Number(amountVal || 0);
    if (!Number.isFinite(amt)) return null;
    const match = purchasePolicies.find((p) => {
      const min = Number(p.minAmount || 0);
      const max = p.maxAmount === null || p.maxAmount === undefined || p.maxAmount === '' ? Infinity : Number(p.maxAmount);
      return amt >= min && amt <= max;
    });
    if (!match) return null;
    const roleLabels = {
      OW: 'Owner / Super Admin',
      AC: 'Accountant',
      PM: 'Purchase Manager',
      PE: 'Purchase Executive',
      SM: 'Store Manager',
      SE: 'Sales Executive',
    };
    const steps = (match.levels || [])
      .map((l) => l.approverRole?.name || roleLabels[l.approverRole?.code || l.approverRoleCode] || l.approverRoleCode)
      .filter(Boolean);
    return {
      name: match.name,
      chainText: match.autoApprove || steps.length === 0 ? 'Auto-Approved' : steps.join(' → '),
    };
  };

  const [statusTab, setStatusTab] = useState('ALL');
  const [editRowModal, setEditRowModal] = useState(null); // row object
  const [editForm, setEditForm] = useState({});
  const [matchModal, setMatchModal] = useState(null); // row object
  const [matchForm, setMatchForm] = useState({ vendorId: '', productId: '', remember: true });
  const [rejectGroupTarget, setRejectGroupTarget] = useState(null);
  const [approveOptionsDialog, setApproveOptionsDialog] = useState(null); // { mode: 'group'|'bulk', groupId, payload, message }
  const [bulkVendorId, setBulkVendorId] = useState('');
  const [bulkVendorBusy, setBulkVendorBusy] = useState(false);
  const pollRef = useRef(null);

  const loadAll = () => {
    if (!id) return;
    dispatch(fetchImportFileByIdThunk(id));
    dispatch(fetchImportFileGroupsThunk({ id, params: { pageSize: 100 } }));
  };

  useEffect(() => {
    dispatch(fetchImportLimitsThunk());
    dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
    dispatch(fetchProductsThunk({ isActive: 'true', pageSize: 100 }));
    dispatch(fetchApprovalPoliciesThunk({ entityType: 'PURCHASE' }));
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, id]);

  const prevRawStatusRef = useRef(null);
  useEffect(() => {
    if (!file) return undefined;
    const prev = prevRawStatusRef.current;
    prevRawStatusRef.current = file.rawStatus;

    // Fetch groups once when a background job finishes transitioning out of active processing
    if (
      ['UPLOADED', 'QUEUED', 'PROCESSING'].includes(prev) &&
      !['UPLOADED', 'QUEUED', 'PROCESSING'].includes(file.rawStatus)
    ) {
      dispatch(fetchImportFileGroupsThunk({ id, params: { pageSize: 100 } }));
      return undefined;
    }

    if (['UPLOADED', 'QUEUED', 'PROCESSING'].includes(file.rawStatus)) {
      let attempts = 0;
      const maxAttempts = 20; // Cap polling at ~60s so browser never loops infinitely if a job stalls
      pollRef.current = setInterval(() => {
        attempts += 1;
        if (attempts > maxAttempts) {
          clearInterval(pollRef.current);
          return;
        }
        // Poll only the file status endpoint (1 request instead of 2); groups refresh once when finished
        dispatch(fetchImportFileByIdThunk(id));
      }, 3000);
      return () => clearInterval(pollRef.current);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.rawStatus, id]);

  const filteredGroups = useMemo(() => {
    if (statusTab === 'ALL') return groups;
    return groups.filter((g) => g.rawStatus === statusTab);
  }, [groups, statusTab]);

  const counts = useMemo(() => {
    const map = { VALID: 0, WARNING: 0, ERROR: 0, SKIPPED: 0, REJECTED: 0, IMPORTED: 0 };
    groups.forEach((g) => {
      if (map[g.rawStatus] !== undefined) map[g.rawStatus] += 1;
    });
    return map;
  }, [groups]);

  const unmatchedVendorRows = useMemo(() => {
    const out = [];
    groups.forEach((g) => {
      if (g.rawStatus === 'IMPORTED' || g.rawStatus === 'REJECTED') return;
      (g.rows || []).forEach((r) => {
        if (!r.mappedData?.vendorId) {
          out.push(r);
        }
      });
    });
    return out;
  }, [groups]);

  const handleApplyVendorToAll = async () => {
    const targetVendorId = bulkVendorId || file?.vendorId || '';
    if (!targetVendorId || unmatchedVendorRows.length === 0) return;
    setBulkVendorBusy(true);
    try {
      for (const r of unmatchedVendorRows) {
        await dispatch(
          matchImportRowEntityThunk({
            rowId: r.id,
            payload: { vendorId: targetVendorId, remember: false },
          })
        ).unwrap();
      }
      dispatch(
        pushToast({
          type: 'success',
          message: `Applied vendor to ${unmatchedVendorRows.length} row(s) and revalidated.`,
        })
      );
      loadAll();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to apply vendor.' }));
    } finally {
      setBulkVendorBusy(false);
    }
  };

  const fileFallbackVendor = useMemo(
    () => file?.vendor || vendors.find((v) => v.id === file?.vendorId) || null,
    [file?.vendor, file?.vendorId, vendors]
  );

  const openEditRow = (row) => {
    const m = row.mappedData || {};
    setEditRowModal(row);
    setEditForm({
      version: row.version,
      vendorName: m.vendorName || m.vendorNameRaw || fileFallbackVendor?.name || '',
      billNumber: m.billNumber || '',
      purchaseDate: m.purchaseDate || '',
      productName: m.productName || '',
      unit: m.unit || 'QUINTAL',
      quantity: m.quantity ?? '',
      rate: m.rate ?? '',
      loading: m.loading ?? '0',
      transportation: m.transportation ?? '0',
      labour: m.labour ?? '0',
      commission: m.commission ?? '0',
      otherExpenses: m.otherExpenses ?? '0',
      remarks: m.remarks || '',
    });
  };

  const handleSaveRowEdit = async (e) => {
    e.preventDefault();
    if (!editRowModal) return;
    try {
      await dispatch(
        editImportRowThunk({
          rowId: editRowModal.id,
          payload: editForm,
        })
      ).unwrap();
      setEditRowModal(null);
      loadAll();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to update row.' }));
    }
  };

  const openMatchRow = (row) => {
    const m = row.mappedData || {};
    setMatchModal(row);
    setMatchForm({
      vendorId: m.vendorId || file?.vendorId || '',
      productId: m.productId || '',
      remember: true,
    });
  };

  const handleSaveMatch = async (e) => {
    e.preventDefault();
    if (!matchModal) return;
    try {
      await dispatch(
        matchImportRowEntityThunk({
          rowId: matchModal.id,
          payload: {
            ...(matchForm.vendorId ? { vendorId: matchForm.vendorId } : {}),
            ...(matchForm.productId ? { productId: matchForm.productId } : {}),
            remember: Boolean(matchForm.remember),
          },
        })
      ).unwrap();
      setMatchModal(null);
      loadAll();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to match entity.' }));
    }
  };

  const handleApproveGroup = async (groupId, opts = {}) => {
    try {
      await dispatch(approveImportGroupThunk({ groupId, payload: opts })).unwrap();
      setApproveOptionsDialog(null);
      loadAll();
    } catch (err) {
      if (err?.status === 409 || err?.status === 422 || err?.code === 'DUPLICATE_PURCHASE' || err?.code === 'WARNINGS_UNACKNOWLEDGED') {
        setApproveOptionsDialog({
          mode: 'group',
          groupId,
          payload: { acknowledgeWarnings: true, useCalculated: true, confirmDuplicate: true },
          message: `${err?.message || 'Group has warnings, calculation diff, or potential duplicate.'} Confirm approval using server calculations?`,
        });
        return;
      }
      dispatch(pushToast({ type: 'error', message: err?.message || 'Approval failed.' }));
    }
  };

  const handleBulkApprove = async (opts = { includeWarnings: false }) => {
    try {
      await dispatch(bulkApproveImportFileThunk({ id, payload: opts })).unwrap();
      setApproveOptionsDialog(null);
      loadAll();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Bulk approval failed.' }));
    }
  };

  return (
    <div>
      <PageHeader
        title={`Review Staging — ${file?.fileName || 'Excel Import'}`}
        subtitle={`Progress: ${file?.progressPercent ?? 100}% • ${groups.length} staged purchase group(s)`}
        badge={file?.status ? <Badge status={file.status} /> : null}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/purchase-imports')}>
              History
            </Button>
            {canAny(['imports.edit', 'imports.purchases.review']) && (
              <>
                <Button variant="outline" size="sm" icon={LuSlidersHorizontal} onClick={() => navigate(`/purchase-imports/${id}/mapping`)}>
                  Column Mapping
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  icon={LuRefreshCw}
                  loading={loading}
                  onClick={async () => {
                    await dispatch(reprocessImportFileThunk({ id })).unwrap();
                    loadAll();
                  }}
                >
                  Reprocess
                </Button>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              icon={LuDownload}
              onClick={async () => {
                const res = await dispatch(downloadImportFileOriginalThunk(id)).unwrap();
                if (res?.url) window.open(res.url, '_blank', 'noopener,noreferrer');
              }}
            >
              Original File
            </Button>
            {(file?.errorRows || 0) > 0 && (
              <Button
                variant="outline"
                size="sm"
                icon={LuFileSpreadsheet}
                onClick={() => dispatch(downloadImportFileErrorReportThunk({ id, filename: `errors_${file?.fileName || 'import'}.xlsx` }))}
              >
                Error Report
              </Button>
            )}
            {canAny(['imports.approve', 'imports.purchases.approve']) && counts.VALID + counts.WARNING > 0 && (
              <Button
                size="sm"
                icon={LuCircleCheck}
                loading={actionLoading}
                disabled={isSelfUploader}
                title={isSelfUploader ? 'A different approver than the uploader is required' : undefined}
                onClick={() =>
                  setApproveOptionsDialog({
                    mode: 'bulk',
                    payload: { includeWarnings: true, acknowledgeWarnings: true, useCalculated: true, confirmDuplicate: false },
                    message: `Approve all ready groups (${counts.VALID} valid, ${counts.WARNING} warning) into real purchases?`,
                  })
                }
              >
                {isSelfUploader ? 'Awaiting Other Approver' : 'Approve All Ready'}
              </Button>
            )}
          </div>
        }
      />

      {file && (
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 mb-4 text-xs">
          <div className="rounded-lg border border-border bg-surface p-2.5"><span className="text-muted block">Total Rows</span><span className="text-base font-bold tabular-nums-slashed">{file.totalRows ?? 0}</span></div>
          <div className="rounded-lg border border-border bg-surface p-2.5"><span className="text-muted block">Valid</span><span className="text-base font-bold text-success tabular-nums-slashed">{file.validRows ?? 0}</span></div>
          <div className="rounded-lg border border-border bg-surface p-2.5"><span className="text-muted block">Warnings</span><span className="text-base font-bold text-warning tabular-nums-slashed">{file.warningRows ?? 0}</span></div>
          <div className="rounded-lg border border-border bg-surface p-2.5"><span className="text-muted block">Errors</span><span className="text-base font-bold text-danger tabular-nums-slashed">{file.errorRows ?? 0}</span></div>
          <div className="rounded-lg border border-border bg-surface p-2.5"><span className="text-muted block">Duplicates</span><span className="text-base font-bold tabular-nums-slashed">{file.duplicateRows ?? 0}</span></div>
          <div className="rounded-lg border border-border bg-surface p-2.5"><span className="text-muted block">Imported</span><span className="text-base font-bold text-accent tabular-nums-slashed">{file.importedRows ?? 0}</span></div>
        </div>
      )}

      {isSelfUploader && counts.VALID + counts.WARNING > 0 && (
        <div className="mb-4 rounded-xl border border-blue/30 bg-blue/10 px-4 py-3 text-xs text-main space-y-1">
          <p className="font-bold">
            Different Approver Required (Maker-Checker Rule)
          </p>
          <p className="text-muted">
            You uploaded this file ({file?.uploadedBy?.name || currentUser?.name}). Import settings require a{' '}
            <strong className="text-main">different user with approval permission</strong> (such as the Owner or another Purchase Manager) to approve these staged purchases. Once created, each purchase follows its approval tier shown below.
          </p>
        </div>
      )}

      {unmatchedVendorRows.length > 0 && canAny(['imports.edit', 'imports.purchases.review']) && (
        <div className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-3.5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-bold text-main">
              {unmatchedVendorRows.length} row(s) are missing a Vendor Name
            </p>
            <p className="text-[11px] text-muted">
              If your Excel sheet has no Vendor column, choose the vendor here and apply it to all unmatched rows in one click.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2 shrink-0">
            <div className="w-64">
              <Select
                size="sm"
                placeholder="Select Vendor..."
                value={bulkVendorId || file?.vendorId || ''}
                onChange={(e) => setBulkVendorId(e.target.value)}
                options={vendors.map((v) => ({ value: v.id, label: `${v.name} (${v.code})` }))}
              />
            </div>
            <Button
              size="sm"
              loading={bulkVendorBusy}
              disabled={!(bulkVendorId || file?.vendorId)}
              onClick={handleApplyVendorToAll}
            >
              Apply Vendor to All Rows
            </Button>
          </div>
        </div>
      )}

      <Tabs
        className="mb-4"
        activeTab={statusTab}
        onChange={setStatusTab}
        tabs={[
          { key: 'ALL', label: 'All Groups', count: groups.length },
          { key: 'VALID', label: 'Valid', count: counts.VALID },
          { key: 'WARNING', label: 'Warnings', count: counts.WARNING },
          { key: 'ERROR', label: 'Errors', count: counts.ERROR },
          { key: 'SKIPPED', label: 'Skipped', count: counts.SKIPPED },
          { key: 'REJECTED', label: 'Rejected', count: counts.REJECTED },
          { key: 'IMPORTED', label: 'Imported', count: counts.IMPORTED },
        ]}
      />

      <div className="space-y-4">
        {filteredGroups.map((g) => {
          const tier = resolvePurchaseTier(g.netPayable);
          return (
          <Card
            key={g.id}
            title={`${g.vendor?.name || g.vendorNameRaw || fileFallbackVendor?.name || 'Unmatched Vendor'} — ${g.billNumber || g.groupKey}`}
            subtitle={`Sheet: ${g.sheetName} • Date: ${g.purchaseDate || '—'} • Net Payable: ${formatINR(toPaise(g.netPayable))}${tier ? ` • ${tier.name}` : ''}`}
            action={
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge status={g.status} />
                {g.purchase?.voucherNumber && (
                  <Button size="xs" variant="outline" onClick={() => navigate(`/purchases/${g.purchase.id}`)}>
                    {g.purchase.voucherNumber}
                  </Button>
                )}
                {g.rawStatus !== 'IMPORTED' && g.rawStatus !== 'REJECTED' && canAny(['imports.edit', 'imports.purchases.review']) && (
                  <>
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={LuRefreshCw}
                      onClick={async () => {
                        await dispatch(revalidateImportGroupThunk(g.id)).unwrap();
                        loadAll();
                      }}
                    >
                      Revalidate
                    </Button>
                    {g.rawStatus === 'SKIPPED' ? (
                      <Button
                        size="xs"
                        variant="outline"
                        icon={LuRotateCcw}
                        onClick={async () => {
                          await dispatch(unskipImportGroupThunk(g.id)).unwrap();
                          loadAll();
                        }}
                      >
                        Unskip
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="outline"
                        icon={LuBan}
                        onClick={async () => {
                          await dispatch(skipImportGroupThunk(g.id)).unwrap();
                          loadAll();
                        }}
                      >
                        Skip
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="danger"
                      icon={LuCircleX}
                      onClick={() => setRejectGroupTarget(g)}
                    >
                      Reject
                    </Button>
                  </>
                )}
                {(g.rawStatus === 'VALID' || g.rawStatus === 'WARNING') &&
                  canAny(['imports.approve', 'imports.purchases.approve']) && (
                    <Button
                      size="xs"
                      icon={LuCheck}
                      disabled={isSelfUploader}
                      title={isSelfUploader ? 'Another approver (different from uploader) must approve this purchase' : undefined}
                      onClick={() => handleApproveGroup(g.id)}
                    >
                      {isSelfUploader ? 'Needs Other Approver' : 'Approve Purchase'}
                    </Button>
                  )}
              </div>
            }
          >
            {tier && (
              <div className="mb-3 rounded-lg border border-border bg-surface-alt/55 px-3 py-2 text-[11px] flex flex-wrap items-center gap-2">
                <span className="font-bold text-main">Approval Tier:</span>
                <span className="text-muted">{tier.name}</span>
                <span className="text-accent font-semibold">• Who approves: {tier.chainText}</span>
              </div>
            )}
            {g.issues?.length > 0 && (
              <div className="mb-3 space-y-1">
                {g.issues.map((iss, idx) => (
                  <p key={idx} className={`text-xs ${iss.severity === 'ERROR' ? 'text-danger' : 'text-warning'}`}>
                    [{iss.severity}] {iss.message}
                  </p>
                ))}
              </div>
            )}

            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Row #</th>
                    <th className="p-2 text-left">Vendor</th>
                    <th className="p-2 text-left">Product / Variety</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Amount</th>
                    <th className="p-2 text-left">Status &amp; Issues</th>
                    <th className="p-2 text-right">Fix</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(g.rows || []).map((row) => {
                    const m = row.mappedData || {};
                    return (
                      <tr key={row.id}>
                        <td className="p-2 tabular-nums-slashed">#{row.rowNumber}</td>
                        <td className="p-2">{m.vendorName || '—'}</td>
                        <td className="p-2 font-medium">{m.productName || '—'}</td>
                        <td className="p-2 text-right tabular-nums-slashed">{m.quantity ?? '—'} {m.unit || ''}</td>
                        <td className="p-2 text-right tabular-nums-slashed">{m.rate ?? '—'}</td>
                        <td className="p-2 text-right font-bold tabular-nums-slashed">{m.amount ?? '—'}</td>
                        <td className="p-2">
                          <Badge status={row.status} className="mb-1" />
                          {(row.issues || []).map((ri, i) => (
                            <p key={i} className={`text-[11px] ${ri.severity === 'ERROR' ? 'text-danger' : 'text-warning'}`}>
                              {ri.message}
                            </p>
                          ))}
                        </td>
                        <td className="p-2 text-right whitespace-nowrap">
                          {g.rawStatus !== 'IMPORTED' && canAny(['imports.edit', 'imports.purchases.review']) && (
                            <div className="inline-flex gap-1">
                              <Button size="xs" variant="ghost" icon={LuPencil} onClick={() => openEditRow(row)} title="Edit Row" />
                              <Button size="xs" variant="ghost" icon={LuLink} onClick={() => openMatchRow(row)} title="Match Vendor / Product" />
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => dispatch(fetchImportGroupByIdThunk(g.id))}
                                title="Refresh Group"
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          );
        })}

        {!filteredGroups.length && (
          <Card>
            <p className="text-xs text-muted py-6 text-center">No staged purchase groups match this filter.</p>
          </Card>
        )}
      </div>

      <Modal open={Boolean(editRowModal)} onClose={() => setEditRowModal(null)} title={`Edit Row #${editRowModal?.rowNumber || ''}`} size="lg">
        <form onSubmit={handleSaveRowEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Vendor Name" value={editForm.vendorName || ''} onChange={(e) => setEditForm({ ...editForm, vendorName: e.target.value })} />
            <Input label="Bill Number" value={editForm.billNumber || ''} onChange={(e) => setEditForm({ ...editForm, billNumber: e.target.value })} />
            <Input label="Date (YYYY-MM-DD)" value={editForm.purchaseDate || ''} onChange={(e) => setEditForm({ ...editForm, purchaseDate: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input label="Product Name" value={editForm.productName || ''} onChange={(e) => setEditForm({ ...editForm, productName: e.target.value })} />
            <Select
              label="Unit"
              value={editForm.unit || 'QUINTAL'}
              onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })}
              options={[
                { value: 'KG', label: 'KG' },
                { value: 'QUINTAL', label: 'Quintal' },
                { value: 'TON', label: 'Ton' },
                { value: 'BAG', label: 'Bag' },
              ]}
            />
            <Input label="Quantity" type="number" step="0.001" value={editForm.quantity ?? ''} onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} />
            <Input label="Rate (₹)" type="number" step="0.01" value={editForm.rate ?? ''} onChange={(e) => setEditForm({ ...editForm, rate: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Input label="Loading" type="number" step="0.01" value={editForm.loading ?? '0'} onChange={(e) => setEditForm({ ...editForm, loading: e.target.value })} />
            <Input label="Transport" type="number" step="0.01" value={editForm.transportation ?? '0'} onChange={(e) => setEditForm({ ...editForm, transportation: e.target.value })} />
            <Input label="Labour" type="number" step="0.01" value={editForm.labour ?? '0'} onChange={(e) => setEditForm({ ...editForm, labour: e.target.value })} />
            <Input label="Commission" type="number" step="0.01" value={editForm.commission ?? '0'} onChange={(e) => setEditForm({ ...editForm, commission: e.target.value })} />
            <Input label="Other" type="number" step="0.01" value={editForm.otherExpenses ?? '0'} onChange={(e) => setEditForm({ ...editForm, otherExpenses: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditRowModal(null)}>Cancel</Button>
            <Button type="submit">Save &amp; Revalidate</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(matchModal)} onClose={() => setMatchModal(null)} title={`Match Master Records — Row #${matchModal?.rowNumber || ''}`} size="md">
        <form onSubmit={handleSaveMatch} className="space-y-3">
          <Select
            label="Matched Vendor"
            placeholder="— Keep current —"
            value={matchForm.vendorId}
            onChange={(e) => setMatchForm({ ...matchForm, vendorId: e.target.value })}
            options={vendors.map((v) => ({ value: v.id, label: `${v.name} (${v.code})` }))}
          />
          <Select
            label="Matched Product / Variety"
            placeholder="— Keep current —"
            value={matchForm.productId}
            onChange={(e) => setMatchForm({ ...matchForm, productId: e.target.value })}
            options={products.map((p) => ({ value: p.id, label: `${p.name} (${p.category})` }))}
          />
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={matchForm.remember}
              onChange={(e) => setMatchForm({ ...matchForm, remember: e.target.checked })}
              className="h-4 w-4 accent-truffle"
            />
            <span>Remember as an alias for future Excel imports</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMatchModal(null)}>Cancel</Button>
            <Button type="submit">Apply Match</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(rejectGroupTarget)}
        onClose={() => setRejectGroupTarget(null)}
        onConfirm={async (reason) => {
          await dispatch(rejectImportGroupThunk({ groupId: rejectGroupTarget.id, reason })).unwrap();
          setRejectGroupTarget(null);
          loadAll();
        }}
        title="Reject Staged Group"
        message={`Reject "${rejectGroupTarget?.vendorNameRaw || rejectGroupTarget?.groupKey || ''}"?`}
        confirmLabel="Reject Group"
        confirmVariant="danger"
        requireReason
      />

      <ConfirmDialog
        open={Boolean(approveOptionsDialog)}
        onClose={() => setApproveOptionsDialog(null)}
        onConfirm={() => {
          if (approveOptionsDialog.mode === 'bulk') {
            handleBulkApprove(approveOptionsDialog.payload);
          } else {
            handleApproveGroup(approveOptionsDialog.groupId, approveOptionsDialog.payload);
          }
        }}
        loading={actionLoading}
        title="Confirm Import Approval"
        message={approveOptionsDialog?.message || ''}
        confirmLabel="Approve &amp; Create Purchase"
        confirmVariant="primary"
      />
    </div>
  );
}
