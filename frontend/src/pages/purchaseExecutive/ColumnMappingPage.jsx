import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowLeft, LuArrowRight, LuRefreshCw } from 'react-icons/lu';
import { vendorsSelectors, fetchPartiesThunk } from '@/store/slices/mastersSlice';
import {
  fetchImportFileByIdThunk,
  fetchImportFilePreviewThunk,
  applyImportFileMappingThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';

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

export default function ColumnMappingPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const file = useSelector((state) => state.purchaseImports.selectedFile);
  const preview = useSelector((state) => state.purchaseImports.filePreview);
  const previewLoading = useSelector((state) => state.purchaseImports.previewLoading);
  const actionLoading = useSelector((state) => state.purchaseImports.actionLoading);
  const vendors = useSelector(vendorsSelectors.selectAll);

  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState({});
  const [groupingMode, setGroupingMode] = useState('BY_BILL_NUMBER');
  const [dateFormat, setDateFormat] = useState('DMY');
  const [defaultVendorId, setDefaultVendorId] = useState('');
  const [defaultUnit, setDefaultUnit] = useState('');
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');

  const applySheetDefaults = (sheet, fallbackVendorId = '') => {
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
  };

  useEffect(() => {
    if (!id) return;
    dispatch(fetchImportFileByIdThunk(id));
    dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
    dispatch(fetchImportFilePreviewThunk({ id }))
      .unwrap()
      .then((res) => {
        const first = res?.sheets?.[0];
        if (first) applySheetDefaults(first, res?.file?.vendorId || '');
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
            defaultUnit: defaultUnit || null,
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
    return <div className="p-8 text-center text-xs text-muted">Inspecting Excel sheets &amp; auto-detecting headers...</div>;
  }

  return (
    <div>
      <PageHeader
        title={`Column Mapping — ${file?.fileName || preview?.file?.originalName || ''}`}
        subtitle="Confirm header row, assign spreadsheet columns to ERP fields, and optionally save as a reusable template"
        badge={file?.status ? <Badge status={file.status} /> : null}
        actions={
          <div className="flex gap-2">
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
              onClick={() => applySheetDefaults(s, file?.vendorId || '')}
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
              options={[
                { value: 'BY_BILL_NUMBER', label: 'Group by Vendor + Bill #' },
                { value: 'BY_VENDOR_DATE', label: 'Group by Vendor + Date' },
                { value: 'PER_ROW', label: 'One Purchase per Row' },
              ]}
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
              {activeSheet?.detection?.missingFields?.length > 0 && (
                <span className="block text-warning mt-1">
                  Missing auto-detected fields: {activeSheet.detection.missingFields.join(', ')}
                </span>
              )}
            </p>
          </div>
        </Card>
      </div>

      <Card title="Field-to-Column Mapping" className="mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(preview?.availableFields || Object.keys(FIELD_LABELS)).map((fieldKey) => (
            <Select
              key={fieldKey}
              label={FIELD_LABELS[fieldKey] || fieldKey}
              placeholder="— Not mapped —"
              value={mapping[fieldKey] ?? ''}
              onChange={(e) => setMapping((prev) => ({ ...prev, [fieldKey]: e.target.value }))}
              options={columnOptions}
            />
          ))}
        </div>
      </Card>

      {activeSheet?.previewRows?.length > 0 && (
        <Card title={`Raw Sheet Preview (${activeSheet.sheetName})`} subtitle="Click a row number on the left to mark it as the Header Row">
          <div className="overflow-x-auto max-h-80 rounded border border-border">
            <table className="w-full text-xs border-collapse">
              <tbody>
                {activeSheet.previewRows.slice(0, 20).map((row) => {
                  const isHdr = row.rowNumber === Number(headerRow);
                  return (
                    <tr
                      key={row.rowNumber}
                      className={isHdr ? 'bg-flame/25 font-bold' : 'border-b border-border/60 hover:bg-surface-alt'}
                    >
                      <td className="p-1.5 w-12 border-r border-border text-center">
                        <button
                          type="button"
                          onClick={() => setHeaderRow(row.rowNumber)}
                          className="underline text-accent cursor-pointer"
                          title="Use as header row"
                        >
                          #{row.rowNumber}
                        </button>
                      </td>
                      {(row.cells || []).map((cell, ci) => (
                        <td key={ci} className="p-1.5 border-r border-border/50 whitespace-nowrap max-w-[180px] truncate">
                          {cell ?? ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
