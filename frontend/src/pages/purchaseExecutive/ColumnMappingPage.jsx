import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowRight, LuCircleCheck, LuTriangleAlert, LuSave } from 'react-icons/lu';
import { vendorsSelectors, productsSelectors } from '@/store/slices/mastersSlice';
import { updateExcelImport, saveMappingTemplateThunk } from '@/store/slices/purchasesSlice';
import { autoMapHeaders } from '@/services/purchaseService';
import { ERP_IMPORT_FIELDS } from '@/utils/constants';
import { validateImportRow } from '@/utils/validators';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Stepper from '@/components/shared/Stepper';
import Card from '@/components/ui/Card';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function ColumnMappingPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const imp = useSelector((state) => state.purchases.excelImports.find((i) => i.id === id));
  const templates = useSelector((state) => state.purchases.mappingTemplates);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);
  const existingPurchases = useSelector((state) => state.purchases.purchases);

  const [vendorId, setVendorId] = useState(() => imp?.vendorId || vendors[0]?.id || '');
  const [mapping, setMapping] = useState(() =>
    Object.keys(imp?.mapping || {}).length ? imp.mapping : autoMapHeaders(imp?.headers || [])
  );
  const [saveTemplate, setSaveTemplate] = useState(true);
  const [templateName, setTemplateName] = useState('');

  const headers = useMemo(() => imp?.headers || [], [imp]);
  const previewRows = useMemo(() => {
    if (imp?.previewRows?.length) return imp.previewRows.slice(0, 5);
    return (imp?.rows || []).slice(0, 5).map((r) => headers.map((h) => r.rawCells?.[h] ?? r[Object.keys(mapping).find((k) => mapping[k] === h)] ?? ''));
  }, [imp, headers, mapping]);

  if (!imp) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Import batch not found.</p>
        <Button className="mt-3" onClick={() => navigate('/purchase-imports')}>Back to Upload History</Button>
      </div>
    );
  }

  const applySavedTemplate = (tplId) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      setMapping({ ...tpl.mapping });
      if (tpl.vendorId) setVendorId(tpl.vendorId);
      dispatch(pushToast({ type: 'info', message: `Applied template "${tpl.name}".` }));
    }
  };

  const missingRequired = ERP_IMPORT_FIELDS.filter((f) => f.required && !mapping[f.key]);

  const handleValidateAndContinue = async () => {
    const vendor = vendors.find((v) => v.id === vendorId);
    if (saveTemplate && vendor) {
      await dispatch(
        saveMappingTemplateThunk({
          name: templateName.trim() || `${vendor.name} Format`,
          vendorId: vendor.id,
          vendorName: vendor.name,
          mapping,
          usageCount: 1,
        })
      ).unwrap();
    }

    const fingerprints = existingPurchases.map((p) => {
      const l = p.lines?.[0] || {};
      const vn = vendors.find((v) => v.id === p.vendorId)?.name || '';
      return `${p.date}|${vn.toLowerCase()}|${(l.productName || '').toLowerCase()}|${l.quantity}|${Math.round((l.ratePaise || 0) / 100)}`;
    });

    const rebuiltRows = (imp.rows || []).map((row, idx) => {
      const cells = row.rawCells;
      const getVal = (k, fallback) => (cells && mapping[k] ? cells[mapping[k]] : fallback);
      const qty = Number(getVal('quantity', row.quantity)) || 0;
      const updated = {
        ...row,
        rowNo: row.rowNo || idx + 1,
        purchaseDate: String(getVal('purchaseDate', row.purchaseDate) || ''),
        vendorName: String(getVal('vendorName', row.vendorName) || vendor?.name || ''),
        productName: String(getVal('productName', row.productName) || ''),
        quantity: qty,
        unit: String(getVal('unit', row.unit || 'Quintal') || 'Quintal'),
        weightKg: Number(getVal('weightKg', row.weightKg)) || qty * 100,
        rate: Number(getVal('rate', row.rate)) || 0,
        totalAmount: Number(getVal('totalAmount', row.totalAmount)) || 0,
        commission: Number(getVal('commission', row.commission)) || 0,
        transportation: Number(getVal('transportation', row.transportation)) || 0,
        otherExpenses: Number(getVal('otherExpenses', row.otherExpenses)) || 0,
        netAmount: Number(getVal('netAmount', row.netAmount)) || 0,
      };
      const { errors, status, fingerprint } = validateImportRow(updated, fingerprints, vendors, products);
      fingerprints.push(fingerprint);
      return { ...updated, errors, status };
    });

    dispatch(
      updateExcelImport({
        id: imp.id,
        vendorId,
        mapping,
        rows: rebuiltRows,
        status: 'Ready for Review',
      })
    );
    dispatch(pushToast({ type: 'success', message: `Validated ${rebuiltRows.length} rows.` }));
    navigate(`/purchase-imports/${imp.id}/review`);
  };

  return (
    <div>
      <PageHeader
        title={`Preview & Column Mapping — ${imp.fileName}`}
        subtitle="Verify identified vendor, map Excel columns to ERP fields, and validate rows."
        badge={<Badge status={imp.status} />}
        actions={
          <Button disabled={missingRequired.length > 0} icon={LuArrowRight} onClick={handleValidateAndContinue}>
            Validate &amp; Review Rows
          </Button>
        }
      />

      <Stepper steps={['Upload', 'Preview', 'Map Columns', 'Validate', 'Review', 'Result']} currentStep={2} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <Card title="1. Identified Vendor & Template">
          <div className="space-y-3">
            <Select
              label="Market Vendor (Auto-detected)"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              options={vendors.map((v) => ({ value: v.id, label: v.name }))}
            />
            <Select
              label="Apply Saved Vendor Template"
              placeholder="Choose a saved template..."
              value=""
              onChange={(e) => applySavedTemplate(e.target.value)}
              options={templates.map((t) => ({ value: t.id, label: `${t.name} (${t.vendorName})` }))}
            />
            <label className="flex items-center gap-2 text-xs text-main cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={saveTemplate}
                onChange={(e) => setSaveTemplate(e.target.checked)}
                className="h-4 w-4 accent-truffle"
              />
              <span className="inline-flex items-center gap-1">
                <LuSave className="h-3.5 w-3.5 text-muted" /> Save mapping template for next upload
              </span>
            </label>
            {saveTemplate && (
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Template name (optional)"
                className="w-full h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-main"
              />
            )}
          </div>
        </Card>

        <Card title="2. Raw Excel Preview (First 5 Rows)" className="lg:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-surface-alt border-b border-border">
                  {headers.map((h) => (
                    <th key={h} className="px-2 py-1.5 text-left whitespace-nowrap font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {previewRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-2 py-1.5 whitespace-nowrap text-main">
                        {String(cell ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card
        title="3. Intelligent Column Mapping"
        subtitle="Matched automatically using mandi synonyms (Party Name = Vendor Name, Rate/Qtl = Purchase Rate, etc.)"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ERP_IMPORT_FIELDS.map((field) => {
            const matchedCol = mapping[field.key] || '';
            return (
              <div key={field.key} className="rounded-lg border border-border bg-surface-alt/30 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-main">
                    {field.label} {field.required && <span className="text-danger">*</span>}
                  </span>
                  {matchedCol ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-success font-medium">
                      <LuCircleCheck className="h-3.5 w-3.5" /> Matched
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-warning font-medium">
                      <LuTriangleAlert className="h-3.5 w-3.5" /> Unmatched
                    </span>
                  )}
                </div>
                <Select
                  size="sm"
                  placeholder="-- Not Mapped --"
                  value={matchedCol}
                  options={headers.map((h) => ({ value: h, label: h }))}
                  onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                />
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
