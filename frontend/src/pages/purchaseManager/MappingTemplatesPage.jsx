import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuTrash2, LuPlus, LuRefreshCw, LuFileText } from 'react-icons/lu';
import { vendorsSelectors, productsSelectors, fetchPartiesThunk, fetchProductsThunk } from '@/store/slices/mastersSlice';
import {
  fetchImportTemplatesThunk,
  saveImportTemplateThunk,
  deleteImportTemplateThunk,
  fetchVendorAliasesThunk,
  createVendorAliasThunk,
  deleteVendorAliasThunk,
  fetchProductAliasesThunk,
  createProductAliasThunk,
  deleteProductAliasThunk,
  fetchImportSynonymsThunk,
  createImportSynonymThunk,
  deleteImportSynonymThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import { formatDate } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const SYNONYM_FIELDS = [
  'vendorName',
  'date',
  'billNumber',
  'productName',
  'category',
  'quantity',
  'unit',
  'weight',
  'rate',
  'rateUnit',
  'amount',
  'loading',
  'transportation',
  'labour',
  'commission',
  'otherExpenses',
  'netAmount',
  'remarks',
];

export default function MappingTemplatesPage() {
  const dispatch = useDispatch();
  const templates = useSelector((state) => state.purchaseImports.templates);
  const vendorAliases = useSelector((state) => state.purchaseImports.vendorAliases);
  const productAliases = useSelector((state) => state.purchaseImports.productAliases);
  const synonyms = useSelector((state) => state.purchaseImports.synonyms);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);

  const [tab, setTab] = useState('templates');
  const [confirmDelete, setConfirmDelete] = useState(null); // { kind, id, label }
  const [tplModal, setTplModal] = useState(false);
  const [editingTpl, setEditingTpl] = useState(null);
  const [tplForm, setTplForm] = useState({ name: '', vendorId: '', headerRow: 1, groupingMode: 'BY_VENDOR_DATE', dateFormat: 'DMY', columnMapJson: '{"vendorName":"Party Name","date":"Date","productName":"Variety","quantity":"Qty","rate":"Rate","amount":"Amount"}' });

  const [vAliasForm, setVAliasForm] = useState({ alias: '', vendorId: '' });
  const [pAliasForm, setPAliasForm] = useState({ alias: '', productId: '' });
  const [savingAlias, setSavingAlias] = useState(null); // 'vendor' | 'product'
  const [synForm, setSynForm] = useState({ fieldKey: 'vendorName', synonym: '', language: 'EN' });

  const loadAll = () => {
    dispatch(fetchImportTemplatesThunk());
    dispatch(fetchVendorAliasesThunk());
    dispatch(fetchProductAliasesThunk());
    dispatch(fetchImportSynonymsThunk());
  };

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    dispatch(fetchProductsThunk({ pageSize: 100 }));
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const openTemplateModal = (tpl = null) => {
    if (tpl) {
      setEditingTpl(tpl);
      setTplForm({
        name: tpl.name || '',
        vendorId: tpl.vendorId || '',
        headerRow: tpl.headerRow || 1,
        groupingMode: tpl.groupingMode || 'BY_VENDOR_DATE',
        dateFormat: tpl.dateFormat || 'DMY',
        columnMapJson: JSON.stringify(tpl.columnMap || {}, null, 2),
      });
    } else {
      setEditingTpl(null);
      setTplForm({
        name: '',
        vendorId: '',
        headerRow: 1,
        groupingMode: 'BY_VENDOR_DATE',
        dateFormat: 'DMY',
        columnMapJson: '{"vendorName":"Party Name","date":"Date","productName":"Variety","quantity":"Qty","rate":"Rate","amount":"Amount"}',
      });
    }
    setTplModal(true);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    try {
      const columnMap = JSON.parse(tplForm.columnMapJson || '{}');
      await dispatch(
        saveImportTemplateThunk({
          isEdit: Boolean(editingTpl),
          id: editingTpl?.id,
          version: editingTpl?.version,
          name: tplForm.name.trim(),
          vendorId: tplForm.vendorId || null,
          headerRow: Number(tplForm.headerRow) || 1,
          groupingMode: tplForm.groupingMode,
          dateFormat: tplForm.dateFormat,
          columnMap,
        })
      ).unwrap();
      setTplModal(false);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Invalid JSON or failed to save template.' }));
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const { kind, id } = confirmDelete;
    if (kind === 'template') await dispatch(deleteImportTemplateThunk(id)).unwrap();
    if (kind === 'vendorAlias') await dispatch(deleteVendorAliasThunk(id)).unwrap();
    if (kind === 'productAlias') await dispatch(deleteProductAliasThunk(id)).unwrap();
    if (kind === 'synonym') await dispatch(deleteImportSynonymThunk(id)).unwrap();
    setConfirmDelete(null);
  };

  return (
    <div>
      <PageHeader
        title="Excel Mapping Templates, Aliases & Synonyms"
        subtitle="Manage reusable column layouts, learned vendor/product name aliases, and header detection synonyms"
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} onClick={loadAll}>Refresh</Button>
            {tab === 'templates' && (
              <Button size="sm" icon={LuPlus} onClick={() => openTemplateModal(null)}>New Template</Button>
            )}
          </div>
        }
      />

      <Tabs
        className="mb-4"
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { key: 'templates', label: 'Templates', count: templates.length },
          { key: 'vendorAliases', label: 'Vendor Aliases', count: vendorAliases.length },
          { key: 'productAliases', label: 'Product Aliases', count: productAliases.length },
          { key: 'synonyms', label: 'Header Synonyms', count: synonyms.length },
        ]}
      />

      {tab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map((t) => (
            <Card
              key={t.id}
              title={t.name}
              subtitle={`Header Row ${t.headerRow || 1} • ${t.groupingMode || 'BY_BILL_NUMBER'} • ${formatDate(t.createdAt)}`}
              action={
                <div className="flex items-center gap-1">
                  <Button size="xs" variant="ghost" onClick={() => openTemplateModal(t)}>Edit</Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    icon={LuTrash2}
                    onClick={() => setConfirmDelete({ kind: 'template', id: t.id, label: t.name })}
                    aria-label="Delete template"
                  />
                </div>
              }
            >
              <div className="space-y-1.5 text-xs">
                {Object.entries(t.columnMap || {}).map(([field, header]) => (
                  <div key={field} className="flex justify-between rounded bg-surface-alt px-2 py-1">
                    <span className="text-muted">{field}</span>
                    <span className="font-medium text-main">{String(header)}</span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'vendorAliases' && (
        <div className="space-y-4">
          <Card title="Add Vendor Name Alias">
            <form
              noValidate
              className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!vAliasForm.alias.trim() || !vAliasForm.vendorId) {
                  dispatch(pushToast({ type: 'error', message: 'Please enter Excel Spelling / Alias and select a Vendor.' }));
                  return;
                }
                setSavingAlias('vendor');
                try {
                  await dispatch(createVendorAliasThunk({ alias: vAliasForm.alias.trim(), vendorId: vAliasForm.vendorId })).unwrap();
                  setVAliasForm({ alias: '', vendorId: '' });
                } catch (err) {
                  dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to add vendor alias.' }));
                } finally {
                  setSavingAlias(null);
                }
              }}
            >
              <Input label="Excel Spelling / Alias" required value={vAliasForm.alias} onChange={(e) => setVAliasForm({ ...vAliasForm, alias: e.target.value })} placeholder="e.g. Narmada Arhatiya Gnd" />
              <Select label="Maps To Vendor" required placeholder="Select vendor" value={vAliasForm.vendorId} onChange={(e) => setVAliasForm({ ...vAliasForm, vendorId: e.target.value })} options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
              <Button type="submit" icon={LuPlus} loading={savingAlias === 'vendor'}>Add Alias</Button>
            </form>
          </Card>

          <Card title="Saved Vendor Aliases">
            <div className="divide-y divide-border/60 text-xs">
              {vendorAliases.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-bold text-main">{a.alias || a.aliasName}</span>
                    <span className="text-muted ml-2">→ {a.vendor?.name || a.vendorId}</span>
                  </div>
                  <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => setConfirmDelete({ kind: 'vendorAlias', id: a.id, label: a.alias || a.aliasName })} />
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'productAliases' && (
        <div className="space-y-4">
          <Card title="Add Product Variety Alias">
            <form
              noValidate
              className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!pAliasForm.alias.trim() || !pAliasForm.productId) {
                  dispatch(pushToast({ type: 'error', message: 'Please enter Excel Spelling / Alias and select a Variety.' }));
                  return;
                }
                setSavingAlias('product');
                try {
                  await dispatch(createProductAliasThunk({ alias: pAliasForm.alias.trim(), productId: pAliasForm.productId })).unwrap();
                  setPAliasForm({ alias: '', productId: '' });
                } catch (err) {
                  dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to add product alias.' }));
                } finally {
                  setSavingAlias(null);
                }
              }}
            >
              <Input label="Excel Spelling / Alias" required value={pAliasForm.alias} onChange={(e) => setPAliasForm({ ...pAliasForm, alias: e.target.value })} placeholder="e.g. Chana Bold Mandi" />
              <Select
                label="Maps To Variety"
                required
                placeholder="Select variety"
                value={pAliasForm.productId}
                onChange={(e) => setPAliasForm({ ...pAliasForm, productId: e.target.value })}
                options={products
                  .filter((p) => !String(p.name || '').trim().startsWith('='))
                  .map((p) => ({ value: p.id, label: `${p.name} (${p.category})` }))}
              />
              <Button type="submit" icon={LuPlus} loading={savingAlias === 'product'}>Add Alias</Button>
            </form>
          </Card>

          <Card title="Saved Product Aliases">
            <div className="divide-y divide-border/60 text-xs">
              {productAliases.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-bold text-main">{a.alias || a.aliasName}</span>
                    <span className="text-muted ml-2">→ {a.product?.name || a.productId}</span>
                  </div>
                  <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => setConfirmDelete({ kind: 'productAlias', id: a.id, label: a.alias || a.aliasName })} />
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'synonyms' && (
        <div className="space-y-4">
          <Card title="Add Column Header Synonym">
            <form
              noValidate
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!synForm.synonym.trim()) {
                  dispatch(pushToast({ type: 'error', message: 'Please enter a Spreadsheet Header Word.' }));
                  return;
                }
                setSavingAlias('synonym');
                try {
                  await dispatch(createImportSynonymThunk(synForm)).unwrap();
                  setSynForm({ ...synForm, synonym: '' });
                } catch (err) {
                  dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to add synonym.' }));
                } finally {
                  setSavingAlias(null);
                }
              }}
            >
              <Select label="ERP Field" value={synForm.fieldKey} onChange={(e) => setSynForm({ ...synForm, fieldKey: e.target.value })} options={SYNONYM_FIELDS.map((f) => ({ value: f, label: f }))} />
              <Input label="Spreadsheet Header Word" required value={synForm.synonym} onChange={(e) => setSynForm({ ...synForm, synonym: e.target.value })} placeholder="e.g. toul / bhav / dalali" />
              <Select label="Language" value={synForm.language} onChange={(e) => setSynForm({ ...synForm, language: e.target.value })} options={[{ value: 'EN', label: 'English' }, { value: 'HINGLISH', label: 'Hinglish' }]} />
              <Button type="submit" icon={LuPlus} loading={savingAlias === 'synonym'}>Add Synonym</Button>
            </form>
          </Card>

          <Card title="Header Detection Synonyms">
            <div className="divide-y divide-border/60 text-xs max-h-96 overflow-y-auto">
              {synonyms.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-bold text-accent">{s.fieldKey}</span>
                    <span className="text-main ml-2">&ldquo;{s.synonym}&rdquo;</span>
                    <span className="text-muted ml-2">({s.language})</span>
                  </div>
                  {!s.isSystem && (
                    <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => setConfirmDelete({ kind: 'synonym', id: s.id, label: s.synonym })} />
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <Modal open={tplModal} onClose={() => setTplModal(false)} title={editingTpl ? `Edit ${editingTpl.name}` : 'Create Mapping Template'} size="md">
        <form onSubmit={handleSaveTemplate} className="space-y-3">
          <Input label="Template Name" required value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} />
          <Select label="Vendor (optional)" placeholder="Any vendor" value={tplForm.vendorId} onChange={(e) => setTplForm({ ...tplForm, vendorId: e.target.value })} options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
          <div className="grid grid-cols-3 gap-2">
            <Input label="Header Row #" type="number" min="1" value={tplForm.headerRow} onChange={(e) => setTplForm({ ...tplForm, headerRow: e.target.value })} />
            <Select label="Grouping" value={tplForm.groupingMode} onChange={(e) => setTplForm({ ...tplForm, groupingMode: e.target.value })} options={[{ value: 'BY_VENDOR_DATE', label: 'Vendor+Date' }, { value: 'BY_BILL_NUMBER', label: 'Bill #' }, { value: 'PER_ROW', label: 'Per Row' }]} />
            <Select label="Date Format" value={tplForm.dateFormat} onChange={(e) => setTplForm({ ...tplForm, dateFormat: e.target.value })} options={[{ value: 'DMY', label: 'DMY' }, { value: 'MDY', label: 'MDY' }, { value: 'ISO', label: 'ISO' }]} />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-main">
              <LuFileText className="h-3.5 w-3.5 shrink-0 text-truffle" aria-hidden="true" />
              Column Map (JSON)
            </label>
            <textarea
              rows={4}
              value={tplForm.columnMapJson}
              onChange={(e) => setTplForm({ ...tplForm, columnMapJson: e.target.value })}
              placeholder='{"vendorName":"Vendor Name","quantity":"Qty"}'
              className="w-full rounded border border-border bg-surface p-2 text-xs font-mono text-main"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setTplModal(false)}>Cancel</Button>
            <Button type="submit">Save Template</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Confirm Removal"
        message={`Remove "${confirmDelete?.label || ''}"?`}
        confirmLabel="Remove"
        confirmVariant="danger"
      />
    </div>
  );
}
