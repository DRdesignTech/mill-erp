import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuTrash2, LuCircleAlert } from 'react-icons/lu';
import { saveJournalVoucherThunk } from '@/store/slices/accountingSlice';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function JournalVouchersPage() {
  const dispatch = useDispatch();
  const vouchers = useSelector((state) => state.accounting.journalVouchers);
  const accounts = useSelector((state) => state.accounting.accounts);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, setSort } = useTableFilters({ pageSize: 12 });

  const [open, setOpen] = useState(false);
  const [voucherType, setVoucherType] = useState('Journal');
  const [date, setDate] = useState(TODAY_ISO);
  const [narration, setNarration] = useState('');
  const [lines, setLines] = useState([
    { accountId: accounts[0]?.id || '', debitRupees: '10000', creditRupees: '0' },
    { accountId: accounts[1]?.id || '', debitRupees: '0', creditRupees: '10000' },
  ]);
  const [saving, setSaving] = useState(false);

  const totalDr = lines.reduce((s, l) => s + toPaise(l.debitRupees || 0), 0);
  const totalCr = lines.reduce((s, l) => s + toPaise(l.creditRupees || 0), 0);
  const isBalanced = totalDr > 0 && totalDr === totalCr;

  const handleSave = async (e) => {
    e.preventDefault();
    if (!isBalanced || !narration.trim()) return;
    setSaving(true);
    try {
      const saved = await dispatch(
        saveJournalVoucherThunk({
          voucherType,
          date,
          narration: narration.trim(),
          status: 'Approved',
          lines: lines.map((l) => ({
            accountId: l.accountId,
            debitPaise: toPaise(l.debitRupees || 0),
            creditPaise: toPaise(l.creditRupees || 0),
          })),
          createdBy: currentUser?.id,
          approvedBy: currentUser?.id,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: voucherType, action: 'Posted', details: `Posted ${saved.voucherNumber} (${formatINR(totalDr)})` }));
      dispatch(pushToast({ type: 'success', message: `${saved.voucherNumber} posted.` }));
      setOpen(false);
      setNarration('');
    } finally {
      setSaving(false);
    }
  };

  const jvCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    jvCol({ key: 'voucherNumber', label: 'Voucher #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber}</span> }),
    jvCol({ key: 'voucherType', label: 'Type', sortable: true }),
    jvCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    jvCol({ key: 'narration', label: 'Narration', render: (r) => renderTruncated(r.narration, 'max-w-[180px] lg:max-w-[220px] xl:max-w-[380px] 2xl:max-w-[520px]') }),
    jvCol({
      key: 'amount',
      label: 'Amount',
      align: 'right',
      sortable: true,
      sortValue: (r) => (r.lines || []).reduce((s, l) => s + (l.debitPaise || 0), 0),
      cellClassName: 'tabular-nums-slashed font-medium',
      render: (r) => formatINR((r.lines || []).reduce((s, l) => s + (l.debitPaise || 0), 0)),
    }),
    jvCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
  ];

  return (
    <div>
      <PageHeader
        title="Journal & Contra Vouchers"
        subtitle="Manual adjustments and cash/bank contra transfers (enforces Debit = Credit)"
        actions={<Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>New Journal / Contra</Button>}
      />

      <DataTable
        columns={columns}
        data={vouchers}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="vouchers"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-journal-vouchers"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Create Journal / Contra Voucher" size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select label="Voucher Type" options={['Journal', 'Contra']} value={voucherType} onChange={(e) => setVoucherType(e.target.value)} />
            <Input label="Date" required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <Input label="Narration" required value={narration} onChange={(e) => setNarration(e.target.value)} placeholder="Description of entry..." />
          </div>

          <div className="rounded-lg border border-border overflow-hidden">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-surface-alt border-b border-border">
                <tr>
                  <th className="p-2 text-left">Account Ledger</th>
                  <th className="p-2 text-right w-32">Debit (₹)</th>
                  <th className="p-2 text-right w-32">Credit (₹)</th>
                  <th className="p-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <Select
                        size="sm"
                        value={l.accountId}
                        options={accounts
                          .filter((a) => (voucherType === 'Contra' ? a.subGroup === 'Cash & Bank' : true))
                          .map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))}
                        onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, accountId: e.target.value } : x)))}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={l.debitRupees}
                        onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, debitRupees: e.target.value, creditRupees: '0' } : x)))}
                        className="w-full h-8 rounded border border-border bg-surface px-2 text-right tabular-nums-slashed"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={l.creditRupees}
                        onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, creditRupees: e.target.value, debitRupees: '0' } : x)))}
                        className="w-full h-8 rounded border border-border bg-surface px-2 text-right tabular-nums-slashed"
                      />
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        disabled={lines.length <= 2}
                        onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                        className="text-muted hover:text-danger disabled:opacity-30 cursor-pointer"
                      >
                        <LuTrash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-surface-alt border-t border-border font-bold">
                <tr>
                  <td className="p-2">Totals</td>
                  <td className="p-2 text-right tabular-nums-slashed">{formatINR(totalDr)}</td>
                  <td className="p-2 text-right tabular-nums-slashed">{formatINR(totalCr)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex items-center justify-between">
            <Button type="button" size="xs" variant="outline" icon={LuPlus} onClick={() => setLines([...lines, { accountId: accounts[0]?.id || '', debitRupees: '0', creditRupees: '0' }])}>
              Add Line
            </Button>
            {!isBalanced && (
              <span className="inline-flex items-center gap-1 text-xs text-danger font-medium">
                <LuCircleAlert className="h-4 w-4" /> Debit must equal Credit to save
              </span>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={!isBalanced} loading={saving}>Post Voucher</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
