export default function ModalLoader({
  title = 'Loading details...',
  subtitle = 'Please wait while we fetch the latest data',
  compact = false,
}) {
  return (
    <div className={`${compact ? 'py-6' : 'py-12'} flex flex-col items-center justify-center gap-3 text-center`}>
      <div className="relative flex h-11 w-11 items-center justify-center">
        <span className="absolute inset-0 rounded-full border-2 border-truffle/20" />
        <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-truffle border-r-amber-500 animate-spin" />
        <span className="h-2.5 w-2.5 rounded-full bg-truffle animate-pulse" />
      </div>
      <div className="space-y-0.5">
        <p className="text-xs font-semibold text-main">{title}</p>
        {subtitle && <p className="text-[11px] text-muted">{subtitle}</p>}
      </div>
    </div>
  );
}
