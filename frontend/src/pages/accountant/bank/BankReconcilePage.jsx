import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import {
  LuArrowLeft,
  LuCircleCheck,
  LuCircleX,
  LuLink,
  LuUnlink,
  LuDownload,
  LuSparkles,
  LuPencil,
  LuPlus,
  LuBan,
  LuSettings2,
  LuCheck,
  LuRefreshCw,
} from 'react-icons/lu';
import {
  fetchBankStatementDetailThunk,
  fetchBankStatementRowsThunk,
  fetchBankMatchesThunk,
  fetchReconciliationReportThunk,
  runBankMatchingThunk,
  approveBankMatchThunk,
  rejectBankMatchThunk,
  unmatchBankMatchThunk,
  manualBankMatchThunk,
  editBankRowThunk,
  ignoreBankRowThunk,
  createVoucherFromBankRowThunk,
  commitBankStatementThunk,
  reprocessBankStatementThunk,
} from '@/store/thunks/bankReconciliationThunks';
import { fetchAccountsThunk } from '@/store/slices/accountingSlice';
import { fetchExpenseCategoriesThunk } from '@/store/thunks/salesFinanceThunks';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import { bankService } from '@/services/bankService';
import { rupeesStringToPaise } from '@/services/accountingService';
import { formatINR, formatDate } from '@/utils/formatters';
import { exportToExcel } from '@/utils/exportUtils';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import Tabs from '@/components/ui/Tabs';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const EMPTY_LIST = [];

