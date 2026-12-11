import { useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuBell, LuCheck, LuExternalLink } from 'react-icons/lu';
import { markNotificationRead, markAllNotificationsRead } from '@/store/slices/adminSlice';
import { formatDateTime } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function NotificationsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.currentUser);
  const notifications = useSelector((state) => state.admin.notifications);

  const visible = useMemo(
    () => notifications.filter((n) => !n.roles || n.roles.includes(user?.roleCode)),
    [notifications, user?.roleCode]
  );

  const unread = visible.filter((n) => !n.read).length;

  return (
    <div>
      <PageHeader
        title="Notifications Centre"
        subtitle={`${unread} unread alert(s) across Excel uploads, approvals, pickups, payments & stock`}
        actions={
          unread > 0 && (
            <Button size="sm" variant="outline" icon={LuCheck} onClick={() => dispatch(markAllNotificationsRead())}>
              Mark All Read
            </Button>
          )
        }
      />

      <div className="space-y-2.5">
        {visible.map((n) => (
          <div
            key={n.id}
            onClick={() => {
              dispatch(markNotificationRead(n.id));
              if (n.route) navigate(n.route);
            }}
            className={`rounded-lg border p-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
              n.read ? 'border-border bg-surface/70' : 'border-accent/50 bg-surface shadow-xs'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className={`rounded-lg p-2 shrink-0 ${n.read ? 'bg-surface-alt text-muted' : 'bg-primary text-primary-fg'}`}>
                <LuBell className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-main">{n.title}</span>
                  <Badge variant={n.type.includes('Failed') || n.type.includes('Overdue') || n.type.includes('Low') ? 'danger' : 'info'}>
                    {n.type}
                  </Badge>
                  {!n.read && <span className="h-2 w-2 rounded-full bg-accent" />}
                </div>
                <p className="text-xs text-muted mt-1">{n.message}</p>
                <p className="text-[11px] text-muted mt-1">{formatDateTime(n.createdAt)}</p>
              </div>
            </div>
            <LuExternalLink className="h-4 w-4 text-muted shrink-0 mt-1" />
          </div>
        ))}
      </div>
    </div>
  );
}
