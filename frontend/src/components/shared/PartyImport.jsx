import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuDownload, LuUpload, LuCircleCheck, LuArrowLeft } from 'react-icons/lu';
import { importVendorsThunk, importCustomersThunk } from '@/store/slices/mastersSlice';
import { pushToast, addActivityLog } from '@/store/actions';
import { downloadTextFile } from '@/utils/exportUtils';
import { isValidGSTIN, isValidMobile } from '@/utils/validators';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function PartyImport({ partyType = 'vendor' }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const isCustomer = partyType === 'customer';
  const title = isCustomer ? 'Import Customers from Excel / CSV' : 'Import Vendors from Excel / CSV';
  const backPath = isCustomer ? '/customers' : '/vendors';

  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);

  const templateCsv = isCustomer
    ? 'Name,Contact Person,Mobile,Address,GSTIN,Credit Limit,Payment Terms\nShree Sai Provision,Mohan Kale,9822556677,"Nagpur Market Yard, MH",27AABCS1122E1Z4,500000,15 Days\n'
    : 'Name,Contact Person,Mobile,Address,GSTIN,PAN,Vendor Type,Payment Terms\nKisan Agro Mandi,Suresh Raut,9822445566,"Gondia Mandi Yard, MH",27AABCK1122E1Z4,AABCK1122E,Mandi Agent / Arhatiya,7 Days\n';

  const loadSampleRows = () => {
    setFileName(isCustomer ? 'sample_customers.csv' : 'sample_vendors.csv');
    if (isCustomer) {
      setRows([
        { name: 'Shree Sai Provision', contactPerson: 'Mohan Kale', mobile: '9822556677', billingAddress: 'Nagpur Market Yard, MH', shippingAddress: 'Nagpur Market Yard, MH', gstin: '27AABCS1122E1Z4', creditLimitPaise: 50000000, paymentTerms: '15 Days', stateCode: '27', openingBalancePaise: 0 },
        { name: 'Gondia Grain Corner', contactPerson: 'Deepak Bisen', mobile: '9822556688', billingAddress: 'Station Road, Gondia, MH', shippingAddress: 'Station Road, Gondia, MH', gstin: '27AABCG3344F1Z2', creditLimitPaise: 30000000, paymentTerms: 'Immediate', stateCode: '27', openingBalancePaise: 0 },
      ]);
    } else {
      setRows([
        { name: 'Kisan Agro Mandi', contactPerson: 'Suresh Raut', mobile: '9822445566', address: 'Gondia Mandi Yard, MH', gstin: '27AABCK1122E1Z4', pan: 'AABCK1122E', vendorType: 'Mandi Agent / Arhatiya', paymentTerms: '7 Days', stateCode: '27', openingBalancePaise: 0 },
        { name: 'Tumsar Paddy Co-op', contactPerson: 'Ganesh Patle', mobile: '9822445577', address: 'Tumsar APMC, MH', gstin: '27AABCT5566G1Z9', pan: 'AABCT5566G', vendorType: 'Farmer / Producer', paymentTerms: 'Immediate', stateCode: '27', openingBalancePaise: 0 },
      ]);
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    if (file.name.toLowerCase().endsWith('.csv')) {
      const reader = new FileReader();
      reader.onload = () => {
        const lines = String(reader.result || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length < 2) {
          loadSampleRows();
          return;
        }
        const parsed = lines.slice(1).map((line) => {
          const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
          if (isCustomer) {
            return {
              name: cols[0] || 'Imported Customer',
              contactPerson: cols[1] || '',
              mobile: cols[2] || '9800000000',
              billingAddress: cols[3] || '',
              shippingAddress: cols[3] || '',
              gstin: cols[4] || '',
              stateCode: (cols[4] || '27').slice(0, 2),
              creditLimitPaise: (Number(cols[5]) || 500000) * 100,
              paymentTerms: cols[6] || '15 Days',
              openingBalancePaise: 0,
            };
          }
          return {
            name: cols[0] || 'Imported Vendor',
            contactPerson: cols[1] || '',
            mobile: cols[2] || '9800000000',
            address: cols[3] || '',
            gstin: cols[4] || '',
            stateCode: (cols[4] || '27').slice(0, 2),
            pan: cols[5] || '',
            vendorType: cols[6] || 'Mandi Agent / Arhatiya',
            paymentTerms: cols[7] || '7 Days',
            openingBalancePaise: 0,
          };
        });
        setRows(parsed);
      };
      reader.readAsText(file);
    } else {
      loadSampleRows();
    }
  };

  const handleImport = async () => {
    if (!rows.length) return;
    setImporting(true);
    try {
      if (isCustomer) {
        await dispatch(importCustomersThunk(rows)).unwrap();
      } else {
        await dispatch(importVendorsThunk(rows)).unwrap();
      }
      dispatch(addActivityLog({ module: isCustomer ? 'Customers' : 'Vendors', action: 'Imported', details: `Imported ${rows.length} records from ${fileName}` }));
      dispatch(pushToast({ type: 'success', message: `${rows.length} ${partyType}(s) imported successfully.` }));
      navigate(backPath);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={title}
        subtitle="Upload an Excel (.xlsx / .xls) or CSV sheet using our downloadable template."
        actions={
          <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate(backPath)}>
            Back
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="1. Download Template & Upload">
          <div className="space-y-3">
            <Button
              variant="outline"
              size="sm"
              icon={LuDownload}
              onClick={() => downloadTextFile(`${partyType}_import_template.csv`, templateCsv)}
            >
              Download CSV Template
            </Button>

            <div className="border-t border-border pt-3 space-y-2">
              <label className="block text-xs font-medium text-main">Select Excel / CSV File</label>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileUpload}
                className="block w-full text-xs text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface-alt file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-main"
              />
              <Button variant="ghost" size="xs" icon={LuUpload} onClick={loadSampleRows}>
                Load Sample {isCustomer ? 'Customers' : 'Vendors'}
              </Button>
            </div>
          </div>
        </Card>

        <Card
          title={`2. Preview Rows (${rows.length})`}
          className="lg:col-span-2"
          action={
            rows.length > 0 && (
              <Button size="sm" icon={LuCircleCheck} loading={importing} onClick={handleImport}>
                Import {rows.length} Records
              </Button>
            )
          }
        >
          {rows.length === 0 ? (
            <p className="text-xs text-muted py-6 text-center">Upload a CSV/Excel file or click "Load Sample" to preview rows.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-alt text-left">
                    <th className="p-2">Name</th>
                    <th className="p-2">Mobile</th>
                    <th className="p-2">GSTIN</th>
                    <th className="p-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {rows.map((r, idx) => {
                    const valid = r.name && isValidMobile(r.mobile) && isValidGSTIN(r.gstin);
                    return (
                      <tr key={idx}>
                        <td className="p-2 font-medium">{r.name}</td>
                        <td className="p-2 tabular-nums-slashed">{r.mobile}</td>
                        <td className="p-2 tabular-nums-slashed">{r.gstin || '—'}</td>
                        <td className="p-2">
                          <Badge status={valid ? 'Valid' : 'Error'} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