export default function BankReconcilePage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();

  const statement = useSelector((state) => state.accounting.selectedBankStatement);
  const rows = useSelector((state) => state.accounting.bankStatementRows) || EMPTY_LIST;
  const matches = useSelector((state) => state.accounting.bankMatches) || EMPTY_LIST;
  const brs = useSelector((state) => state.accounting.reconciliationReport);
  const ledgerAccounts = useSelector((state) => state.accounting.ledgerAccounts) || EMPTY_LIST;
  const expenseCategories = useSelector((state) => state.salesFinance.expenseCategories) || EMPTY_LIST;
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);

  const [tab, setTab] = useState('rows'); // 'rows' | 'matches' | 'brs'
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [bookItems, setBookItems] = useState([]);
  const [busy, setBusy] = useState(false);

  const [manualRow, setManualRow] = useState(null);
  const [manualBookKey, setManualBookKey] = useState('');

  const [editModal, setEditModal] = useState(null);
  const [editForm, setEditForm] = useState({ txnDate: '', description: '', rawReference: '', reason: '' });

  const [voucherModal, setVoucherModal] = useState(null);
  const [voucherForm, setVoucherForm] = useState({
    voucherType: 'EXPENSE',
    partyId: '',
    categoryId: '',
    counterAccountId: '',
    paymentMode: 'BANK_TRANSFER',
    description: '',
    remarks: '',
  });

  const [reprocessModal, setReprocessModal] = useState(false);
  const [reprocessForm, setReprocessForm] = useState({
    headerRowIndex: '0',
    dateCol: '0',
    descCol: '1',
    refCol: '2',
    debitCol: '3',
    creditCol: '4',
    balanceCol: '5',
    dateFormat: 'DMY',
    saveTemplateName: '',
    pdfPassword: '',
  });

  const [reasonDialog, setReasonDialog] = useState(null); // { type: 'ignore' | 'unmatch' | 'commit', id }

  const reloadAll = async () => {
    if (!id) return;
    const stmt = await dispatch(fetchBankStatementDetailThunk(id)).unwrap().catch(() => null);
    dispatch(fetchBankStatementRowsThunk({ id, pageSize: 200 }));
    if (can('bank.match.view')) dispatch(fetchBankMatchesThunk({ id }));
    if (stmt?.companyBankAccountId && can('bank.reports.view')) {
      dispatch(fetchReconciliationReportThunk({ bankAccountId: stmt.companyBankAccountId }));
      bankService.getBookItems({ bankAccountId: stmt.companyBankAccountId, pageSize: 200 }).then((r) => setBookItems(r.items || [])).catch(() => {});
    }
  };

  useEffect(() => {
    dispatch(fetchAccountsThunk({ pageSize: 100 }));
    dispatch(fetchExpenseCategoriesThunk({ isActive: 'true' }));
    if (can('vendors.view')) dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    if (can('customers.view')) dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    reloadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const counts = useMemo(() => {
    const c = { ALL: 0, UNMATCHED: 0, SUGGESTED: 0, MATCHED: 0, IGNORED: 0, VOUCHER_CREATED: 0 };
    rows.forEach((r) => {
      c.ALL += 1;
      if (c[r.matchStatus] !== undefined) c[r.matchStatus] += 1;
    });
    return c;
  }, [rows]);

  const visibleRows = useMemo(
    () => (statusFilter === 'ALL' ? rows : rows.filter((r) => r.matchStatus === statusFilter)),
    [rows, statusFilter]
  );

  const matchByRowId = useMemo(() => {
    const m = {};
    matches.forEach((mt) => {
      (mt.lines || []).forEach((l) => {
        if (l.bankStatementRowId) m[l.bankStatementRowId] = mt;
      });
      if (mt.bankRowId) m[mt.bankRowId] = mt;
    });
    return m;
  }, [matches]);

  if (!statement) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Loading bank statement...</p>
        <Button className="mt-3" onClick={() => navigate('/bank/statements')}>Back to Statements</Button>
      </div>
    );
  }

  const exportReport = () => {
    exportToExcel(
      `reconciliation-${statement.id}.xlsx`,
      [
        { key: 'txnDate', label: 'Date' },
        { key: 'description', label: 'Bank Description' },
        { key: 'rawReference', label: 'UTR/RRN' },
        { key: 'debitAmount', label: 'Debit (INR)' },
        { key: 'creditAmount', label: 'Credit (INR)' },
        { key: 'matchStatus', label: 'Status' },
      ],
      rows,
      true
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Bank Reconciliation — ${statement.originalName || 'Statement'}`}
        subtitle={`${statement.companyBankAccount?.label || statement.companyBankAccount?.bankName || ''} • Status: ${statement.status}`}
        badge={<Badge status={statement.status}>{statement.status}</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/bank/statements')}>Back</Button>
            <Button variant="outline" size="sm" icon={LuRefreshCw} onClick={reloadAll}>Refresh</Button>
            {can('bank.statements.upload') && (
              <Button variant="outline" size="sm" icon={LuSettings2} onClick={() => setReprocessModal(true)}>
                Map Columns / Reprocess
              </Button>
            )}
            {canAny(['bank.match.approve', 'bank.match.manual']) && (
              <Button
                size="sm"
                icon={LuSparkles}
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await dispatch(runBankMatchingThunk(statement.id)).unwrap();
                    await reloadAll();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Run Auto-Match
              </Button>
            )}
            {can('bank.statements.commit') && statement.status !== 'COMMITTED' && statement.status !== 'DISCARDED' && (
              <Button
                size="sm"
                icon={LuCheck}
                onClick={() => setReasonDialog({ type: 'commit', id: statement.id })}
              >
                Commit Statement
              </Button>
            )}
            <Button variant="secondary" size="sm" icon={LuDownload} onClick={exportReport}>CSV</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <StatCard label="Matched" value={counts.MATCHED} tone="success" />
        <StatCard label="Suggested" value={counts.SUGGESTED} tone="warning" />
        <StatCard label="Unmatched" value={counts.UNMATCHED} tone="info" />
        <StatCard label="Voucher Created" value={counts.VOUCHER_CREATED} tone="success" />
        <StatCard label="Ignored" value={counts.IGNORED} />
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { key: 'rows', label: 'Statement Rows', count: rows.length },
          { key: 'matches', label: 'Matches Queue', count: matches.length },
          { key: 'brs', label: 'BRS Statement Report' },
        ]}
      />

      {tab === 'rows' && (
        <>
          <div className="flex flex-wrap gap-2">
            {['ALL', 'UNMATCHED', 'SUGGESTED', 'MATCHED', 'VOUCHER_CREATED', 'IGNORED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  statusFilter === st ? 'bg-secondary text-secondary-fg border-secondary font-bold' : 'bg-surface text-main border-border'
                }`}
              >
                {st} ({counts[st]})
              </button>
            ))}
          </div>

          <div className="rounded-lg border border-border bg-surface overflow-x-auto shadow-xs">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-surface-alt border-b border-border">
                <tr>
                  <th className="p-2.5 text-left">Date</th>
                  <th className="p-2.5 text-left">Bank Narration &amp; Ref</th>
                  <th className="p-2.5 text-right">Debit (₹)</th>
                  <th className="p-2.5 text-right">Credit (₹)</th>
                  <th className="p-2.5 text-left">Status</th>
                  <th className="p-2.5 text-left">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {visibleRows.map((row) => {
                  const mt = matchByRowId[row.id];
                  const debit = rupeesStringToPaise(row.debitAmount);
                  const credit = rupeesStringToPaise(row.creditAmount);
                  return (
                    <tr key={row.id}>
                      <td className="p-2.5 whitespace-nowrap tabular-nums-slashed">{formatDate(row.txnDate)}</td>
                      <td className="p-2.5">
                        <p className="font-medium text-main">{row.description}</p>
                        <p className="text-[11px] text-muted tabular-nums-slashed">
                          Ref: {row.rawReference || row.extractedUtr || row.extractedRrn || '—'}
                          {row.isDuplicate ? ' • DUPLICATE' : ''}
                        </p>
                      </td>
                      <td className="p-2.5 text-right tabular-nums-slashed">{debit ? formatINR(debit) : '—'}</td>
                      <td className="p-2.5 text-right tabular-nums-slashed font-bold text-success">{credit ? formatINR(credit) : '—'}</td>
                      <td className="p-2.5"><Badge status={row.matchStatus}>{row.matchStatus}</Badge></td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap gap-1">
                          {can('bank.match.approve') && mt && mt.status === 'SUGGESTED' && (
                            <>
                              <Button
                                size="xs"
                                icon={LuCircleCheck}
                                onClick={async () => {
                                  await dispatch(approveBankMatchThunk(mt.id)).unwrap();
                                  await reloadAll();
                                }}
                              >
                                Approve Match
                              </Button>
                              <Button
                                size="xs"
                                variant="ghost"
                                icon={LuCircleX}
                                onClick={async () => {
                                  await dispatch(rejectBankMatchThunk({ matchId: mt.id })).unwrap();
                                  await reloadAll();
                                }}
                              />
                            </>
                          )}
                          {can('bank.unmatch') && mt && mt.status === 'APPROVED' && (
                            <Button
                              size="xs"
                              variant="outline"
                              icon={LuUnlink}
                              onClick={() => setReasonDialog({ type: 'unmatch', id: mt.id })}
                            >
                              Unmatch
                            </Button>
                          )}
                          {can('bank.match.manual') && row.matchStatus === 'UNMATCHED' && (
                            <Button
                              size="xs"
                              variant="outline"
                              icon={LuLink}
                              onClick={() => {
                                setManualRow(row);
                                setManualBookKey(bookItems[0] ? `${bookItems[0].bookEntityType}:${bookItems[0].bookEntityId}` : '');
                              }}
                            >
                              Match
                            </Button>
                          )}
                          {can('bank.voucher.create') && row.matchStatus === 'UNMATCHED' && (
                            <Button
                              size="xs"
                              variant="outline"
                              icon={LuPlus}
                              onClick={() => {
                                const isCredit = Number(row.creditAmount || 0) > 0;
                                setVoucherForm({
                                  voucherType: isCredit ? 'RECEIPT' : 'EXPENSE',
                                  partyId: isCredit ? customers[0]?.id || '' : vendors[0]?.id || '',
                                  categoryId: expenseCategories[0]?.id || '',
                                  counterAccountId: ledgerAccounts[0]?.id || '',
                                  paymentMode: 'BANK_TRANSFER',
                                  description: row.description || '',
                                  remarks: `Created from bank row ${formatDate(row.txnDate)}`,
                                });
                                setVoucherModal(row);
                              }}
                            >
                              Create Voucher
                            </Button>
                          )}
                          {can('bank.rows.edit') && row.matchStatus !== 'MATCHED' && (
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={LuPencil}
                              onClick={() => {
                                setEditForm({
                                  txnDate: row.txnDate || '',
                                  description: row.description || '',
                                  rawReference: row.rawReference || '',
                                  reason: '',
                                });
                                setEditModal(row);
                              }}
                              title="Edit row"
                            />
                          )}
                          {can('bank.rows.ignore') && row.matchStatus === 'UNMATCHED' && (
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={LuBan}
                              onClick={() => setReasonDialog({ type: 'ignore', id: row.id })}
                              title="Ignore row"
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {visibleRows.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center text-muted">No rows match the selected filter.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'matches' && (
        <Card title="Statement Matches Queue">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-border">
              <thead className="bg-surface-alt">
                <tr>
                  <th className="border border-border p-2 text-left">Type</th>
                  <th className="border border-border p-2 text-left">Score / Reason</th>
                  <th className="border border-border p-2 text-right">Matched Amount</th>
                  <th className="border border-border p-2 text-left">Status</th>
                  <th className="border border-border p-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {matches.map((mt) => (
                  <tr key={mt.id}>
                    <td className="border border-border p-2 font-semibold">{mt.matchType}</td>
                    <td className="border border-border p-2">{mt.reason || `Confidence: ${mt.confidenceScore ?? '—'}`}</td>
                    <td className="border border-border p-2 text-right tabular-nums-slashed font-bold">{formatINR(rupeesStringToPaise(mt.matchedAmount || mt.totalAmount))}</td>
                    <td className="border border-border p-2"><Badge status={mt.status}>{mt.status}</Badge></td>
                    <td className="border border-border p-2 text-right">
                      {can('bank.match.approve') && mt.status === 'SUGGESTED' && (
                        <div className="inline-flex gap-1">
                          <Button size="xs" onClick={async () => { await dispatch(approveBankMatchThunk(mt.id)).unwrap(); reloadAll(); }}>Approve</Button>
                          <Button size="xs" variant="ghost" onClick={async () => { await dispatch(rejectBankMatchThunk({ matchId: mt.id })).unwrap(); reloadAll(); }}>Reject</Button>
                        </div>
                      )}
                      {can('bank.unmatch') && mt.status === 'APPROVED' && (
                        <Button size="xs" variant="outline" onClick={() => setReasonDialog({ type: 'unmatch', id: mt.id })}>Unmatch</Button>
                      )}
                    </td>
                  </tr>
                ))}
                {matches.length === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-muted">No matches recorded yet. Click Run Auto-Match above.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'brs' && brs && (
        <Card title={`Bank Reconciliation Statement (BRS) — As On ${formatDate(brs.asOnDate)}`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <dl className="space-y-2 rounded border border-border p-3">
              <div className="flex justify-between"><dt className="text-muted">Ledger Book Balance</dt><dd className="font-bold tabular-nums-slashed">{formatINR(rupeesStringToPaise(brs.bookBalance))}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Add: Unreconciled Bank Credits</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(brs.unmatchedBankCreditsTotal || 0))}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Less: Unpresented Receipts/Credits</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(brs.unpresentedBookDebitsTotal || 0))}</dd></div>
              <div className="flex justify-between border-t border-border pt-2 font-bold text-accent">
                <dt>Statement Closing Balance</dt>
                <dd className="tabular-nums-slashed">{brs.statementBalance !== null ? formatINR(rupeesStringToPaise(brs.statementBalance)) : 'N/A'}</dd>
              </div>
              {brs.difference !== null && brs.difference !== undefined && (
                <div className="flex justify-between font-semibold">
                  <dt>Reconciliation Difference</dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(brs.difference))}</dd>
                </div>
              )}
            </dl>
            <div className="rounded border border-border p-3 space-y-2">
              <p className="font-bold text-main">Unreconciled Book Items ({brs.unreconciledBookItems?.length || 0})</p>
              <p className="text-muted">Unmatched Bank Rows ({brs.unmatchedBankRows?.length || 0})</p>
            </div>
          </div>
        </Card>
      )}

      {/* Manual Match Modal */}
      <Modal open={Boolean(manualRow)} onClose={() => setManualRow(null)} title="Manual Bank Match" size="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!manualBookKey || !manualRow) return;
            const [bookEntityType, bookEntityId] = manualBookKey.split(':');
            setBusy(true);
            try {
              await dispatch(
                manualBankMatchThunk({
                  statementId: statement.id,
                  bankRowIds: [manualRow.id],
                  bookItems: [{ bookEntityType, bookEntityId }],
                })
              ).unwrap();
              setManualRow(null);
              await reloadAll();
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-3"
        >
          {manualRow && (
            <div className="rounded bg-surface-alt p-3 text-xs">
              <p className="font-bold">{manualRow.description}</p>
              <p className="text-muted mt-1">
                {Number(manualRow.creditAmount) > 0 ? `Credit ₹${manualRow.creditAmount}` : `Debit ₹${manualRow.debitAmount}`} • Ref {manualRow.rawReference || '—'}
              </p>
            </div>
          )}
          <Select
            label="Unreconciled Book Item"
            required
            value={manualBookKey}
            onChange={(e) => setManualBookKey(e.target.value)}
            options={bookItems.map((b) => ({
              value: `${b.bookEntityType}:${b.bookEntityId}`,
              label: `${b.voucherNumber} (${b.bookEntityType}) — ${b.partyName || ''} — ₹${b.amount}`,
            }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setManualRow(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Approve Match</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Row Modal */}
      <Modal open={Boolean(editModal)} onClose={() => setEditModal(null)} title="Edit Statement Row" size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await dispatch(editBankRowThunk({ rowId: editModal.id, ...editForm })).unwrap();
            setEditModal(null);
            reloadAll();
          }}
          className="space-y-3"
        >
          <Input label="Txn Date" type="date" value={editForm.txnDate} onChange={(e) => setEditForm({ ...editForm, txnDate: e.target.value })} />
          <Input label="Description" required value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
          <Input label="UTR / Reference" value={editForm.rawReference} onChange={(e) => setEditForm({ ...editForm, rawReference: e.target.value })} />
          <Input label="Audit Reason" required value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditModal(null)}>Cancel</Button>
            <Button type="submit">Save Row</Button>
          </div>
        </form>
      </Modal>

      {/* Create Voucher from Bank Row Modal */}
      <Modal open={Boolean(voucherModal)} onClose={() => setVoucherModal(null)} title="Create Accounting Voucher from Bank Row" size="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await dispatch(
              createVoucherFromBankRowThunk({
                rowId: voucherModal.id,
                voucherType: voucherForm.voucherType,
                partyId: voucherForm.voucherType === 'RECEIPT' || voucherForm.voucherType === 'PAYMENT' ? voucherForm.partyId || undefined : undefined,
                categoryId: voucherForm.voucherType === 'EXPENSE' ? voucherForm.categoryId || undefined : undefined,
                counterAccountId: voucherForm.voucherType === 'CONTRA' || voucherForm.voucherType === 'MANUAL_JOURNAL' ? voucherForm.counterAccountId || undefined : undefined,
                paymentMode: voucherForm.paymentMode,
                description: voucherForm.description,
                remarks: voucherForm.remarks,
              })
            ).unwrap();
            setVoucherModal(null);
            reloadAll();
          }}
          className="space-y-3"
        >
          <Select
            label="Voucher Type"
            value={voucherForm.voucherType}
            onChange={(e) => setVoucherForm({ ...voucherForm, voucherType: e.target.value })}
            options={['RECEIPT', 'PAYMENT', 'EXPENSE', 'CONTRA', 'MANUAL_JOURNAL']}
          />
          {(voucherForm.voucherType === 'RECEIPT' || voucherForm.voucherType === 'PAYMENT') && (
            <Select
              label={voucherForm.voucherType === 'RECEIPT' ? 'Customer' : 'Vendor'}
              required
              value={voucherForm.partyId}
              onChange={(e) => setVoucherForm({ ...voucherForm, partyId: e.target.value })}
              options={(voucherForm.voucherType === 'RECEIPT' ? customers : vendors).map((p) => ({ value: p.id, label: p.name }))}
            />
          )}
          {voucherForm.voucherType === 'EXPENSE' && (
            <Select
              label="Expense Category"
              required
              value={voucherForm.categoryId}
              onChange={(e) => setVoucherForm({ ...voucherForm, categoryId: e.target.value })}
              options={expenseCategories.map((c) => ({ value: c.id, label: c.name }))}
            />
          )}
          {(voucherForm.voucherType === 'CONTRA' || voucherForm.voucherType === 'MANUAL_JOURNAL') && (
            <Select
              label="Counter Ledger Account"
              required
              value={voucherForm.counterAccountId}
              onChange={(e) => setVoucherForm({ ...voucherForm, counterAccountId: e.target.value })}
              options={ledgerAccounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))}
            />
          )}
          <Input label="Description" value={voucherForm.description} onChange={(e) => setVoucherForm({ ...voucherForm, description: e.target.value })} />
          <Input label="Remarks" value={voucherForm.remarks} onChange={(e) => setVoucherForm({ ...voucherForm, remarks: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setVoucherModal(null)}>Cancel</Button>
            <Button type="submit">Create &amp; Match Voucher</Button>
          </div>
        </form>
      </Modal>

      {/* Column Mapping / Reprocess Modal */}
      <Modal open={reprocessModal} onClose={() => setReprocessModal(false)} title="Column Mapping & Reprocess Statement" size="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await dispatch(
              reprocessBankStatementThunk({
                id: statement.id,
                headerRowIndex: Number(reprocessForm.headerRowIndex) || 0,
                columnMapping: {
                  txnDate: Number(reprocessForm.dateCol) || 0,
                  description: Number(reprocessForm.descCol) || 1,
                  rawReference: Number(reprocessForm.refCol) || 2,
                  debitAmount: Number(reprocessForm.debitCol) || 3,
                  creditAmount: Number(reprocessForm.creditCol) || 4,
                  runningBalance: Number(reprocessForm.balanceCol) || 5,
                },
                dateFormat: reprocessForm.dateFormat,
                saveTemplateName: reprocessForm.saveTemplateName.trim() || undefined,
                pdfPassword: reprocessForm.pdfPassword.trim() || undefined,
              })
            ).unwrap();
            setReprocessModal(false);
            reloadAll();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-3 gap-2">
            <Input label="Header Row #" type="number" value={reprocessForm.headerRowIndex} onChange={(e) => setReprocessForm({ ...reprocessForm, headerRowIndex: e.target.value })} />
            <Input label="Date Col #" type="number" value={reprocessForm.dateCol} onChange={(e) => setReprocessForm({ ...reprocessForm, dateCol: e.target.value })} />
            <Input label="Narration Col #" type="number" value={reprocessForm.descCol} onChange={(e) => setReprocessForm({ ...reprocessForm, descCol: e.target.value })} />
            <Input label="Ref/UTR Col #" type="number" value={reprocessForm.refCol} onChange={(e) => setReprocessForm({ ...reprocessForm, refCol: e.target.value })} />
            <Input label="Debit Col #" type="number" value={reprocessForm.debitCol} onChange={(e) => setReprocessForm({ ...reprocessForm, debitCol: e.target.value })} />
            <Input label="Credit Col #" type="number" value={reprocessForm.creditCol} onChange={(e) => setReprocessForm({ ...reprocessForm, creditCol: e.target.value })} />
            <Input label="Balance Col #" type="number" value={reprocessForm.balanceCol} onChange={(e) => setReprocessForm({ ...reprocessForm, balanceCol: e.target.value })} />
            <Select label="Date Format" options={['DMY', 'MDY']} value={reprocessForm.dateFormat} onChange={(e) => setReprocessForm({ ...reprocessForm, dateFormat: e.target.value })} />
            <Input label="Save As Template" placeholder="Optional name" value={reprocessForm.saveTemplateName} onChange={(e) => setReprocessForm({ ...reprocessForm, saveTemplateName: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setReprocessModal(false)}>Cancel</Button>
            <Button type="submit">Reprocess Statement</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(reasonDialog)}
        onClose={() => setReasonDialog(null)}
        onConfirm={async (reason) => {
          if (reasonDialog.type === 'ignore') await dispatch(ignoreBankRowThunk({ rowId: reasonDialog.id, reason })).unwrap();
          else if (reasonDialog.type === 'unmatch') await dispatch(unmatchBankMatchThunk({ matchId: reasonDialog.id, reason })).unwrap();
          else if (reasonDialog.type === 'commit') await dispatch(commitBankStatementThunk(reasonDialog.id)).unwrap();
          setReasonDialog(null);
          reloadAll();
        }}
        title={
          reasonDialog?.type === 'ignore'
            ? 'Ignore Bank Row'
            : reasonDialog?.type === 'unmatch'
            ? 'Unmatch & Unreconcile'
            : 'Commit Bank Statement'
        }
        message={
          reasonDialog?.type === 'commit'
            ? 'Finalize this statement reconciliation?'
            : 'Provide audit reason (min 3 characters).'
        }
        confirmLabel="Confirm"
        confirmVariant={reasonDialog?.type === 'unmatch' ? 'danger' : 'primary'}
        requireReason={reasonDialog?.type !== 'commit'}
      />
    </div>
  );
}
