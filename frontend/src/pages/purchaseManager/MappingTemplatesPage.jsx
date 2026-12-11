import { useSelector, useDispatch } from 'react-redux';
import { LuTrash2, LuArrowLeft } from 'react-icons/lu';
import { useNavigate } from 'react-router';
import { deleteMappingTemplate } from '@/store/slices/purchasesSlice';
import { formatDateTime } from '@/utils/formatters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

export default function MappingTemplatesPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const templates = useSelector((state) => state.purchases.mappingTemplates);

  return (
    <div>
      <PageHeader
        title="Saved Vendor Mapping Templates"
        subtitle="Vendor-specific Excel column mappings automatically applied on future uploads"
        actions={
          <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/purchase-imports/new')}>
            New Upload
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {templates.map((tpl) => (
          <Card
            key={tpl.id}
            title={tpl.name}
            subtitle={`${tpl.vendorName} • Used ${tpl.usageCount || 1} times`}
            action={
              <Button
                size="xs"
                variant="ghost"
                icon={LuTrash2}
                onClick={() => {
                  dispatch(deleteMappingTemplate(tpl.id));
                  dispatch(pushToast({ type: 'info', message: `Deleted template "${tpl.name}".` }));
                }}
                aria-label="Delete template"
              />
            }
          >
            <div className="space-y-1.5 text-xs">
              {Object.entries(tpl.mapping).map(([erpKey, excelCol]) => (
                <div key={erpKey} className="flex items-center justify-between border-b border-border/40 py-1">
                  <span className="text-muted">{erpKey}</span>
                  <span className="font-medium text-main">{excelCol}</span>
                </div>
              ))}
              <p className="text-[11px] text-muted pt-2">Updated: {formatDateTime(tpl.updatedAt)}</p>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
