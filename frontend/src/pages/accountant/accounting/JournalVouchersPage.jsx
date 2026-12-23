import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import {
  LuPlus,
  LuTrash2,
  LuCircleAlert,
  LuEye,
  LuRotateCcw,
  LuLock,
  LuRefreshCw,
} from 'react-icons/lu';
import {
  fetchJournalEntriesThunk,
  fetchJournalDetailThunk,
  saveJournalVoucherThunk,
  reverseJournalEntryThunk,
  fetchAccountsThunk,
  fetchAccountingSettingsThunk,
} from '@/store/slices/accountingSlice';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import {
  vendorsSelectors,
  customersSelectors,
  transportersSelectors,
} from '@/store/slices/mastersSlice';
import { rupeesStringToPaise } from '@/services/accountingService';
import { usePermission } from '@/hooks/usePermission';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import ModalLoader from '@/components/ui/ModalLoader';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const EMPTY_LIST = [];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VOUCHER_TYPE_OPTIONS = [
  { value: '', label: 'All Types' },
  { value: 'MANUAL_JOURNAL', label: 'Manual Adjustment' },
  { value: 'CONTRA', label: 'Cash ↔ Bank Transfer' },
  { value: 'OPENING_BALANCE', label: 'Starting Balance' },
  { value: 'REVERSAL', label: 'Cancelled / Reversed' },
  { value: 'PURCHASE', label: 'Purchase Bill' },
  { value: 'PURCHASE_RETURN', label: 'Purchase Return' },
  { value: 'SALES_INVOICE', label: 'Sales Bill' },
  { value: 'SALES_RETURN', label: 'Sales Return' },
  { value: 'RECEIPT', label: 'Customer Payment In' },
  { value: 'PAYMENT', label: 'Vendor Payment Out' },
  { value: 'EXPENSE', label: 'Expense Bill' },
];

