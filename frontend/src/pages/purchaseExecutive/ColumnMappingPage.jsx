import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowLeft, LuArrowRight, LuRefreshCw, LuPlus, LuPencil, LuCheck, LuRotateCcw } from 'react-icons/lu';
import { vendorsSelectors, fetchPartiesThunk } from '@/store/slices/mastersSlice';
import {
  fetchImportFileByIdThunk,
  fetchImportFilePreviewThunk,
  fetchImportFileGroupsThunk,
  editImportRowThunk,
  applyImportFileMappingThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';
import ModalLoader from '@/components/ui/ModalLoader';
import Drawer from '@/components/ui/Drawer';

const FIELD_LABELS = {
  vendorName: 'Vendor / Party Name',
  date: 'Purchase Date',
  billNumber: 'Bill / Invoice #',
  productName: 'Product / Variety *',
  category: 'Category',
  quantity: 'Quantity',
  unit: 'Unit',
  weight: 'Weight (KG)',
  rate: 'Rate (₹)',
  rateUnit: 'Rate Unit',
  amount: 'Goods Amount',
  loading: 'Loading Charges',
  transportation: 'Transportation',
  labour: 'Labour Charges',
  commission: 'Commission',
  otherExpenses: 'Other Expenses',
  netAmount: 'Net Payable',
  remarks: 'Remarks',
};

const EDIT_FIELD_MAP = {
  vendorName: 'vendorName',
  date: 'purchaseDate',
  billNumber: 'billNumber',
  productName: 'productName',
  quantity: 'quantity',
  unit: 'unit',
  rate: 'rate',
  rateUnit: 'rateUnit',
  amount: 'amount',
  loading: 'loading',
  transportation: 'transportation',
  labour: 'labour',
  commission: 'commission',
  otherExpenses: 'otherExpenses',
  netAmount: 'netAmount',
  remarks: 'remarks',
};

export default function ColumnMappingPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const file = useSelector((state) => state.purchaseImports.selectedFile);
  const preview = useSelector((state) => state.purchaseImports.filePreview);
  const groups = useSelector((state) => state.purchaseImports.groups);
  const previewLoading = useSelector((state) => state.purchaseImports.previewLoading);
  const actionLoading = useSelector((state) => state.purchaseImports.actionLoading);
  const vendors = useSelector(vendorsSelectors.selectAll);

  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState({});
  const [groupingMode, setGroupingMode] = useState('BY_VENDOR_DATE');
  const [dateFormat, setDateFormat] = useState('DMY');
  const [defaultVendorId, setDefaultVendorId] = useState('');
  const [defaultDate, setDefaultDate] = useState(TODAY_ISO);
  const [defaultUnit, setDefaultUnit] = useState('');
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');

  // Right-side drawers & manual table edits
  const [mappingDrawerOpen, setMappingDrawerOpen] = useState(false);
  const [focusedColIndex, setFocusedColIndex] = useState(null);
  const [editingRow, setEditingRow] = useState(null); // { sheetName, rowNumber, cells }
  const [rowDraftCells, setRowDraftCells] = useState([]);
  const [rowOverrides, setRowOverrides] = useState({}); // { [sheetName]: { [rowNumber]: cells[] } }
  const [savingRow, setSavingRow] = useState(false);

  const applySheetDefaults = (sheet, fallbackVendorId = '', fallbackDate = TODAY_ISO) => {
    if (!sheet) return;
    setSelectedSheetName(sheet.sheetName);
    const det = sheet.detection || {};
    setHeaderRow((det.headerRowIndex ?? 0) + 1);
    const nextMap = {};
    Object.entries(det.columnMapping || {}).forEach(([fieldKey, colIdx]) => {
      if (colIdx !== null && colIdx !== undefined) nextMap[fieldKey] = String(colIdx);
    });
    setMapping(nextMap);
    if (fallbackVendorId) setDefaultVendorId(fallbackVendorId);
    if (fallbackDate) setDefaultDate(fallbackDate);
  };

  useEffect(() => {
    if (!id) return;
    dispatch(fetchImportFileByIdThunk(id));
    dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
    dispatch(fetchImportFileGroupsThunk({ id, params: { pageSize: 100 } })).catch(() => {});
    dispatch(fetchImportFilePreviewThunk({ id }))
      .unwrap()
      .then((res) => {
        const first = res?.sheets?.[0];
        const uploadOpts = res?.file?.detectedHeaderInfo?.uploadOptions || {};
        if (first) {
          applySheetDefaults(
            first,
            res?.file?.vendorId || '',
            uploadOpts.defaultDate || TODAY_ISO
          );
        }
        if (uploadOpts.groupingMode) setGroupingMode(uploadOpts.groupingMode);
      })
      .catch(() => {});
  }, [dispatch, id]);

  const sheets = useMemo(() => preview?.sheets || [], [preview]);
  const activeSheet = useMemo(
    () => sheets.find((s) => s.sheetName === selectedSheetName) || sheets[0] || null,
    [sheets, selectedSheetName]
  );

  const headerCells = useMemo(() => {
    if (!activeSheet) return [];
    const row = activeSheet.previewRows?.find((r) => r.rowNumber === Number(headerRow));
    if (row?.cells?.length) return row.cells;
    return activeSheet.previewRows?.[0]?.cells || [];
  }, [activeSheet, headerRow]);

  const columnOptions = useMemo(
    () =>
      headerCells.map((text, idx) => ({
        value: String(idx),
        label: `Col ${idx + 1}: ${String(text || '(blank)')}`,
      })),
    [headerCells]
  );

  const colToFieldMap = useMemo(() => {
    const out = {};
    Object.entries(mapping).forEach(([fieldKey, colIdx]) => {
      if (colIdx !== '' && colIdx !== null && colIdx !== undefined) {
        out[String(colIdx)] = fieldKey;
      }
    });
    return out;
  }, [mapping]);

  const stagedRowLookup = useMemo(() => {
    const map = new Map();
    (groups || []).forEach((g) => {
      (g.rows || []).forEach((r) => {
        map.set(`${r.sheetName}::${r.rowNumber}`, r);
      });
    });
    return map;
  }, [groups]);

  const activePreviewRows = useMemo(() => {
    if (!activeSheet?.previewRows) return [];
    const sheetOverrides = rowOverrides[activeSheet.sheetName] || {};
    return activeSheet.previewRows.map((row) => {
      const ov = sheetOverrides[String(row.rowNumber)];
      return ov ? { ...row, cells: ov, isEdited: true } : { ...row, isEdited: false };
    });
  }, [activeSheet, rowOverrides]);

  const maxPreviewCols = useMemo(
    () =>
      Math.max(
        headerCells.length,
        ...activePreviewRows.map((r) => r.cells?.length || 0),
        0
      ),
    [headerCells, activePreviewRows]
  );

  const applySavedTemplate = (tplId) => {
    const tpl = (preview?.availableTemplates || []).find((t) => t.id === tplId);
    if (!tpl) return;
    if (tpl.headerRow) setHeaderRow(tpl.headerRow);
    if (tpl.groupingMode) setGroupingMode(tpl.groupingMode);
    const nextMap = {};
    Object.entries(tpl.columnMap || {}).forEach(([fieldKey, headerName]) => {
      const idx = headerCells.findIndex(
        (c) => String(c || '').trim().toLowerCase() === String(headerName || '').trim().toLowerCase()
      );
      if (idx >= 0) nextMap[fieldKey] = String(idx);
    });
    setMapping(nextMap);
    dispatch(pushToast({ type: 'info', message: `Loaded mapping from "${tpl.name}".` }));
  };

  const openRowEditDrawer = (row) => {
    if (!activeSheet) return;
    const width = Math.max(maxPreviewCols, row.cells?.length || 0);
    const padded = Array.from({ length: width }, (_, idx) => row.cells?.[idx] ?? '');
    setEditingRow({ sheetName: activeSheet.sheetName, rowNumber: row.rowNumber });
    setRowDraftCells(padded);
  };

  const handleSaveRowEdit = async (e) => {
    e.preventDefault();
    if (!editingRow) return;
    const { sheetName, rowNumber } = editingRow;

    setRowOverrides((prev) => ({
      ...prev,
      [sheetName]: {
        ...(prev[sheetName] || {}),
        [String(rowNumber)]: [...rowDraftCells],
      },
    }));

    const existingStaged = stagedRowLookup.get(`${sheetName}::${rowNumber}`);
    if (existingStaged?.id) {
      const payload = { version: existingStaged.version };
      Object.entries(mapping).forEach(([fieldKey, colIdx]) => {
        const apiField = EDIT_FIELD_MAP[fieldKey];
        if (!apiField || colIdx === '' || colIdx === null || colIdx === undefined) return;
        const val = rowDraftCells[Number(colIdx)];
        payload[apiField] = val === '' ? null : val;
      });
      setSavingRow(true);
      try {
        await dispatch(editImportRowThunk({ rowId: existingStaged.id, payload })).unwrap();
      } catch (err) {
        dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to sync staged row edit.' }));
      } finally {
        setSavingRow(false);
      }
    } else {
      dispatch(
        pushToast({
          type: 'success',
          message: `Row #${rowNumber} updated in preview. Click "Apply & Extract Purchases" to save changes.`,
        })
      );
    }

    setEditingRow(null);
  };

  const handleResetRowEdit = (sheetName, rowNumber) => {
    setRowOverrides((prev) => {
      const sheetMap = { ...(prev[sheetName] || {}) };
      delete sheetMap[String(rowNumber)];
      return { ...prev, [sheetName]: sheetMap };
    });
    setEditingRow(null);
  };

  const handleApplyMapping = async () => {
    const columnMapping = {};
    Object.entries(mapping).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        columnMapping[k] = Number.isNaN(Number(v)) ? v : Number(v);
      }
    });

    const templateColumnMap = {};
    Object.entries(columnMapping).forEach(([k, colIdx]) => {
      if (typeof colIdx === 'number' && headerCells[colIdx]) {
        templateColumnMap[k] = String(headerCells[colIdx]);
      }
    });

    const hasOverrides = Object.values(rowOverrides).some((m) => Object.keys(m).length > 0);

    try {
      await dispatch(
        applyImportFileMappingThunk({
          id,
          payload: {
            headerRow: Number(headerRow) || 1,
            columnMapping,
            groupingMode,
            dateFormat,
            defaultVendorId: defaultVendorId || null,
            defaultDate: defaultDate || null,
            defaultUnit: defaultUnit || null,
            ...(hasOverrides ? { rowOverrides } : {}),
            saveAsTemplate,
            templateName: saveAsTemplate ? templateName.trim() : undefined,
            templateColumnMap: saveAsTemplate ? templateColumnMap : undefined,
          },
        })
      ).unwrap();
      navigate(`/purchase-imports/${id}/review`);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to apply mapping.' }));
    }
  };

  if (previewLoading && !preview) {
    return (
      <div className="min-h-[calc(100vh-140px)] w-full flex items-center justify-center">
        <ModalLoader title="Inspecting Excel sheets..." subtitle="Auto-detecting headers and column mapping" />
      </div>
    );
  }

  const mappedCount = Object.values(mapping).filter((v) => v !== '' && v !== null && v !== undefined).length;
  const editedRowsCount = activeSheet ? Object.keys(rowOverrides[activeSheet.sheetName] || {}).length : 0;

  return (
    <div>
      <PageHeader
        title={`Column Mapping — ${file?.fileName || preview?.file?.originalName || ''}`}
        subtitle="Confirm header row, map spreadsheet columns or edit row values manually, and apply to extract purchases"
        badge={file?.status ? <Badge status={file.status} /> : null}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/purchase-imports')}>
              Back
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              loading={previewLoading}
              onClick={() => dispatch(fetchImportFilePreviewThunk({ id }))}
            >
              Re-scan Sheet
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={LuPlus}
              onClick={() => {
                setFocusedColIndex(null);
                setMappingDrawerOpen(true);
              }}
            >
              Add Manually ({mappedCount})
            </Button>
            <Button size="sm" icon={LuArrowRight} loading={actionLoading} onClick={handleApplyMapping}>
              Apply &amp; Extract Purchases
            </Button>
          </div>
        }
      />

      {sheets.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {sheets.map((s) => (
            <Button
              key={s.sheetName}
              size="xs"
              variant={s.sheetName === activeSheet?.sheetName ? 'primary' : 'outline'}
              onClick={() => applySheetDefaults(s, file?.vendorId || '', defaultDate)}
            >
              {s.sheetName}
            </Button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <Card title="Extraction & Grouping Settings" className="lg:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Header Row # (1-based)"
              type="number"
              min="1"
              max="30"
              value={headerRow}
              onChange={(e) => setHeaderRow(Number(e.target.value) || 1)}
            />
            <Select
              label="Purchase Grouping Mode"
              value={groupingMode}
              onChange={(e) => setGroupingMode(e.target.value)}
              helperText="Rows for same vendor & date become 1 purchase for approval"
              options={[
                { value: 'BY_VENDOR_DATE', label: 'Group by Vendor + Date (Recommended)' },
                { value: 'BY_BILL_NUMBER', label: 'Group by Vendor + Bill #' },
                { value: 'PER_ROW', label: 'One Purchase per Row' },
              ]}
            />
            <Input
              label="Default Purchase Date"
              type="date"
              value={defaultDate}
              onChange={(e) => setDefaultDate(e.target.value)}
              helperText="Used if sheet has no Date column"
            />
            <Select
              label="Date Format in Sheet"
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value)}
              options={[
                { value: 'DMY', label: 'DD/MM/YYYY (India)' },
                { value: 'MDY', label: 'MM/DD/YYYY' },
                { value: 'ISO', label: 'YYYY-MM-DD' },
              ]}
            />
            <Select
              label="Default Vendor (if not in column)"
              placeholder="Detect from rows"
              value={defaultVendorId}
              onChange={(e) => setDefaultVendorId(e.target.value)}
              options={vendors.map((v) => ({ value: v.id, label: v.name }))}
            />
            <Select
              label="Default Unit (if blank)"
              placeholder="Auto / Quintal"
              value={defaultUnit}
              onChange={(e) => setDefaultUnit(e.target.value)}
              options={[
                { value: 'QUINTAL', label: 'Quintal' },
                { value: 'KG', label: 'KG' },
                { value: 'TON', label: 'Ton' },
                { value: 'BAG', label: 'Bag' },
              ]}
            />
            <Select
              label="Load Saved Template"
              placeholder="Select template..."
              value=""
              onChange={(e) => applySavedTemplate(e.target.value)}
              options={(preview?.availableTemplates || []).map((t) => ({ value: t.id, label: t.name }))}
            />
          </div>
        </Card>

        <Card title="Save Mapping Template">
          <div className="space-y-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={saveAsTemplate}
                onChange={(e) => setSaveAsTemplate(e.target.checked)}
                className="h-4 w-4 accent-truffle"
              />
              <span className="font-medium text-main">Save this column layout for future uploads</span>
            </label>
            {saveAsTemplate && (
              <Input
                label="Template Name"
                required
                placeholder="e.g. Narmada Mandi Daily Register"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
              />
            )}
            <p className="text-muted">
              Auto-detection score: <span className="font-bold text-main">{activeSheet?.detection?.headerScore ?? 0}</span>
              {' '}• Mapped fields: <span className="font-bold text-main">{mappedCount}</span>
              {editedRowsCount > 0 && (
                <span className="block text-accent mt-1">
                  {editedRowsCount} row(s) manually edited in preview
                </span>
              )}
              {activeSheet?.detection?.missingFields?.length > 0 && (
                <span className="block text-warning mt-1">
                  Missing fields: {activeSheet.detection.missingFields.join(', ')}
                </span>
              )}
            </p>
            <Button
              type="button"
              size="xs"
              variant="outline"
              icon={LuPlus}
              onClick={() => {
                setFocusedColIndex(null);
                setMappingDrawerOpen(true);
              }}
            >
              Add Manually / Map Fields
            </Button>
          </div>
        </Card>
      </div>

      {activeSheet?.previewRows?.length > 0 && (
        <Card
          title={`Raw Sheet Preview (${activeSheet.sheetName})`}
          subtitle="Use the Edit icon at the start of any row or column to modify extracted values or map fields in the right sidebar"
          action={
            <Button
              size="xs"
              variant="outline"
              icon={LuPlus}
              onClick={() => {
                setFocusedColIndex(null);
                setMappingDrawerOpen(true);
              }}
            >
              Add Manually
            </Button>
          }
        >
          <div className="overflow-x-auto max-h-[28rem] rounded border border-border">
            <table className="w-full text-xs border-collapse">
              <tbody>
                {activePreviewRows.map((row) => {
                  const isHdr = row.rowNumber === Number(headerRow);
                  return (
                    <tr
                      key={row.rowNumber}
                      className={
                        isHdr
                          ? 'bg-flame/25 font-bold'
                          : row.isEdited
                          ? 'bg-info-soft/40 border-b border-border/60'
                          : 'border-b border-border/60 hover:bg-surface-alt'
                      }
                    >
                      <td className="p-1.5 w-10 border-r border-border text-center sticky left-0 bg-surface z-10">
                        <button
                          type="button"
                          onClick={() => openRowEditDrawer(row)}
                          className="inline-flex items-center justify-center rounded p-1 text-accent hover:bg-surface-alt cursor-pointer"
                          title={`Edit Row #${row.rowNumber} manually`}
                          aria-label={`Edit row ${row.rowNumber}`}
                        >
                          <LuPencil className="h-3.5 w-3.5" />
                        </button>
                      </td>
                      <td className="p-1.5 w-12 border-r border-border text-center">
                        <button
                          type="button"
                          onClick={() => setHeaderRow(row.rowNumber)}
                          className="underline text-accent cursor-pointer tabular-nums-slashed"
                          title="Mark as header row"
                        >
                          #{row.rowNumber}
                        </button>
                        {row.isEdited && (
                          <span className="block text-[9px] font-semibold text-info">Edited</span>
                        )}
                      </td>
                      {Array.from({ length: maxPreviewCols }).map((_, ci) => {
                        const cell = row.cells?.[ci];
                        const mappedField = isHdr ? colToFieldMap[String(ci)] : null;
                        return (
                          <td key={ci} className="p-1.5 border-r border-border/50 whitespace-nowrap max-w-[200px]">
                            {isHdr ? (
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="truncate">{cell ?? ''}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFocusedColIndex(ci);
                                    setMappingDrawerOpen(true);
                                  }}
                                  className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium bg-surface/80 border border-border text-accent hover:bg-surface cursor-pointer shrink-0"
                                  title="Map column in sidebar"
                                >
                                  <LuPencil className="h-2.5 w-2.5" />
                                  {mappedField ? FIELD_LABELS[mappedField] || mappedField : 'Map'}
                                </button>
                              </div>
                            ) : (
                              <span className="block truncate">{cell ?? ''}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Right-Side Sidebar: Field-to-Column Mapping ("Add Manually") */}
      <Drawer
        open={mappingDrawerOpen}
        onClose={() => setMappingDrawerOpen(false)}
        side="right"
        widthClass="w-full max-w-xl"
        title={
          focusedColIndex !== null
            ? `Field-to-Column Mapping (Col ${focusedColIndex + 1}: ${headerCells[focusedColIndex] || 'Blank'})`
            : 'Field-to-Column Mapping'
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">
            Assign spreadsheet columns from <strong className="text-main">{activeSheet?.sheetName || 'sheet'}</strong> (Header Row #{headerRow}) to ERP purchase fields.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(preview?.availableFields || Object.keys(FIELD_LABELS)).map((fieldKey) => {
              const currentColIdx = mapping[fieldKey] ?? '';
              const isHighlighted = focusedColIndex !== null && String(currentColIdx) === String(focusedColIndex);
              return (
                <div
                  key={fieldKey}
                  className={isHighlighted ? 'rounded-lg border border-truffle p-2 bg-surface-alt/60' : ''}
                >
                  <Select
                    label={FIELD_LABELS[fieldKey] || fieldKey}
                    placeholder="— Not mapped —"
                    value={currentColIdx}
                    onChange={(e) => setMapping((prev) => ({ ...prev, [fieldKey]: e.target.value }))}
                    options={columnOptions}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setMappingDrawerOpen(false)}>
              Close
            </Button>
            <Button type="button" size="sm" icon={LuCheck} onClick={() => setMappingDrawerOpen(false)}>
              Done Mapping
            </Button>
          </div>
        </div>
      </Drawer>

      {/* Right-Side Sidebar: Manual Table Row Data Editor */}
      <Drawer
        open={Boolean(editingRow)}
        onClose={() => setEditingRow(null)}
        side="right"
        widthClass="w-full max-w-xl"
        title={`Edit Row #${editingRow?.rowNumber || ''} (${editingRow?.sheetName || ''})`}
      >
        {editingRow && (
          <form onSubmit={handleSaveRowEdit} className="space-y-4">
            <p className="text-xs text-muted">
              Modify any extracted cell value below. Changes appear in the preview immediately and are applied on extraction.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Array.from({ length: maxPreviewCols }).map((_, ci) => {
                const headerText = headerCells[ci];
                const mappedField = colToFieldMap[String(ci)];
                const fieldLabel = mappedField
                  ? `${headerText || `Col ${ci + 1}`} (${FIELD_LABELS[mappedField] || mappedField})`
                  : headerText || `Column ${ci + 1}`;
                return (
                  <Input
                    key={ci}
                    label={fieldLabel}
                    value={rowDraftCells[ci] ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRowDraftCells((prev) => {
                        const next = [...prev];
                        next[ci] = val;
                        return next;
                      });
                    }}
                  />
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              {rowOverrides[editingRow.sheetName]?.[String(editingRow.rowNumber)] ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  icon={LuRotateCcw}
                  onClick={() => handleResetRowEdit(editingRow.sheetName, editingRow.rowNumber)}
                >
                  Revert
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setEditingRow(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" icon={LuCheck} loading={savingRow}>
                  Save Row
                </Button>
              </div>
            </div>
          </form>
        )}
      </Drawer>
    </div>
  );
}
