import { useSelector } from 'react-redux';
import { LuCircleCheck, LuClock, LuCircleX, LuUser } from 'react-icons/lu';
import { formatDateTime } from '@/utils/formatters';

export default function ApprovalTimeline({ record }) {
  const users = useSelector((state) => state.admin.users);
  if (!record) return null;

  const userName = (id) => users.find((u) => u.id === id)?.name || id || 'System';

  const events = [
    {
      label: 'Created',
      by: userName(record.createdBy),
      at: record.createdAt,
      icon: LuUser,
      tone: 'text-info',
    },
  ];

  if (record.editedBy) {
    events.push({
      label: 'Last Edited',
      by: userName(record.editedBy),
      at: record.updatedAt || record.createdAt,
      icon: LuClock,
      tone: 'text-muted',
    });
  }

  if (record.status === 'Approved' || record.status === 'Returned' || record.status === 'Paid' || record.status === 'Issued') {
    events.push({
      label: 'Approved',
      by: userName(record.approvedBy || record.createdBy),
      at: record.approvedAt || record.createdAt,
      icon: LuCircleCheck,
      tone: 'text-success',
    });
  } else if (record.status === 'Rejected' || record.status === 'Cancelled') {
    events.push({
      label: record.status,
      by: userName(record.approvedBy || record.createdBy),
      at: record.approvedAt || record.createdAt,
      reason: record.rejectReason || record.cancelReason,
      icon: LuCircleX,
      tone: 'text-danger',
    });
  } else {
    events.push({
      label: 'Awaiting Approval',
      by: 'Approval chain pending',
      at: null,
      icon: LuClock,
      tone: 'text-warning',
    });
  }

  return (
    <div className="space-y-3">
      {events.map((ev, idx) => {
        const Icon = ev.icon;
        return (
          <div key={idx} className="flex items-start gap-2.5 text-xs">
            <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${ev.tone}`} />
            <div className="min-w-0">
              <p className="font-bold text-main">{ev.label}</p>
              <p className="text-muted">By: {ev.by}</p>
              {ev.at && <p className="text-[11px] text-muted">{formatDateTime(ev.at)}</p>}
              {ev.reason && <p className="text-danger mt-0.5">Reason: {ev.reason}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
