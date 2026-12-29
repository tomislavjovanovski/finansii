import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

export function Logo({
  className,
  showTagline = false,
}: {
  className?: string;
  showTagline?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <path d="M10 9h13v3.5H14v2.75h7.5v3.5H14V23h-4z" className="fill-primary-foreground" />
      </svg>
      <div className="flex flex-col leading-none">
        <span className="text-base font-bold tracking-[0.14em]">FINANSII</span>
        {showTagline && (
          <span className="mt-1 text-[0.65rem] text-muted-foreground">
            {t('common.tagline')}
          </span>
        )}
      </div>
    </div>
  );
}
