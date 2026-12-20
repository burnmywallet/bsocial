import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { Brand } from '@/components/layout/Brand';

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <Brand />
      <p className="text-7xl font-black tracking-tighter text-[color:var(--primary-text)]">404</p>
      <p className="max-w-sm text-sm text-muted">{t('profile.notFound')}</p>
      <Link to="/">
        <Button>{t('common.back')}</Button>
      </Link>
    </div>
  );
}
