import type { MouseEvent } from 'react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { useApp } from '../app/state';
import { useI18n } from '../hooks/useI18n';
import { panelLabelKey } from '../lib/navigation';
import { cn } from '@/lib/utils';

function follow(event: MouseEvent<HTMLAnchorElement>, navigate: () => void) {
  if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  navigate();
}

export function WorkspaceBreadcrumb() {
  const { page, setPage, breadcrumbs } = useApp();
  const { t } = useI18n();
  const detail = breadcrumbs[page];
  const homeVisibility = detail?.compactLabel
    ? '@max-[38rem]/topbar:hidden'
    : 'workspace-max-36:hidden';
  return (
    <Breadcrumb className="min-w-0" aria-label={t('breadcrumb')}>
      <BreadcrumbList className={detail?.compactLabel ? '@max-[32rem]/topbar:gap-0.5' : undefined}>
        {page !== 'current' && (
          <>
            <BreadcrumbItem className={cn('shrink-0 whitespace-nowrap', homeVisibility)}>
              <BreadcrumbLink
                href="#current"
                onClick={(event) => follow(event, () => setPage('current'))}
              >
                {t('overview')}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator className={cn('shrink-0', homeVisibility)} />
          </>
        )}
        <BreadcrumbItem
          className={cn(detail && 'shrink-0 whitespace-nowrap', !detail && 'min-w-0')}
        >
          {detail ? (
            <BreadcrumbLink
              href={'#' + page}
              aria-label={t(panelLabelKey(page))}
              onClick={(event) => follow(event, detail.onBack)}
            >
              {page === 'archive' ? (
                <>
                  <span className="@max-[32rem]/topbar:hidden">{t('archive')}</span>
                  <span className="hidden @max-[32rem]/topbar:inline">{t('archiveShort')}</span>
                </>
              ) : (
                t(panelLabelKey(page))
              )}
            </BreadcrumbLink>
          ) : (
            <BreadcrumbPage>{t(panelLabelKey(page))}</BreadcrumbPage>
          )}
        </BreadcrumbItem>
        {detail && (
          <>
            <BreadcrumbSeparator className="shrink-0" />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage aria-label={detail.label} title={detail.label}>
                {detail.compactLabel ? (
                  <>
                    <span className="@max-[52rem]/topbar:hidden">{detail.label}</span>
                    <span className="hidden @max-[52rem]/topbar:inline">{detail.compactLabel}</span>
                  </>
                ) : (
                  detail.label
                )}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
