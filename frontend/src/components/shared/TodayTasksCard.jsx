import { useState } from 'react';
import { Link } from 'react-router';
import { LuCheck, LuChevronRight, LuClipboardList } from 'react-icons/lu';
import { TODAY_ISO } from '@/utils/constants';
import { formatDate } from '@/utils/formatters';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';

/**
 * Role-agnostic Today's Tasks checklist card backed by live Redux metrics and direct action routes.
 */
export default function TodayTasksCard({ tasks = [], className = '' }) {
  const [checkedIds, setCheckedIds] = useState({});

  const toggleChecked = (id) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const remainingCount = tasks.filter(
    (task) => !checkedIds[task.id] && task.status !== 'Completed' && task.status !== 'Active'
  ).length;

  return (
    <Card
      title={(
        <span className="inline-flex items-center gap-1.5">
          <LuClipboardList className="h-4 w-4 text-accent" />
          <span>Today&apos;s Tasks</span>
        </span>
      )}
      subtitle={`Shift date: ${formatDate(TODAY_ISO)}`}
      action={
        <Badge status={remainingCount > 0 ? 'Pending' : 'Completed'}>
          {remainingCount > 0 ? `${remainingCount} pending` : 'All caught up'}
        </Badge>
      }
      className={className}
    >
      <div className="space-y-2">
        {tasks.map((task) => {
          const isChecked = Boolean(checkedIds[task.id]);
          const displayStatus = isChecked ? 'Completed' : task.status;

          return (
            <div
              key={task.id}
              className={`flex items-center gap-2.5 rounded border p-2.5 text-xs transition-all duration-150 ${
                isChecked
                  ? 'border-border/60 bg-surface-alt/50 opacity-75'
                  : 'border-border hover:bg-surface-alt'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleChecked(task.id)}
                aria-label={`Mark "${task.title}" as ${isChecked ? 'pending' : 'done'}`}
                aria-pressed={isChecked}
                className={`h-4 w-4 shrink-0 rounded border flex items-center justify-center transition-colors ${
                  isChecked
                    ? 'border-success bg-success text-white'
                    : 'border-border bg-surface hover:border-accent'
                }`}
              >
                {isChecked && <LuCheck className="h-3 w-3" />}
              </button>

              <Link to={task.to} className="min-w-0 flex-1 flex items-center justify-between gap-2 group">
                <div className="min-w-0">
                  <p className={`font-bold truncate ${isChecked ? 'line-through text-muted' : 'text-main'}`}>
                    {task.title}
                  </p>
                  <p className="text-[11px] text-muted truncate">{task.subtitle}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge status={displayStatus}>{task.badgeText || displayStatus}</Badge>
                  <LuChevronRight className="h-3.5 w-3.5 text-muted group-hover:text-main group-hover:translate-x-0.5 transition-transform" />
                </div>
              </Link>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
