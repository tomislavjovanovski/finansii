import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/layout/logo';
import { Card } from '@/components/ui/card';
import { useT } from '@/i18n/provider';

/** Centered card layout shared by login, register and household setup. */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background p-4">
      <Link to="/" aria-label={t('auth.shell.homeLabel')}>
        <Logo />
      </Link>
      <Card className="w-full max-w-md gap-6 p-6 sm:p-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {children}
      </Card>
      {footer && <p className="text-sm text-muted-foreground">{footer}</p>}
      <p className="text-xs text-muted-foreground">{t('common.tagline')}</p>
    </div>
  );
}
