import { useState, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuUpload, LuFileSpreadsheet, LuSparkles, LuCircleAlert, LuArrowRight } from 'react-icons/lu';
import { processExcelUploadThunk } from '@/store/slices/purchasesSlice';
import { SAMPLE_EXCEL_FORMATS } from '@/dummyData/excelImports';
import { addActivityLog, pushToast } from '@/store/actions';
import { formatBytes } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Stepper from '@/components/shared/Stepper';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';

export default function ExcelUploadPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const currentUser = useSelector((state) => state.auth.currentUser);
  const inputRef = useRef(null);

  const [dragOver, setDragOver] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState(SAMPLE_EXCEL_FORMATS[0].id);
  const [queue, setQueue] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [processing, setProcessing] = useState(false);

  const processFiles = async (fileItems) => {
    setProcessing(true);
    let lastId = null;
    try {
      for (const item of fileItems) {
        setQueue((prev) => prev.map((q) => (q.key === item.key ? { ...q, progress: 55, status: 'Extracting...' } : q)));
        const res = await dispatch(
          processExcelUploadThunk({
            fileName: item.name,
            fileSize: item.size,
            formatId: item.formatId || selectedFormat,
            uploadedBy: currentUser?.id,
          })
        ).unwrap();
        lastId = res.id;
        setQueue((prev) => prev.map((q) => (q.key === item.key ? { ...q, progress: 100, status: 'Extracted', importId: res.id } : q)));
        dispatch(
          addActivityLog({
            userId: currentUser?.id,
            userName: currentUser?.name,
            roleCode: currentUser?.roleCode,
            module: 'Excel Import',
            action: 'Uploaded',
            details: `Uploaded ${item.name} (${res.rows.length} rows extracted)`,
          })
        );
      }
      dispatch(pushToast({ type: 'success', message: `${fileItems.length} Excel file(s) extracted. Proceeding to column mapping.` }));
      if (fileItems.length === 1 && lastId) {
        navigate(`/purchase-imports/${lastId}/mapping`);
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleFileInput = (fileList) => {
    setErrorMsg('');
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const valid = [];
    for (const f of files) {
      const ext = f.name.split('.').pop()?.toLowerCase();
      if (ext !== 'xlsx' && ext !== 'xls') {
        setErrorMsg(`Rejected "${f.name}": only .xlsx and .xls Excel files are accepted.`);
        continue;
      }
      valid.push({ key: `${f.name}-${Date.now()}-${Math.random()}`, name: f.name, size: f.size, progress: 20, status: 'Queued' });
    }
    if (valid.length) {
      setQueue((prev) => [...prev, ...valid]);
      processFiles(valid);
    }
  };

  const handleTrySample = () => {
    setErrorMsg('');
    const fmt = SAMPLE_EXCEL_FORMATS.find((f) => f.id === selectedFormat) || SAMPLE_EXCEL_FORMATS[0];
    const sampleItem = {
      key: `sample-${Date.now()}`,
      name: `${fmt.id}_mandi_sheet.xlsx`,
      size: 44800,
      formatId: fmt.id,
      progress: 25,
      status: 'Queued',
    };
    setQueue([sampleItem]);
    processFiles([sampleItem]);
  };

  return (
    <div>
      <PageHeader
        title="Excel Purchase Automation"
        subtitle="Upload single or bulk market vendor Excel sheets (.xlsx / .xls) to extract purchase entries automatically."
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate('/purchase-imports')}>
            Upload History
          </Button>
        }
      />

      <Stepper steps={['Upload', 'Preview', 'Map Columns', 'Validate', 'Review', 'Result']} currentStep={0} />

      <div className="mb-4 rounded-lg border border-info/30 bg-info-soft px-4 py-2.5 text-xs text-info flex items-center gap-2">
        <LuSparkles className="h-4 w-4 shrink-0" />
        <span>
          <strong>Demo Data Mode:</strong> Client-side demo simulates Excel extraction by loading realistic mandi vendor sheet formats with intentional validation errors and duplicates for demonstration.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Upload Vendor Excel Files (.xlsx, .xls)" className="lg:col-span-2">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleFileInput(e.dataTransfer.files);
            }}
            className={`rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
              dragOver ? 'border-accent bg-accent/5' : 'border-border bg-surface-alt/30'
            }`}
          >
            <LuFileSpreadsheet className="h-10 w-10 text-accent mx-auto mb-2" />
            <p className="text-sm font-bold text-main">Drag &amp; drop one or multiple Excel sheets here</p>
            <p className="text-xs text-muted mt-1">Supports .xlsx and .xls formats • Single or bulk upload</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button icon={LuUpload} loading={processing} onClick={() => inputRef.current?.click()}>
                Browse Excel Files
              </Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFileInput(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {errorMsg && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
              <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {queue.length > 0 && (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-bold text-main">Upload Progress</p>
              {queue.map((q) => (
                <div key={q.key} className="rounded-lg border border-border bg-surface-alt/40 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-medium text-main truncate">
                      {q.name} ({formatBytes(q.size)})
                    </span>
                    <span className="text-muted">{q.status}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-border overflow-hidden">
                    <div className="h-full bg-success transition-all duration-300" style={{ width: `${q.progress}%` }} />
                  </div>
                  {q.importId && (
                    <div className="mt-2 flex justify-end">
                      <Button size="xs" variant="outline" onClick={() => navigate(`/purchase-imports/${q.importId}/mapping`)}>
                        Open Mapping <LuArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Try with Sample Mandi File" subtitle="Quick-test automated column mapping & validation">
          <div className="space-y-3">
            <Select
              label="Sample Vendor Format"
              value={selectedFormat}
              onChange={(e) => setSelectedFormat(e.target.value)}
              options={SAMPLE_EXCEL_FORMATS.map((f) => ({ value: f.id, label: f.name }))}
            />
            <p className="text-xs text-muted">
              Includes realistic mandi columns (Party Name, Qty, Rate/Qtl, Bhada, Hammali), an intentional calculation/quantity error, and a duplicate record.
            </p>
            <Button className="w-full" variant="secondary" icon={LuSparkles} loading={processing} onClick={handleTrySample}>
              Try with Sample File
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