export default function JournalVouchersPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const journalEntries = useSelector((state) => state.accounting.journalEntries) ?? EMPTY_LIST;
  const journalMeta = useSelector((state) => state.accounting.journalMeta);
  const selectedJournal = useSelector((state) => state.accounting.selectedJournal);
  const ledgerAccounts = useSelector((state) => state.accounting.ledgerAccounts) ?? EMPTY_LIST;
  const accountingSettings = useSelector((state) => state.accounting.accountingSettings);
  const loading = useSelector((state) => state.accounting.loading);

  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);
  const transporters = useSelector(transportersSelectors.selectAll);

  // Filters & Pagination
  const [filterType, setFilterType] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [filterSearch, setFilterSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  // Create Voucher Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [voucherType, setVoucherType] = useState('MANUAL_JOURNAL');
  const [entryDate, setEntryDate] = useState(TODAY_ISO);
  const [narration, setNarration] = useState('');
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Detail & Reverse Modals
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState(null);
  const [reversalDate, setReversalDate] = useState(TODAY_ISO);
  const [reversalReason, setReversalReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reverseError, setReverseError] = useState('');

  const loadList = () => {
    dispatch(
      fetchJournalEntriesThunk({
        page,
        pageSize,
        voucherType: filterType || undefined,
        from: filterFrom || undefined,
        to: filterTo || undefined,
        q: filterSearch.trim() || undefined,
      })
    );
  };

  useEffect(() => {
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, filterType, filterFrom, filterTo]);

  useEffect(() => {
    dispatch(fetchAccountsThunk({ pageSize: 100 }));
    if (can('accounting.periods.view')) {
      dispatch(fetchAccountingSettingsThunk());
    }
    if (can('vendors.view')) {
      dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
      dispatch(fetchPartiesThunk({ type: 'TRANSPORTER', pageSize: 100 }));
    }
    if (can('customers.view')) {
      dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canPostControl = can('accounting.journal.control');

  const eligibleJournalAccounts = useMemo(
    () =>
      ledgerAccounts.filter((a) => {
        if (a.isActive === false) return false;
        if (a.controlType !== 'NONE') return canPostControl;
        return a.allowManualPosting !== false;
      }),
    [ledgerAccounts, canPostControl]
  );

  const cashBankAccounts = useMemo(
    () =>
      ledgerAccounts.filter(
        (a) =>
          a.isActive !== false &&
          (a.code === '1001' || a.group?.code === 'BANK' || Boolean(a.companyBankAccountId))
      ),
    [ledgerAccounts]
  );

  const activeAccountOptions =
    voucherType === 'CONTRA' ? cashBankAccounts : eligibleJournalAccounts;

  const accountById = useMemo(() => {
    const map = {};
    ledgerAccounts.forEach((a) => {
      map[a.id] = a;
    });
    return map;
  }, [ledgerAccounts]);

  const uuidVendorsAndTransporters = useMemo(
    () =>
      [...vendors, ...transporters]
        .filter((p) => UUID_REGEX.test(p.id))
        .map((p) => ({ value: p.id, label: `${p.code ? `${p.code} · ` : ''}${p.name}` })),
    [vendors, transporters]
  );

  const uuidCustomers = useMemo(
    () =>
      customers
        .filter((c) => UUID_REGEX.test(c.id))
        .map((c) => ({ value: c.id, label: `${c.code ? `${c.code} · ` : ''}${c.name}` })),
    [customers]
  );

  const openCreateModal = () => {
    setFormError('');
    const pool = voucherType === 'CONTRA' ? cashBankAccounts : eligibleJournalAccounts;
    setLines([
      { accountId: pool[0]?.id || '', partyId: '', debitRupees: '', creditRupees: '0', narration: '' },
      { accountId: pool[1]?.id || pool[0]?.id || '', partyId: '', debitRupees: '0', creditRupees: '', narration: '' },
    ]);
    setNarration('');
    setEntryDate(TODAY_ISO);
    setCreateOpen(true);
  };

  const handleVoucherTypeChange = (nextType) => {
    setVoucherType(nextType);
    const pool = nextType === 'CONTRA' ? cashBankAccounts : eligibleJournalAccounts;
    setLines([
      { accountId: pool[0]?.id || '', partyId: '', debitRupees: '', creditRupees: '0', narration: '' },
      { accountId: pool[1]?.id || pool[0]?.id || '', partyId: '', debitRupees: '0', creditRupees: '', narration: '' },
    ]);
  };

  const totalDr = lines.reduce((s, l) => s + toPaise(l.debitRupees || 0), 0);
  const totalCr = lines.reduce((s, l) => s + toPaise(l.creditRupees || 0), 0);
  const isBalanced = totalDr > 0 && totalDr === totalCr;

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!isBalanced || !narration.trim()) {
      setFormError('Narration is required and Debit must equal Credit.');
      return;
    }

    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const acc = accountById[l.accountId];
      if (!l.accountId) {
        setFormError(`Line ${i + 1}: Please select an account.`);
        return;
      }
      if (acc?.controlType && acc.controlType !== 'NONE' && !l.partyId) {
        setFormError(`Line ${i + 1}: "${acc.name}" is a control account and requires a party.`);
        return;
      }
      const dr = Number(l.debitRupees || 0);
      const cr = Number(l.creditRupees || 0);
      if ((dr > 0 && cr > 0) || (dr <= 0 && cr <= 0)) {
        setFormError(`Line ${i + 1}: Enter either a Debit OR a Credit amount (> 0).`);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        voucherType,
        entryDate,
        narration: narration.trim(),
        lines: lines.map((l) => {
          const dr = Number(l.debitRupees || 0);
          const cr = Number(l.creditRupees || 0);
          const acc = accountById[l.accountId];
          return {
            accountId: l.accountId,
            ...(acc?.controlType && acc.controlType !== 'NONE' && l.partyId
              ? { partyId: l.partyId }
              : {}),
            debit: dr > 0 ? dr.toFixed(2) : '0.00',
            credit: cr > 0 ? cr.toFixed(2) : '0.00',
            ...(l.narration?.trim() ? { narration: l.narration.trim() } : {}),
          };
        }),
      };

      const saved = await dispatch(saveJournalVoucherThunk(payload)).unwrap();
      dispatch(
        pushToast({
          type: 'success',
          title: 'Voucher Posted',
          message: `${saved.entryNumber}${saved.sourceNumber ? ` (${saved.sourceNumber})` : ''} posted.`,
        })
      );
      setCreateOpen(false);
      loadList();
    } catch (err) {
      setFormError(err.message || 'Failed to post voucher.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDetail = async (id) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      await dispatch(fetchJournalDetailThunk(id)).unwrap();
    } catch (err) {
      setDetailOpen(false);
      if (err?.status === 403 || err?.code === 'FORBIDDEN' || /Missing required permission/i.test(err?.message || '')) {
        navigate('/403');
        return;
      }
      dispatch(pushToast({ type: 'error', title: 'Error', message: err.message }));
    } finally {
      setDetailLoading(false);
    }
  };

  const openReverseModal = (entry) => {
    setReverseTarget(entry);
    setReversalDate(TODAY_ISO);
    setReversalReason('');
    setReverseError('');
    setReverseOpen(true);
  };

  const handleReverseSubmit = async (e) => {
    e.preventDefault();
    setReverseError('');
    if (reversalReason.trim().length < 3) {
      setReverseError('Please enter a reason (at least 3 characters).');
      return;
    }
    setReversing(true);
    try {
      const res = await dispatch(
        reverseJournalEntryThunk({
          id: reverseTarget.id,
          reversalDate,
          reason: reversalReason.trim(),
        })
      ).unwrap();
      dispatch(
        pushToast({
          type: 'success',
          title: 'Entry Reversed',
          message: `Created reversal entry ${res.entryNumber}.`,
        })
      );
      setReverseOpen(false);
      if (detailOpen && selectedJournal?.id === reverseTarget.id) {
        dispatch(fetchJournalDetailThunk(reverseTarget.id));
      }
      loadList();
    } catch (err) {
      setReverseError(err.message || 'Unable to reverse entry.');
    } finally {
      setReversing(false);
    }
  };

  const jvCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    jvCol({
      key: 'entryNumber',
      label: 'Entry #',
      render: (r) => (
        <button
          type="button"
          onClick={() => handleOpenDetail(r.id)}
          className="font-bold tabular-nums-slashed text-accent hover:underline cursor-pointer"
        >
          {r.entryNumber}
        </button>
      ),
    }),
    jvCol({
      key: 'sourceNumber',
      label: 'Voucher #',
      render: (r) => renderTruncated(r.sourceNumber || '—', 'max-w-[75px] xl:max-w-[120px] 2xl:max-w-[160px] text-muted tabular-nums-slashed'),
    }),
    jvCol({
      key: 'voucherType',
      label: 'Type',
      render: (r) => (
        <Badge tone={r.voucherType === 'REVERSAL' ? 'warning' : 'neutral'} className={COMPACT_BADGE}>
          {r.voucherType}
        </Badge>
      ),
    }),
    jvCol({
      key: 'entryDate',
      label: 'Date',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDate(r.entryDate),
    }),
    jvCol({
      key: 'narration',
      label: 'Narration',
      render: (r) => renderTruncated(r.narration, 'max-w-[95px] xl:max-w-[200px] 2xl:max-w-[340px]'),
    }),
    jvCol({
      key: 'totalAmount',
      label: 'Amount',
      align: 'right',
      cellClassName: 'tabular-nums-slashed font-medium',
      render: (r) => formatINR(rupeesStringToPaise(r.totalAmount)),
    }),
    jvCol({
      key: 'status',
      label: 'Status',
      render: (r) =>
        r.isReversed ? (
          <Badge tone="danger" className={`${COMPACT_BADGE} max-w-[95px] xl:max-w-[160px] truncate`} title={`Reversed${r.reversedByEntryNumber ? ` (${r.reversedByEntryNumber})` : ''}`}>
            Reversed{r.reversedByEntryNumber ? ` (${r.reversedByEntryNumber})` : ''}
          </Badge>
        ) : r.reversesEntryId ? (
          <Badge tone="warning" className={COMPACT_BADGE}>Reversal Entry</Badge>
        ) : (
          <Badge tone="success" className={COMPACT_BADGE}>Posted</Badge>
        ),
    }),
    jvCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => handleOpenDetail(r.id)}
            className="p-1 text-muted hover:text-main cursor-pointer"
            title="View Voucher Lines"
          >
            <LuEye className="h-3.5 w-3.5" />
          </button>
          {can('accounting.journal.reverse') && !r.isReversed && !r.reversesEntryId && (
            <button
              type="button"
              onClick={() => openReverseModal(r)}
              className="p-1 text-muted hover:text-danger cursor-pointer"
              title="Reverse Voucher"
            >
              <LuRotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ),
    }),
  ];

  const totalCount = journalMeta?.total ?? journalEntries.length;

  return (
    <div>
      <PageHeader
        title="Manual Entries & Cash/Bank Transfers"
        subtitle="Record adjustments or move money between cash and bank — both sides always stay equal"
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} onClick={loadList} disabled={loading}>
              Refresh
            </Button>
            {can('accounting.journal.create') && (
              <Button size="sm" icon={LuPlus} onClick={openCreateModal}>
                New Journal / Contra
              </Button>
            )}
          </div>
        }
      />

      {accountingSettings?.lockDate && (
        <div className="mb-4 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-warning flex items-center gap-2">
          <LuLock className="h-4 w-4 shrink-0" />
          <span>
            Books are locked up to <strong>{formatDate(accountingSettings.lockDate)}</strong>. Posting
            or reversing on or before this date will be rejected.
          </span>
        </div>
      )}

      {/* Filter Bar */}
      <Card className="mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <Input
            label="Search Narration / #"
            placeholder="JV/, JRN/, narration..."
            value={filterSearch}
            onChange={(e) => setFilterSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                loadList();
              }
            }}
          />
          <Select
            label="Voucher Type"
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value);
              setPage(1);
            }}
            options={VOUCHER_TYPE_OPTIONS}
          />
          <Input
            label="From Date"
            type="date"
            value={filterFrom}
            onChange={(e) => {
              setFilterFrom(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="To Date"
            type="date"
            value={filterTo}
            onChange={(e) => {
              setFilterTo(e.target.value);
              setPage(1);
            }}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPage(1);
                loadList();
              }}
            >
              Apply
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFilterType('');
                setFilterFrom('');
                setFilterTo('');
                setFilterSearch('');
                setPage(1);
              }}
            >
              Reset
            </Button>
          </div>
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={journalEntries}
        serverSide
        total={totalCount}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        pageSizeOptions={[10, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="vouchers"
        loading={loading}
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-journal-vouchers"
      />

      {/* Create Journal / Contra Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Post Manual Journal / Contra Voucher"
        size="xl"
      >
        <form onSubmit={handleSave} className="space-y-3">
          {formError && (
            <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Voucher Type"
              value={voucherType}
              onChange={(e) => handleVoucherTypeChange(e.target.value)}
              options={[
                { value: 'MANUAL_JOURNAL', label: 'Manual Journal (JV)' },
                { value: 'CONTRA', label: 'Contra — Cash/Bank Transfer (CV)' },
              ]}
            />
            <Input
              label="Entry Date"
              required
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
            />
            <Input
              label="Narration"
              required
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              placeholder="Description of entry..."
            />
          </div>

          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-surface-alt border-b border-border">
                <tr>
                  <th className="p-2 text-left min-w-[200px]">Account Ledger</th>
                  <th className="p-2 text-left min-w-[150px]">Party (if Control A/c)</th>
                  <th className="p-2 text-left min-w-[140px]">Narration</th>
                  <th className="p-2 text-right w-28">Debit (₹)</th>
                  <th className="p-2 text-right w-28">Credit (₹)</th>
                  <th className="p-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {lines.map((l, idx) => {
                  const selectedAcc = accountById[l.accountId];
                  const ctrlType = selectedAcc?.controlType || 'NONE';
                  const partyOptions =
                    ctrlType === 'DEBTORS'
                      ? uuidCustomers
                      : ctrlType === 'CREDITORS'
                        ? uuidVendorsAndTransporters
                        : [];

                  return (
                    <tr key={idx}>
                      <td className="p-2">
                        <Select
                          size="sm"
                          value={l.accountId}
                          options={activeAccountOptions.map((a) => ({
                            value: a.id,
                            label: `${a.code} — ${a.name}${a.controlType !== 'NONE' ? ` [${a.controlType}]` : ''}`,
                          }))}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setLines((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, accountId: nextId, partyId: '' } : x
                              )
                            );
                          }}
                        />
                      </td>
                      <td className="p-2">
                        {ctrlType !== 'NONE' ? (
                          <Select
                            size="sm"
                            value={l.partyId}
                            placeholder={`Select ${ctrlType === 'DEBTORS' ? 'Customer' : 'Vendor'}...`}
                            options={[
                              { value: '', label: `-- Select ${ctrlType === 'DEBTORS' ? 'Customer' : 'Vendor'} --` },
                              ...partyOptions,
                            ]}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, partyId: e.target.value } : x))
                              )
                            }
                          />
                        ) : (
                          <span className="text-muted text-[11px]">N/A</span>
                        )}
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={l.narration || ''}
                          placeholder="Optional note..."
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, narration: e.target.value } : x))
                            )
                          }
                          className="w-full h-8 rounded border border-border bg-surface px-2 text-xs text-main placeholder:text-muted focus:border-truffle focus:outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={l.debitRupees}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, debitRupees: e.target.value, creditRupees: '0' } : x
                              )
                            )
                          }
                          className="w-full h-8 rounded border border-border bg-surface px-2 text-right tabular-nums-slashed"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={l.creditRupees}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, creditRupees: e.target.value, debitRupees: '0' } : x
                              )
                            )
                          }
                          className="w-full h-8 rounded border border-border bg-surface px-2 text-right tabular-nums-slashed"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          disabled={lines.length <= 2}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-muted hover:text-danger disabled:opacity-30 cursor-pointer"
                        >
                          <LuTrash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-surface-alt border-t border-border font-bold">
                <tr>
                  <td colSpan={3} className="p-2">Totals</td>
                  <td className="p-2 text-right tabular-nums-slashed">{formatINR(totalDr)}</td>
                  <td className="p-2 text-right tabular-nums-slashed">{formatINR(totalCr)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex items-center justify-between">
            {voucherType === 'MANUAL_JOURNAL' ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                icon={LuPlus}
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      accountId: eligibleJournalAccounts[0]?.id || '',
                      partyId: '',
                      debitRupees: '0',
                      creditRupees: '0',
                      narration: '',
                    },
                  ])
                }
              >
                Add Line
              </Button>
            ) : (
              <span className="text-[11px] text-muted">
                Contra vouchers allow strictly 2 Cash/Bank lines.
              </span>
            )}
            {!isBalanced && (
              <span className="inline-flex items-center gap-1 text-xs text-danger font-medium">
                <LuCircleAlert className="h-4 w-4" /> Debit must equal Credit to post
              </span>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!isBalanced || saving} loading={saving}>
              Post Voucher
            </Button>
          </div>
        </form>
      </Modal>

      {/* Voucher Detail Modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={
          selectedJournal
            ? `${selectedJournal.entryNumber}${selectedJournal.sourceNumber ? ` (${selectedJournal.sourceNumber})` : ''}`
            : 'Journal Entry Details'
        }
        size="xl"
      >
        {detailLoading || !selectedJournal ? (
          <ModalLoader title="Fetching voucher details..." subtitle="Loading accounts, narration, and ledger lines" />
        ) : (
          <div className="space-y-4 text-xs">
            {selectedJournal.isReversed && (
              <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-danger">
                This entry was reversed by{' '}
                <strong>{selectedJournal.reversedByEntryNumber || selectedJournal.reversedByEntryId}</strong>.
              </div>
            )}
            {selectedJournal.reversesEntryId && (
              <div className="rounded-lg border border-amber-500/50 bg-amber-100/80 p-3 text-amber-950 space-y-1">
                <p className="font-semibold">
                  This is a reversal entry offsetting a prior journal voucher.
                </p>
                {selectedJournal.narration && (
                  <p className="text-[11px] text-amber-900">
                    <strong>Reason Note:</strong>{' '}
                    {selectedJournal.narration.includes(':')
                      ? selectedJournal.narration.split(':').slice(1).join(':').trim()
                      : selectedJournal.narration}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-border bg-surface-alt/40 p-3">
              <div>
                <span className="text-muted block">Date</span>
                <span className="font-semibold text-main">{formatDate(selectedJournal.entryDate)}</span>
              </div>
              <div>
                <span className="text-muted block">Voucher Type</span>
                <span className="font-semibold text-main">{selectedJournal.voucherType}</span>
              </div>
              <div>
                <span className="text-muted block">Financial Year</span>
                <span className="font-semibold text-main">
                  {typeof selectedJournal.financialYear === 'string'
                    ? selectedJournal.financialYear
                    : selectedJournal.financialYear?.label || '—'}
                </span>
              </div>
              <div>
                <span className="text-muted block">Total Amount</span>
                <span className="font-bold text-main num">
                  {formatINR(rupeesStringToPaise(selectedJournal.totalAmount))}
                </span>
              </div>
            </div>

            <div>
              <span className="text-muted block mb-1">Narration</span>
              <p className="rounded-lg border border-border p-2.5 bg-surface text-main">
                {selectedJournal.narration}
              </p>
            </div>

            <div className="rounded-xl border border-border overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt/70 border-b border-border text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left w-10">#</th>
                    <th className="px-3 py-2 text-left">Account</th>
                    <th className="px-3 py-2 text-left">Party</th>
                    <th className="px-3 py-2 text-left">Line Note</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(selectedJournal.lines || []).map((ln) => (
                    <tr key={ln.id || ln.lineNo}>
                      <td className="px-3 py-2 text-muted">{ln.lineNo}</td>
                      <td className="px-3 py-2 font-medium text-main">
                        {ln.account
                          ? `${ln.account.code} — ${ln.account.name}`
                          : ln.accountName
                            ? `${ln.accountCode ? `${ln.accountCode} — ` : ''}${ln.accountName}`
                            : ln.accountId}
                      </td>
                      <td className="px-3 py-2 text-muted">
                        {ln.party
                          ? `${ln.party.code ? `${ln.party.code} · ` : ''}${ln.party.name}`
                          : ln.partyName
                            ? `${ln.partyCode ? `${ln.partyCode} · ` : ''}${ln.partyName}`
                            : '—'}
                      </td>
                      <td className="px-3 py-2 text-muted">{ln.narration || '—'}</td>
                      <td className="px-3 py-2 text-right num">
                        {Number(ln.debit) > 0 ? formatINR(rupeesStringToPaise(ln.debit)) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right num">
                        {Number(ln.credit) > 0 ? formatINR(rupeesStringToPaise(ln.credit)) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              {can('accounting.journal.reverse') &&
                !selectedJournal.isReversed &&
                !selectedJournal.reversesEntryId && (
                  <Button
                    type="button"
                    variant="danger"
                    icon={LuRotateCcw}
                    onClick={() => openReverseModal(selectedJournal)}
                  >
                    Reverse Entry
                  </Button>
                )}
              <Button type="button" variant="ghost" onClick={() => setDetailOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reverse Entry Modal */}
      <Modal
        open={reverseOpen}
        onClose={() => setReverseOpen(false)}
        title={`Reverse Entry · ${reverseTarget?.entryNumber || ''}`}
        subtitle="Creates an equal-and-opposite reversal entry. Original posted entries remain immutable."
        size="sm"
      >
        <form onSubmit={handleReverseSubmit} className="space-y-3">
          {reverseError && (
            <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {reverseError}
            </div>
          )}
          <Input
            label="Reversal Date"
            type="date"
            required
            value={reversalDate}
            onChange={(e) => setReversalDate(e.target.value)}
          />
          <Input
            label="Reason for Reversal"
            required
            placeholder="e.g. Wrong expense head selected..."
            value={reversalReason}
            onChange={(e) => setReversalReason(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setReverseOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={reversing}>
              {reversing ? 'Reversing...' : 'Confirm Reversal'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
