import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/** Label + control + validation message, wired for assistive technology. */
export function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  const { ts } = useI18n();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {ts(error)}
        </p>
      )}
    </div>
  );
}
