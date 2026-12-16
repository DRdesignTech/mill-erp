import { useSelector } from 'react-redux';
import { LuCircleCheck, LuClock, LuCircleX, LuUser, LuCornerDownLeft } from 'react-icons/lu';
import { formatDateTime } from '@/utils/formatters';

export default function ApprovalTimeline({ record }) {
  const users = useSelector((state) => state.admin.users);
  if (!record) return null;

  const userName = (val) => {
    if (!val) return 'System';
    if (typeof val === 'object') return val.name || val.userCode || 'User';
    return users.find((u) => u.id === val)?.name || val;
  };

  if (Array.isArray(record.approvalHistory) && record.approvalHistory.length > 0) {
    return (
      <div className="space-y-3">
        {record.approvalHistory.map((step, idx) => {
          const action = String(step.action || step.decision || '').toUpperCase();
          const isRejected = action.includes('REJECT') || action.includes('CANCEL');
          const isReturned = action.includes('RETURN');
          const isApproved = action.includes('APPROVE');
          const Icon = isRejected
            ? LuCircleX
            : isReturned
            ? LuCornerDownLeft
            : isApproved
            ? LuCircleCheck
            : LuClock;
          const tone = isRejected
            ? 'text-danger'
            : isReturned
            ? 'text-warning'
            : isApproved
            ? 'text-success'
            : 'text-info';

          return (
            <div key={step.id || idx} className="flex items-start gap-2.5 text-xs">
              <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${tone}`} />
              <div className="min-w-0">
                <p className="font-bold text-main">
                  {step.action || step.decision}
                  {step.levelNo ? ` (Level ${step.levelNo})` : ''}
                </p>
                <p className="text-muted">By: {userName(step.actor || step.actorId)}</p>
                {(step.actedAt || step.createdAt) && (
                  <p className="text-[11px] text-muted">{formatDateTime(step.actedAt || step.createdAt)}</p>
                )}
                {step.comment && <p className="text-main/90 mt-0.5 italic">&ldquo;{step.comment}&rdquo;</p>}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const events = [
    {
      label: 'Created',
      by: record.createdByName || userName(record.createdBy),
      at: record.createdAt,
      icon: LuUser,
      tone: 'text-info',
    },
  ];

  if (record.submittedAt) {
    events.push({
      label: 'Submitted',
      by: record.submittedBy?.name || userName(record.submittedById),
      at: record.submittedAt,
      icon: LuClock,
      tone: 'text-info',
    });
  } else if (record.editedBy) {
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
      label: record.status,
      by: record.approvedByName || userName(record.approvedBy || record.createdBy),
      at: record.approvedAt || record.updatedAt || record.createdAt,
      icon: record.status === 'Returned' ? LuCornerDownLeft : LuCircleCheck,
      tone: record.status === 'Returned' ? 'text-warning' : 'text-success',
    });
  } else if (record.status === 'Rejected' || record.status === 'Cancelled') {
    events.push({
      label: record.status,
      by: record.cancelledBy?.name || userName(record.approvedBy || record.createdBy),
      at: record.cancelledAt || record.approvedAt || record.updatedAt || record.createdAt,
      reason: record.rejectReason || record.cancelReason,
      icon: LuCircleX,
      tone: 'text-danger',
    });
  } else if (record.status === 'Pending Approval') {
    const levelText = record.approvalInstance
      ? `Level ${record.approvalInstance.currentLevelNo || 1} of ${record.approvalInstance.totalLevels || 1}`
      : 'Approval chain pending';
    events.push({
      label: 'Awaiting Approval',
      by: levelText,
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
