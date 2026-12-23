import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { errorMessage } from '@/core';
import { useI18n } from '@/i18n';
import type { CaseFile } from '@/lib/types';

/**
 * One report on a sheet of paper.
 *
 * The same facts the queue shows, laid out to be printed and filed: who reported what,
 * against whom, when each step happened, and what was already decided on that account.
 * It carries no email address, so a sheet left on a desk gives nothing away that the
 * case itself does not.
 */
export function CaseFilePage() {
  const { id = '' } = useParams();
  const { t, formatDateTime, dir } = useI18n();
  const query = useQuery({
    queryKey: ['case-file', id],
    queryFn: () => api.moderation.caseFile(id),
    retry: false,
  });

  return (
    <div className="case-file-shell min-h-screen bg-[color:var(--surface-sunken,#f4f4f5)] px-4 py-6 print:px-0 print:py-0">
      <div className="case-file__no-print mx-auto mb-4 flex max-w-[190mm] items-center justify-between gap-3">
        <Link to="/moderation" className="inline-flex items-center gap-1.5 text-sm text-muted hover:underline">
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
          {t('caseFile.back')}
        </Link>
        <Button onClick={() => window.print()} disabled={!query.data}>
          <Printer className="h-4 w-4" aria-hidden />
          {t('caseFile.print')}
        </Button>
      </div>

      {query.isLoading ? (
        <div className="case-file mx-auto space-y-4 p-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : query.isError || !query.data ? (
        <div className="case-file mx-auto p-8 text-center text-sm">
          {errorMessage(query.error, t, 'caseFile.error')}
        </div>
      ) : (
        <CaseFileSheet file={query.data} dir={dir} formatDateTime={formatDateTime} t={t} />
      )}
    </div>
  );
}

function CaseFileSheet({
  file,
  dir,
  formatDateTime,
  t,
}: {
  file: CaseFile;
  dir: 'ltr' | 'rtl';
  formatDateTime: (value: string) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const stepLabel = (step: string) =>
    step === 'filed' ? t('caseFile.stepFiled') : step === 'decided' ? t('caseFile.stepDecided') : step;

  // An audit action carries a namespace ("admin.user_suspended"); the sheet names the
  // decision itself, and falls back to the raw action rather than inventing a label.
  const actionLabel = (action: string) => {
    const bare = action.replace(/^(admin|reports|moderation)\./, '');
    const key = `caseFile.actions.${bare}`;
    const label = t(key);
    return label === key ? action : label;
  };

  return (
    <article className="case-file p-8 shadow-sm print:p-0 print:shadow-none" dir={dir}>
      <header className="case-file__head">
        <div>
          <p className="case-file__brand">Bsocial</p>
          <p className="case-file__kind">{t('caseFile.kind')}</p>
        </div>
        <div className="case-file__ref">
          <p>{file.reference}</p>
          <p>{formatDateTime(file.generated_at)}</p>
        </div>
      </header>

      <section className="case-file__section">
        <h2 className="case-file__title">{t('caseFile.report')}</h2>
        <div className="case-file__grid">
          <p>
            <span className="case-file__label">{t('caseFile.reason')}: </span>
            {t(`reports.reasons.${file.report.reason}`)}
          </p>
          <p>
            <span className="case-file__label">{t('caseFile.status')}: </span>
            {t(`reports.status.${file.report.status}`)}
          </p>
          <p>
            <span className="case-file__label">{t('caseFile.filedAt')}: </span>
            {formatDateTime(file.report.created_at)}
          </p>
          <p>
            <span className="case-file__label">{t('caseFile.reportedBy')}: </span>
            {file.reporter ? `@${file.reporter.username}` : t('caseFile.unknown')}
          </p>
        </div>
        {file.report.details ? (
          <p className="mt-3 text-[10pt] leading-relaxed">
            <span className="case-file__label">{t('caseFile.details')}: </span>
            {file.report.details}
          </p>
        ) : null}
      </section>

      <section className="case-file__section">
        <h2 className="case-file__title">{t('caseFile.content')}</h2>
        <p className="case-file__quote">{file.target.text ?? file.report.excerpt ?? t('caseFile.noText')}</p>
        <p className="mt-2 text-[9.5pt] text-[#555]">
          {t('caseFile.targetLine', {
            type: t(`caseFile.types.${file.target.type}`),
            state: t(`caseFile.states.${file.target.state}`),
          })}
        </p>
      </section>

      <section className="case-file__section">
        <h2 className="case-file__title">{t('caseFile.people')}</h2>
        <table className="case-file__table">
          <thead>
            <tr>
              <th />
              <th>{t('caseFile.person')}</th>
              <th>{t('caseFile.account')}</th>
              <th>{t('caseFile.joined')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{t('caseFile.reportedBy')}</td>
              <td>{file.reporter ? file.reporter.display_name : t('caseFile.unknown')}</td>
              <td>{file.reporter ? `@${file.reporter.username}` : '-'}</td>
              <td>{file.reporter ? formatDateTime(file.reporter.created_at) : '-'}</td>
            </tr>
            <tr>
              <td>{t('caseFile.author')}</td>
              <td>{file.author ? file.author.display_name : t('caseFile.unknown')}</td>
              <td>{file.author ? `@${file.author.username}` : '-'}</td>
              <td>{file.author ? formatDateTime(file.author.created_at) : '-'}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="case-file__section">
        <h2 className="case-file__title">{t('caseFile.timeline')}</h2>
        <table className="case-file__table">
          <tbody>
            {file.timeline.map((step, index) => (
              <tr key={`${step.step}-${index}`}>
                <td className="w-1/3">{stepLabel(step.step)}</td>
                <td className="w-1/3">{formatDateTime(step.at)}</td>
                <td>{step.by ? `@${step.by}` : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="case-file__section">
        <h2 className="case-file__title">{t('caseFile.decisions')}</h2>
        {file.decisions.length === 0 ? (
          <p className="text-[10pt] text-[#555]">{t('caseFile.noDecisions')}</p>
        ) : (
          <table className="case-file__table">
            <thead>
              <tr>
                <th>{t('caseFile.decision')}</th>
                <th>{t('caseFile.note')}</th>
                <th>{t('caseFile.by')}</th>
                <th>{t('caseFile.when')}</th>
              </tr>
            </thead>
            <tbody>
              {file.decisions.map((decision, index) => (
                <tr key={`decision-${index}`}>
                  <td>{actionLabel(decision.action)}</td>
                  <td>{decision.note ?? '-'}</td>
                  <td>{decision.moderator ? `@${decision.moderator}` : '-'}</td>
                  <td>{formatDateTime(decision.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="case-file__section">
        <h2 className="case-file__title">{t('caseFile.history')}</h2>
        {file.history.length === 0 ? (
          <p className="text-[10pt] text-[#555]">{t('caseFile.noHistory')}</p>
        ) : (
          <table className="case-file__table">
            <tbody>
              {file.history.map((entry, index) => (
                <tr key={`history-${index}`}>
                  <td>{actionLabel(entry.action)}</td>
                  <td>{entry.note ?? '-'}</td>
                  <td>{entry.moderator ? `@${entry.moderator}` : '-'}</td>
                  <td>{formatDateTime(entry.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <footer className="case-file__foot">
        <span>{t('caseFile.footer', { reference: file.reference })}</span>
        <span>{t('caseFile.printedAt', { when: formatDateTime(new Date().toISOString()) })}</span>
      </footer>
    </article>
  );
}
