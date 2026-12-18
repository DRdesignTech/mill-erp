import { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuUpload, LuEye, LuRefreshCw, LuTrash2, LuPlus, LuClock, LuArrowRight } from 'react-icons/lu';
import {
  uploadBankStatementThunk,
  fetchBankStatementsThunk,
  fetchReconciliationSummaryThunk,
  fetchBankTemplatesThunk,
  fetchBankAliasesThunk,
  discardBankStatementThunk,
} from '@/store/thunks/bankReconciliationThunks';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { bankService } from '@/services/bankService';
import { rupeesStringToPaise } from '@/services/accountingService';
import { formatDate, formatDateTime, formatINR } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Card from '@/components/ui/Card';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function BankStatementsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();
  const fileRef = useRef(null);

  const statements = useSelector((state) => state.accounting.bankStatements) || [];
  const summary = useSelector((state) => state.accounting.reconciliationSummary);
  const templates = useSelector((state) => state.accounting.bankTemplates) || [];
  const aliases = useSelector((state) => state.accounting.bankAliases) || [];
  const loading = useSelector((state) => state.accounting.loading);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);

  const [tab, setTab] = useState('statements'); // 'statements' | 'unmatched' | 'templates' | 'aliases'
  const [companyBanks, setCompanyBanks] = useState([]);
  const [bankAccountId, setBankAccountId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [pdfPassword, setPdfPassword] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [unmatchedBankItems, setUnmatchedBankItems] = useState([]);
  const [discardTarget, setDiscardTarget] = useState(null);
  const [templateModal, setTemplateModal] = useState(false);
  const [templateForm, setTemplateForm] = useState({
    name: '',
    bankName: '',
    dateFormat: 'DMY',
    headerRowIndex: 0,
    txnDate: '0',
    description: '1',
    reference: '2',
    debit: '3',
    credit: '4',
    runningBalance: '5',
  });
  const [aliasModal, setAliasModal] = useState(false);
  const [aliasForm, setAliasForm] = useState({ aliasText: '', partyId: '' });

  const loadAll = () => {
    dispatch(fetchBankStatementsThunk({ pageSize: 50 }));
    if (can('bank.reports.view')) dispatch(fetchReconciliationSummaryThunk({}));
    dispatch(fetchBankTemplatesThunk({}));
    dispatch(fetchBankAliasesThunk({}));
    bankService
      .getBankItems({ pageSize: 50 })
      .then((res) => setUnmatchedBankItems(res.items || []))
      .catch(() => {});
  };

  useEffect(() => {
    masterService
      .listCompanyBankAccounts()
      .then((list) => {
        const rows = Array.isArray(list) ? list.filter((b) => b.isActive !== false) : [];
        setCompanyBanks(rows);
        if (rows.length > 0 && !bankAccountId) {
          setBankAccountId((rows.find((b) => b.isDefault) || rows[0]).id);
        }
      })
      .catch(() => {});
    if (can('vendors.view')) dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    if (can('customers.view')) dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) return dispatch(pushToast({ type: 'error', message: 'Choose a bank statement file (.xlsx, .xls, .csv, or .pdf).' }));
    if (!bankAccountId) return dispatch(pushToast({ type: 'error', message: 'Select a company bank account.' }));

    setUploading(true);
    try {
      const saved = await dispatch(
        uploadBankStatementThunk({
          file: selectedFile,
          companyBankAccountId: bankAccountId,
          templateId: templateId || undefined,
          pdfPassword: pdfPassword.trim() || undefined,
        })
      ).unwrap();
      setSelectedFile(null);
      setPdfPassword('');
      if (fileRef.current) fileRef.current.value = '';
      navigate(`/bank/reconcile/${saved.id}`);
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Upload failed', message: err?.message || 'Unable to upload bank statement.' }));
    } finally {
      setUploading(false);
    }
  };

  const allParties = [...vendors, ...customers].filter((p) => /^[0-9a-f-]{36}$/i.test(p.id));

  const columns = [
    { key: 'originalName', label: 'Statement File', render: (r) => <span className="font-bold">{r.originalName || r.fileName}</span> },
    { key: 'bankAccount', label: 'Bank Account', render: (r) => r.companyBankAccount ? `${r.companyBankAccount.label || r.companyBankAccount.bankName} (..${r.companyBankAccount.accountLast4})` : '—' },
    { key: 'period', label: 'Period', render: (r) => r.periodFrom ? `${formatDate(r.periodFrom)} – ${formatDate(r.periodTo)}` : 'Extracting...' },
    { key: 'uploadedAt', label: 'Uploaded At', render: (r) => formatDateTime(r.createdAt || r.uploadedAt) },
    { key: 'totalRows', label: 'Rows', align: 'right', render: (r) => r.totalRows ?? 0 },
    { key: 'matchedRows', label: 'Matched', align: 'right', render: (r) => <Badge status="Matched">{r.matchedRows ?? 0}</Badge> },
    { key: 'status', label: 'Status', render: (r) => <Badge status={r.status}>{r.status}</Badge> },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="outline" icon={LuEye} onClick={() => navigate(`/bank/reconcile/${r.id}`)}>
            Open
          </Button>
          {can('bank.statements.discard') && r.status !== 'DISCARDED' && r.status !== 'COMMITTED' && (
            <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => setDiscardTarget(r)} title="Discard" />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bank Statements & Auto-Reconciliation"
        subtitle="Upload Excel, CSV or PDF bank statements, run fuzzy + UTR/RRN auto-matching, and certify monthly BRS"
        actions={
          <div className="flex items-center gap-2">
            {can('bank.reports.view') && (
              <Button
                size="sm"
                variant="outline"
                icon={LuClock}
                onClick={async () => {
                  const res = await bankService.runAgingCheck();
                  dispatch(pushToast({ type: 'info', title: 'Aging Check Complete', message: `${res?.alertCount ?? 0} unmatched aging alert(s) checked.` }));
                }}
              >
                Run Aging Check
              </Button>
            )}
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadAll}>
              Refresh
            </Button>
          </div>
        }
      />

      {summary?.accounts?.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {summary.accounts.map((acc) => (
            <Card key={acc.bankAccountId || acc.id} title={`${acc.label || acc.bankName} (..${acc.accountLast4})`}>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <p className="text-muted">Book Balance</p>
                  <p className="font-bold tabular-nums-slashed">{formatINR(rupeesStringToPaise(acc.bookBalance))}</p>
                </div>
                <div>
                  <p className="text-muted">Unmatched Book / Bank</p>
                  <p className="font-bold text-warning">{acc.unreconciledBookCount ?? 0} / {acc.unmatchedBankCount ?? 0}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {can('bank.statements.upload') && (
        <Card title="Upload Bank Statement File (.xlsx, .xls, .csv, .pdf)">
          <form onSubmit={handleUpload} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <Select
              label="Company Bank Account"
              required
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              options={companyBanks.map((b) => ({
                value: b.id,
                label: `${b.label || b.bankName} (..${b.accountLast4})`,
              }))}
            />
            <Select
              label="Saved Mapping Template (Optional)"
              placeholder="Auto-detect columns"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              options={templates.map((t) => ({ value: t.id, label: t.name }))}
            />
            <div>
              <label className="block text-xs font-medium text-main mb-1">Statement File *</label>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv,.pdf"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-muted file:mr-2 file:rounded file:border file:border-border file:bg-surface-alt file:px-2.5 file:py-1.5 file:text-xs file:font-medium"
              />
            </div>
            <Input
              label="PDF Password (If Encrypted)"
              type="password"
              value={pdfPassword}
              onChange={(e) => setPdfPassword(e.target.value)}
              placeholder="Optional"
            />
            <Button type="submit" icon={LuUpload} loading={uploading} disabled={!selectedFile || !bankAccountId}>
              Upload &amp; Extract
            </Button>
          </form>
        </Card>
      )}

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { key: 'statements', label: 'Uploaded Statements', count: statements.length },
          { key: 'unmatched', label: 'Unmatched Bank Queue', count: unmatchedBankItems.length },
          { key: 'templates', label: 'Bank Format Templates', count: templates.length },
          { key: 'aliases', label: 'Narration Party Aliases', count: aliases.length },
        ]}
      />

      {tab === 'statements' && (
        <DataTable
          columns={columns}
          data={statements}
          loading={loading}
          onRowClick={(r) => navigate(`/bank/reconcile/${r.id}`)}
          pageSize={10}
          itemLabel="statements"
        />
      )}

      {tab === 'unmatched' && (
        <Card
          title="Unmatched Bank Statement Queue"
          subtitle="Bank transactions still awaiting reconciliation across uploaded statements"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-border">
              <thead className="bg-surface-alt">
                <tr>
                  <th className="border border-border p-2 text-left">Date</th>
                  <th className="border border-border p-2 text-left">Description / Narration</th>
                  <th className="border border-border p-2 text-left">Ref</th>
                  <th className="border border-border p-2 text-right">Amount</th>
                  <th className="border border-border p-2 text-center">Status</th>
                  <th className="border border-border p-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {unmatchedBankItems.map((item) => (
                  <tr key={item.id}>
                    <td className="border border-border p-2 whitespace-nowrap">{formatDate(item.txnDate)}</td>
                    <td className="border border-border p-2 font-medium">{item.description || '—'}</td>
                    <td className="border border-border p-2 font-mono">{item.rawReference || '—'}</td>
                    <td className="border border-border p-2 text-right font-bold tabular-nums-slashed">
                      {item.creditAmount && Number(item.creditAmount) > 0
                        ? `+${formatINR(rupeesStringToPaise(item.creditAmount))}`
                        : `-${formatINR(rupeesStringToPaise(item.debitAmount || 0))}`}
                    </td>
                    <td className="border border-border p-2 text-center">
                      <Badge status={item.matchStatus || 'UNMATCHED'} />
                    </td>
                    <td className="border border-border p-2 text-right">
                      {item.statementId && (
                        <Button
                          size="xs"
                          variant="outline"
                          icon={LuArrowRight}
                          onClick={() => navigate(`/bank/reconcile/${item.statementId}`)}
                        >
                          Reconcile
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {unmatchedBankItems.length === 0 && (
                  <tr><td colSpan={6} className="p-4 text-center text-muted">No unmatched bank items waiting in queue.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'templates' && (
        <Card
          title="Saved Bank Statement Mapping Templates"
          action={
            can('bank.templates.manage') && (
              <Button size="xs" icon={LuPlus} onClick={() => setTemplateModal(true)}>
                New Template
              </Button>
            )
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-border">
              <thead className="bg-surface-alt">
                <tr>
                  <th className="border border-border p-2 text-left">Template Name</th>
                  <th className="border border-border p-2 text-left">Bank Name</th>
                  <th className="border border-border p-2 text-left">Date Format</th>
                  <th className="border border-border p-2 text-right">Header Row</th>
                  <th className="border border-border p-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id}>
                    <td className="border border-border p-2 font-bold">{t.name}</td>
                    <td className="border border-border p-2">{t.bankName || 'Generic'}</td>
                    <td className="border border-border p-2">{t.dateFormat || 'DMY'}</td>
                    <td className="border border-border p-2 text-right">{t.headerRowIndex ?? 0}</td>
                    <td className="border border-border p-2 text-right">
                      {can('bank.templates.manage') && (
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={LuTrash2}
                          onClick={async () => {
                            await bankService.deleteTemplate(t.id);
                            dispatch(fetchBankTemplatesThunk({}));
                          }}
                        />
                      )}
                    </td>
                  </tr>
                ))}
                {templates.length === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-muted">No saved templates yet. Reprocess a statement and enter a template name to save one.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'aliases' && (
        <Card
          title="Narration-to-Party Aliases"
          subtitle="Helps auto-matching recognize abbreviated bank narration strings for parties"
          action={
            canAny(['bank.templates.manage', 'bank.match.manual']) && (
              <Button
                size="xs"
                icon={LuPlus}
                onClick={() => {
                  setAliasForm({ aliasText: '', partyId: allParties[0]?.id || '' });
                  setAliasModal(true);
                }}
              >
                Add Alias
              </Button>
            )
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-border">
              <thead className="bg-surface-alt">
                <tr>
                  <th className="border border-border p-2 text-left">Bank Narration Text</th>
                  <th className="border border-border p-2 text-left">Matched Party</th>
                </tr>
              </thead>
              <tbody>
                {aliases.map((a) => (
                  <tr key={a.id}>
                    <td className="border border-border p-2 font-bold">{a.aliasText}</td>
                    <td className="border border-border p-2">{a.party?.name || a.partyId}</td>
                  </tr>
                ))}
                {aliases.length === 0 && (
                  <tr><td colSpan={2} className="p-4 text-center text-muted">No narration aliases configured yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={templateModal} onClose={() => setTemplateModal(false)} title="Create Bank Statement Template" size="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!templateForm.name.trim()) return;
            const mapping = {};
            if (templateForm.txnDate !== '') mapping.txnDate = Number(templateForm.txnDate);
            if (templateForm.description !== '') mapping.description = Number(templateForm.description);
            if (templateForm.reference !== '') mapping.reference = Number(templateForm.reference);
            if (templateForm.debit !== '') mapping.debit = Number(templateForm.debit);
            if (templateForm.credit !== '') mapping.credit = Number(templateForm.credit);
            if (templateForm.runningBalance !== '') mapping.runningBalance = Number(templateForm.runningBalance);
            await bankService.createTemplate({
              name: templateForm.name.trim(),
              bankName: templateForm.bankName.trim() || undefined,
              companyBankAccountId: bankAccountId || undefined,
              dateFormat: templateForm.dateFormat,
              headerRowIndex: Number(templateForm.headerRowIndex) || 0,
              columnMapping: mapping,
            });
            dispatch(fetchBankTemplatesThunk({}));
            setTemplateModal(false);
            dispatch(pushToast({ type: 'success', title: 'Template Created', message: templateForm.name.trim() }));
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Template Name"
              required
              placeholder="e.g. HDFC Corporate XLS"
              value={templateForm.name}
              onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
            />
            <Input
              label="Bank Name"
              placeholder="e.g. HDFC Bank"
              value={templateForm.bankName}
              onChange={(e) => setTemplateForm({ ...templateForm, bankName: e.target.value })}
            />
            <Select
              label="Date Format"
              value={templateForm.dateFormat}
              onChange={(e) => setTemplateForm({ ...templateForm, dateFormat: e.target.value })}
              options={[
                { value: 'DMY', label: 'DD/MM/YYYY (DMY)' },
                { value: 'MDY', label: 'MM/DD/YYYY (MDY)' },
              ]}
            />
            <Input
              label="Header Row Index (0-based)"
              type="number"
              min="0"
              value={templateForm.headerRowIndex}
              onChange={(e) => setTemplateForm({ ...templateForm, headerRowIndex: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Input label="Date Col Index" type="number" min="0" required value={templateForm.txnDate} onChange={(e) => setTemplateForm({ ...templateForm, txnDate: e.target.value })} />
            <Input label="Description Col Index" type="number" min="0" required value={templateForm.description} onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })} />
            <Input label="Reference Col Index" type="number" min="0" value={templateForm.reference} onChange={(e) => setTemplateForm({ ...templateForm, reference: e.target.value })} />
            <Input label="Debit Col Index" type="number" min="0" required value={templateForm.debit} onChange={(e) => setTemplateForm({ ...templateForm, debit: e.target.value })} />
            <Input label="Credit Col Index" type="number" min="0" required value={templateForm.credit} onChange={(e) => setTemplateForm({ ...templateForm, credit: e.target.value })} />
            <Input label="Balance Col Index" type="number" min="0" value={templateForm.runningBalance} onChange={(e) => setTemplateForm({ ...templateForm, runningBalance: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setTemplateModal(false)}>Cancel</Button>
            <Button type="submit">Save Template</Button>
          </div>
        </form>
      </Modal>

      <Modal open={aliasModal} onClose={() => setAliasModal(false)} title="Create Party Narration Alias" size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!aliasForm.aliasText.trim() || !aliasForm.partyId) return;
            await bankService.createAlias(aliasForm);
            dispatch(fetchBankAliasesThunk({}));
            setAliasModal(false);
            dispatch(pushToast({ type: 'success', title: 'Alias Added' }));
          }}
          className="space-y-3"
        >
          <Input
            label="Bank Narration Fragment"
            required
            placeholder="e.g. DECCAN SUPERBZR"
            value={aliasForm.aliasText}
            onChange={(e) => setAliasForm({ ...aliasForm, aliasText: e.target.value })}
          />
          <Select
            label="Party"
            required
            value={aliasForm.partyId}
            onChange={(e) => setAliasForm({ ...aliasForm, partyId: e.target.value })}
            options={allParties.map((p) => ({ value: p.id, label: `${p.name} (${p.type || ''})` }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAliasModal(false)}>Cancel</Button>
            <Button type="submit">Save Alias</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(discardTarget)}
        onClose={() => setDiscardTarget(null)}
        onConfirm={async (reason) => {
          await dispatch(discardBankStatementThunk({ id: discardTarget.id, reason })).unwrap();
          setDiscardTarget(null);
          loadAll();
        }}
        title={`Discard ${discardTarget?.originalName || 'Statement'}`}
        message="Discarding a statement cancels its unmatched rows. Enter a reason (min 3 characters)."
        confirmLabel="Discard Statement"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
