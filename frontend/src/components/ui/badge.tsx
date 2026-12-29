import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary/10 text-primary',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'text-foreground',
        // Demo data must never be mistaken for real data, so it gets its own loud variant.
        demo: 'border-warning/60 bg-warning/20 text-warning-foreground dark:text-warning',
        destructive: 'border-transparent bg-destructive/10 text-destructive',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/** Shown wherever synthetic demo data appears. */
export function DemoBadge({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <Badge
      variant="demo"
      className={className}
      title={t('common.demoDataTitle')}
    >
      {t('common.demoData')}
    </Badge>
  );
}
