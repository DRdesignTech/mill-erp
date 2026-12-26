import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import {
  LuArrowLeft,
  LuPlus,
  LuTrash2,
  LuArrowUp,
  LuArrowDown,
  LuSave,
  LuFileSpreadsheet,
  LuSparkles,
} from 'react-icons/lu';
import { vendorsSelectors, fetchPartiesThunk } from '@/store/slices/mastersSlice';
import {
  fetchImportTemplatesThunk,
  saveImportTemplateThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import ModalLoader from '@/components/ui/ModalLoader';

const ERP_FIELDS = [
  { key: 'date', label: 'Bill Date', defaultHeader: 'Bill Date', hint: 'Purchase / invoice date' },
  { key: 'billNumber', label: 'Bill No', defaultHeader: 'Bill No', hint: 'Vendor bill / parchi number' },
  { key: 'vendorName', label: 'Party Name', defaultHeader: 'Party Name', hint: 'Vendor / arhatiya name' },
  { key: 'productName', label: 'Item Name', defaultHeader: 'Item Name', hint: 'Grain / pulse variety' },
  { key: 'category', label: 'Category', defaultHeader: 'Category', hint: 'Product category (optional)' },
  { key: 'quantity', label: 'Quantity', defaultHeader: 'Quantity', hint: 'Number of units / bags' },
  { key: 'unit', label: 'Unit', defaultHeader: 'Unit', hint: 'KG, QUINTAL, TON, or BAG' },
  { key: 'weight', label: 'Weight (KG)', defaultHeader: 'Weight', hint: 'Net weight in KG' },
  { key: 'rate', label: 'Rate', defaultHeader: 'Rate', hint: 'Price per unit' },
  { key: 'rateUnit', label: 'Rate Unit', defaultHeader: 'Rate Unit', hint: 'Unit for the rate column' },
  { key: 'amount', label: 'Amount', defaultHeader: 'Amount', hint: 'Goods value (Qty × Rate)' },
  { key: 'loading', label: 'Loading', defaultHeader: 'Loading', hint: 'Loading charges' },
  { key: 'transportation', label: 'Transportation', defaultHeader: 'Transportation', hint: 'Freight / transport charges' },
  { key: 'labour', label: 'Labour', defaultHeader: 'Labour', hint: 'Hammali / labour charges' },
  { key: 'commission', label: 'Commission', defaultHeader: 'Commission', hint: 'Mandi / agent commission' },
  { key: 'otherExpenses', label: 'Other Expenses', defaultHeader: 'Other Expenses', hint: 'Any extra charges' },
  { key: 'netAmount', label: 'Net Amount', defaultHeader: 'Net Amount', hint: 'Final total payable' },
  { key: 'remarks', label: 'Remarks', defaultHeader: 'Remarks', hint: 'Notes or lot comments' },
];

const FIELD_ORDER = ERP_FIELDS.map((f) => f.key);
const FIELD_BY_KEY = Object.fromEntries(ERP_FIELDS.map((f) => [f.key, f]));

const DEFAULT_ROWS = [
  { id: 'r1', isCustom: false, fieldKey: 'date', customKey: '', headerName: 'Bill Date' },
  { id: 'r2', isCustom: false, fieldKey: 'billNumber', customKey: '', headerName: 'Bill No' },
  { id: 'r3', isCustom: false, fieldKey: 'vendorName', customKey: '', headerName: 'Party Name' },
  { id: 'r4', isCustom: false, fieldKey: 'productName', customKey: '', headerName: 'Item Name' },
  { id: 'r5', isCustom: false, fieldKey: 'quantity', customKey: '', headerName: 'Quantity' },
  { id: 'r6', isCustom: false, fieldKey: 'unit', customKey: '', headerName: 'Unit' },
  { id: 'r7', isCustom: false, fieldKey: 'rate', customKey: '', headerName: 'Rate' },
  { id: 'r8', isCustom: false, fieldKey: 'amount', customKey: '', headerName: 'Amount' },
  { id: 'r9', isCustom: false, fieldKey: 'netAmount', customKey: '', headerName: 'Net Amount' },
];

const CHARGE_KEYS = ['loading', 'transportation', 'labour', 'commission', 'otherExpenses'];
const CUSTOM_OPTION_VALUE = '__custom__';

function toFieldKey(label) {
  const cleaned = String(label || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/);
  return parts
    .map((p, i) => (i === 0 ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()))
    .join('');
}

let rowCounter = 100;
function nextRowId() {
  rowCounter += 1;
  return `row-${rowCounter}`;
}

function columnMapToRows(colMap) {
  if (!colMap || typeof colMap !== 'object') return DEFAULT_ROWS.map((r) => ({ ...r }));
  const entries = Object.entries(colMap).filter(
    ([, header]) => header !== null && header !== undefined && String(header).trim() !== ''
  );
  if (entries.length === 0) return DEFAULT_ROWS.map((r) => ({ ...r }));
  entries.sort(([a], [b]) => {
    const ia = FIELD_ORDER.indexOf(a);
    const ib = FIELD_ORDER.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });
  return entries.map(([fieldKey, header]) => {
    const isStandard = Boolean(FIELD_BY_KEY[fieldKey]);
    return {
      id: nextRowId(),
      isCustom: !isStandard,
      fieldKey: isStandard ? fieldKey : CUSTOM_OPTION_VALUE,
      customKey: isStandard ? '' : fieldKey,
      headerName: String(header),
    };
  });
}

function MappingTemplateFormInner({ isEdit, existingTpl, vendors }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [name, setName] = useState(() => existingTpl?.name || '');
  const [vendorId, setVendorId] = useState(() => existingTpl?.vendorId || '');
  const [headerRow, setHeaderRow] = useState(() => existingTpl?.headerRow || 1);
  const [groupingMode, setGroupingMode] = useState(() => existingTpl?.groupingMode || 'BY_VENDOR_DATE');
  const [dateFormat, setDateFormat] = useState(() => existingTpl?.dateFormat || 'DMY');
  const [defaultUnit, setDefaultUnit] = useState(() => existingTpl?.defaultUnit || '');
  const [rateUnitDefault, setRateUnitDefault] = useState(() => existingTpl?.rateUnitDefault || '');
  const [sheetNamePattern, setSheetNamePattern] = useState(() => existingTpl?.sheetNamePattern || '');
  const [rows, setRows] = useState(() =>
    existingTpl ? columnMapToRows(existingTpl.columnMap) : DEFAULT_ROWS.map((r) => ({ ...r }))
  );
  const [saving, setSaving] = useState(false);

  const usedFieldKeys = useMemo(
    () => new Set(rows.filter((r) => !r.isCustom).map((r) => r.fieldKey).filter(Boolean)),
    [rows]
  );

  const availableFields = useMemo(
    () => ERP_FIELDS.filter((f) => !usedFieldKeys.has(f.key)),
    [usedFieldKeys]
  );

  const addRow = (fieldKey = null) => {
    const pick = fieldKey
      ? FIELD_BY_KEY[fieldKey]
      : availableFields[0] || null;
    if (!pick) {
      addCustomRow();
      return;
    }
    setRows((prev) => [
      ...prev,
      { id: nextRowId(), isCustom: false, fieldKey: pick.key, customKey: '', headerName: pick.defaultHeader || '' },
    ]);
  };

  const addCustomRow = () => {
    setRows((prev) => [
      ...prev,
      { id: nextRowId(), isCustom: true, fieldKey: CUSTOM_OPTION_VALUE, customKey: '', headerName: '' },
    ]);
  };

  const addCommonCharges = () => {
    const missing = CHARGE_KEYS.filter((k) => !usedFieldKeys.has(k));
    if (missing.length === 0) {
      dispatch(pushToast({ type: 'info', message: 'All charge columns are already added.' }));
      return;
    }
    setRows((prev) => {
      const next = [...prev];
      const netIdx = next.findIndex((r) => !r.isCustom && (r.fieldKey === 'netAmount' || r.fieldKey === 'remarks'));
      const additions = missing.map((k) => ({
        id: nextRowId(),
        isCustom: false,
        fieldKey: k,
        customKey: '',
        headerName: FIELD_BY_KEY[k].defaultHeader,
      }));
      if (netIdx === -1) return [...next, ...additions];
      next.splice(netIdx, 0, ...additions);
      return next;
    });
  };

  const updateRow = (rowId, patch) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        if (patch.fieldKey !== undefined) {
          if (patch.fieldKey === CUSTOM_OPTION_VALUE) {
            return {
              ...r,
              isCustom: true,
              fieldKey: CUSTOM_OPTION_VALUE,
              customKey: r.customKey || '',
            };
          }
          const oldDef = FIELD_BY_KEY[r.fieldKey]?.defaultHeader || '';
          const newDef = FIELD_BY_KEY[patch.fieldKey]?.defaultHeader || '';
          const shouldAutoFill = !r.headerName.trim() || r.headerName === oldDef;
          return {
            ...r,
            isCustom: false,
            fieldKey: patch.fieldKey,
            customKey: '',
            headerName: shouldAutoFill ? newDef : r.headerName,
          };
        }
        return { ...r, ...patch };
      })
    );
  };

  const removeRow = (rowId) => {
    setRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const moveRow = (idx, dir) => {
    const target = idx + dir;
    setRows((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      dispatch(pushToast({ type: 'error', message: 'Please enter a Template Name.' }));
      return;
    }

    const columnMap = {};
    for (const r of rows) {
      const hn = String(r.headerName || '').trim();
      const fk = r.isCustom
        ? toFieldKey(r.customKey || hn)
        : String(r.fieldKey || '').trim();

      if (!fk && !hn) continue;
      if (r.isCustom && !fk) {
        dispatch(pushToast({ type: 'error', message: 'Enter a name for your custom field.' }));
        return;
      }
      if (!r.isCustom && !fk) {
        dispatch(pushToast({ type: 'error', message: `Select an ERP field for header "${hn}".` }));
        return;
      }
      if (!hn) {
        dispatch(
          pushToast({
            type: 'error',
            message: `Enter an Excel header name for "${r.isCustom ? r.customKey : (FIELD_BY_KEY[fk]?.label || fk)}".`,
          })
        );
        return;
      }
      if (columnMap[fk]) {
        dispatch(
          pushToast({
            type: 'error',
            message: `Duplicate field "${fk}". Please give each column a unique field name.`,
          })
        );
        return;
      }
      columnMap[fk] = hn;
    }

    if (Object.keys(columnMap).length === 0) {
      dispatch(pushToast({ type: 'error', message: 'Add at least one column header mapping.' }));
      return;
    }

    setSaving(true);
    try {
      await dispatch(
        saveImportTemplateThunk({
          isEdit,
          id: existingTpl?.id,
          version: existingTpl?.version,
          name: name.trim(),
          vendorId: vendorId || null,
          sheetNamePattern: sheetNamePattern.trim() || null,
          headerRow: Math.max(1, Number(headerRow) || 1),
          groupingMode,
          dateFormat,
          defaultUnit: defaultUnit || null,
          rateUnitDefault: rateUnitDefault || null,
          columnMap,
        })
      ).unwrap();
      navigate('/purchase-imports/templates');
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save template.' }));
    } finally {
      setSaving(false);
    }
  };

  const previewHeaders = rows.filter((r) => r.headerName.trim());

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
          <Card title="1. Template Details" subtitle="Basic settings used when matching and downloading this Excel format">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="sm:col-span-2 lg:col-span-2">
                <Input
                  label="Template Name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Balaji Mandi Format"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <Select
                  label="Vendor (optional)"
                  placeholder="Any vendor"
                  value={vendorId}
                  onChange={(e) => setVendorId(e.target.value)}
                  options={vendors.map((v) => ({ value: v.id, label: `${v.name} (${v.code})` }))}
                />
              </div>
              <Input
                label="Sheet Name Pattern (optional)"
                value={sheetNamePattern}
                onChange={(e) => setSheetNamePattern(e.target.value)}
                placeholder="e.g. Purchases"
                helperText="Tab name used in Excel"
              />
              <Input
                label="Header Row #"
                type="number"
                min={1}
                max={30}
                value={headerRow}
                onChange={(e) => setHeaderRow(e.target.value)}
                helperText="Row where column titles start"
              />
              <Select
                label="Grouping Mode"
                value={groupingMode}
                onChange={(e) => setGroupingMode(e.target.value)}
                options={[
                  { value: 'BY_VENDOR_DATE', label: 'Group by Vendor + Date' },
                  { value: 'BY_BILL_NUMBER', label: 'Group by Vendor + Bill #' },
                  { value: 'PER_ROW', label: 'One Purchase per Row' },
                ]}
              />
              <Select
                label="Date Format"
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value)}
                options={[
                  { value: 'DMY', label: 'DD/MM/YYYY (DMY)' },
                  { value: 'MDY', label: 'MM/DD/YYYY (MDY)' },
                  { value: 'ISO', label: 'YYYY-MM-DD (ISO)' },
                ]}
              />
              <Select
                label="Default Quantity Unit (optional)"
                placeholder="Use product default"
                value={defaultUnit}
                onChange={(e) => setDefaultUnit(e.target.value)}
                options={[
                  { value: 'KG', label: 'KG' },
                  { value: 'QUINTAL', label: 'QUINTAL' },
                  { value: 'TON', label: 'TON' },
                  { value: 'BAG', label: 'BAG' },
                ]}
              />
              <Select
                label="Default Rate Unit (optional)"
                placeholder="Same as quantity unit"
                value={rateUnitDefault}
                onChange={(e) => setRateUnitDefault(e.target.value)}
                options={[
                  { value: 'KG', label: 'KG' },
                  { value: 'QUINTAL', label: 'QUINTAL' },
                  { value: 'TON', label: 'TON' },
                  { value: 'BAG', label: 'BAG' },
                ]}
              />
            </div>
          </Card>

          <Card
            title="2. Excel Column Headers"
            subtitle="Pick an ERP field or add your own custom field, then enter the exact column title from your Excel sheet"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={LuSparkles}
                  onClick={addCommonCharges}
                >
                  Add Charge Columns
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  icon={LuPlus}
                  onClick={addCustomRow}
                >
                  Add Custom Field
                </Button>
                <Button
                  type="button"
                  size="sm"
                  icon={LuPlus}
                  onClick={() => addRow()}
                  disabled={availableFields.length === 0}
                >
                  Add Column
                </Button>
              </div>
            }
          >
            {rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted">
                No columns added yet. Click <strong>Add Column</strong> or <strong>Add Custom Field</strong> above to start building your template.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="hidden md:flex items-center gap-3 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                  <div className="w-8 shrink-0 text-center">#</div>
                  <div className="flex-1 min-w-0">ERP Field / Custom Field</div>
                  <div className="flex-1 min-w-0">Your Excel Header Name</div>
                  <div className="w-28 shrink-0 text-right">Order / Remove</div>
                </div>

                {rows.map((row, idx) => {
                  const rowOptions = [
                    ...ERP_FIELDS.filter(
                      (f) => (!row.isCustom && f.key === row.fieldKey) || !usedFieldKeys.has(f.key)
                    ).map((f) => ({ value: f.key, label: f.label })),
                    { value: CUSTOM_OPTION_VALUE, label: '+ Custom Field (Other)' },
                  ];
                  const info = !row.isCustom ? FIELD_BY_KEY[row.fieldKey] : null;
                  const resolvedCustomKey = toFieldKey(row.customKey || row.headerName);

                  return (
                    <div
                      key={row.id}
                      className="flex flex-col md:flex-row md:items-start gap-3 rounded-xl border border-border bg-surface-alt/35 p-3"
                    >
                      <div className="flex items-center justify-between md:justify-center md:w-8 md:shrink-0 md:pt-1.5">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-surface border border-border text-[11px] font-bold text-muted">
                          {idx + 1}
                        </span>
                        <div className="flex md:hidden items-center gap-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            icon={LuArrowUp}
                            disabled={idx === 0}
                            onClick={() => moveRow(idx, -1)}
                            aria-label="Move column up"
                          />
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            icon={LuArrowDown}
                            disabled={idx === rows.length - 1}
                            onClick={() => moveRow(idx, 1)}
                            aria-label="Move column down"
                          />
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            icon={LuTrash2}
                            onClick={() => removeRow(row.id)}
                            aria-label="Remove column"
                          />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 space-y-2">
                        <Select
                          value={row.isCustom ? CUSTOM_OPTION_VALUE : row.fieldKey}
                          placeholder="Select ERP field"
                          onChange={(e) => updateRow(row.id, { fieldKey: e.target.value })}
                          options={rowOptions}
                        />
                        {row.isCustom ? (
                          <Input
                            value={row.customKey}
                            onChange={(e) => updateRow(row.id, { customKey: e.target.value })}
                            placeholder="Custom field name (e.g. Moisture %, Vehicle No)"
                            helperText={resolvedCustomKey ? `Saved as: ${resolvedCustomKey}` : 'Type your own field name'}
                          />
                        ) : (
                          info?.hint && (
                            <p className="text-[11px] text-muted leading-tight pl-0.5">{info.hint}</p>
                          )
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <Input
                          value={row.headerName}
                          onChange={(e) => updateRow(row.id, { headerName: e.target.value })}
                          placeholder="e.g. Party Name, Qty, Rate..."
                        />
                      </div>

                      <div className="hidden md:flex items-center justify-end gap-1 w-28 shrink-0 pt-0.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          icon={LuArrowUp}
                          disabled={idx === 0}
                          onClick={() => moveRow(idx, -1)}
                          aria-label="Move column up"
                          title="Move up"
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          icon={LuArrowDown}
                          disabled={idx === rows.length - 1}
                          onClick={() => moveRow(idx, 1)}
                          aria-label="Move column down"
                          title="Move down"
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          icon={LuTrash2}
                          onClick={() => removeRow(row.id)}
                          aria-label="Remove column"
                          title="Remove"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Live Header Preview */}
            <div className="mt-5 pt-4 border-t border-border space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                <LuFileSpreadsheet className="h-3.5 w-3.5 text-accent" />
                Live Excel Header Preview (Row {Math.max(1, Number(headerRow) || 1)})
              </p>
              {previewHeaders.length === 0 ? (
                <p className="text-xs text-muted">Enter column header names above to see a preview.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-surface-alt">
                        {previewHeaders.map((r) => (
                          <th
                            key={r.id}
                            className="px-3.5 py-2.5 text-left font-bold text-main border-r last:border-r-0 border-border whitespace-nowrap"
                          >
                            {r.headerName}
                            {r.isCustom && (
                              <span className="ml-1.5 text-[10px] font-medium text-accent">(Custom)</span>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  </table>
                </div>
              )}
            </div>
          </Card>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/purchase-imports/templates')}
            >
              Cancel
            </Button>
            <Button type="submit" icon={LuSave} loading={saving}>
              {isEdit ? 'Update Template' : 'Save Template'}
            </Button>
          </div>
        </form>
  );
}

export default function MappingTemplateFormPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);

  const templates = useSelector((state) => state.purchaseImports.templates);
  const vendors = useSelector(vendorsSelectors.selectAll);

  const existingTpl = useMemo(
    () => (isEdit ? templates.find((t) => t.id === id) || null : null),
    [isEdit, id, templates]
  );

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    if (isEdit && templates.length === 0) {
      dispatch(fetchImportTemplatesThunk({ pageSize: 100 }));
    }
  }, [dispatch, isEdit, templates.length]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={isEdit ? `Edit Mapping Template${existingTpl ? ` — ${existingTpl.name}` : ''}` : 'Create Mapping Template'}
        subtitle="Define your Excel column header names and order visually — no JSON needed"
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={LuArrowLeft}
            onClick={() => navigate('/purchase-imports/templates')}
          >
            Back to Templates
          </Button>
        }
      />

      {isEdit && !existingTpl ? (
        <Card>
          <ModalLoader title="Loading mapping template..." subtitle="Fetching saved column headers and settings" />
        </Card>
      ) : (
        <MappingTemplateFormInner
          key={existingTpl?.id || 'new'}
          isEdit={isEdit}
          existingTpl={existingTpl}
          vendors={vendors}
        />
      )}
    </div>
  );
}
