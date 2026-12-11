import { LuCheck } from 'react-icons/lu';

export default function Stepper({ steps = [], currentStep = 0 }) {
  return (
    <nav aria-label="Progress" className="mb-6 overflow-x-auto">
      <ol className="flex items-center gap-2 min-w-max">
        {steps.map((label, idx) => {
          const done = idx < currentStep;
          const active = idx === currentStep;
          return (
            <li key={label} className="flex items-center gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`h-6 w-6 rounded-full text-xs font-bold flex items-center justify-center border transition-colors ${
                    done
                      ? 'bg-success text-white border-success'
                      : active
                      ? 'bg-primary text-primary-fg border-primary'
                      : 'bg-surface text-muted border-border'
                  }`}
                >
                  {done ? <LuCheck className="h-3.5 w-3.5" /> : idx + 1}
                </span>
                <span
                  className={`text-xs whitespace-nowrap ${
                    active ? 'font-bold text-main' : done ? 'text-success font-medium' : 'text-muted'
                  }`}
                >
                  {label}
                </span>
              </div>
              {idx < steps.length - 1 && <span className="h-px w-6 bg-border" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
