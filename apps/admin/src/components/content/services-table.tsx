import { EmptyState } from '@/components/layout/empty-state';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button, StableLabel } from '@/components/ui/button';
import { TableCard } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';
import { AppError, type AppErrorCode } from '@ramassa/shared/errors';
import { photoFocusFromColumns } from '@ramassa/shared/photo-focus';
import {
  ADMIN_SERVICE_PAGE_SIZE,
  deleteAdminService,
  fetchAdminService,
  getServiceLifecycle,
  saveAdminService,
  SERVICE_LIFECYCLES,
  type AdminServiceCategory,
  type AdminServiceDetail,
  type AdminServicePage,
  type AdminServiceRow,
  type ServiceSearch,
} from '@ramassa/shared/services';

export function ServicesTable({
  page,
  search,
  categories,
}: {
  readonly page: AdminServicePage;
  readonly search: ServiceSearch;
  readonly categories: readonly AdminServiceCategory[];
}) {
  const { t, i18n } = useTranslation(['services', 'errors']);
  const navigate = useNavigate({ from: '/content/services/' });
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<AppErrorCode | null>(null);
  const locale = (i18n.resolvedLanguage ?? 'ca') as keyof AdminServiceCategory['name'];
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const pages = Math.max(1, Math.ceil(page.total / ADMIN_SERVICE_PAGE_SIZE));

  function applySearch(next: Partial<ServiceSearch>) {
    void navigate({ search: (previous) => ({ ...previous, page: 1, ...next }) });
  }

  async function mutate(serviceId: string, operation: () => Promise<void>) {
    setBusyId(serviceId);
    setErrorCode(null);
    const result = await safeAsync(
      async () => {
        await operation();
        await router.invalidate({ sync: true });
      },
      { code: 'DB-1', context: { operation: 'mutate-service' } },
    );
    if (!result.ok) setErrorCode(result.error.code);
    setBusyId(null);
  }

  async function setPublished(row: AdminServiceRow, published: boolean) {
    const category = categoryById.get(row.category_id);
    if (category === undefined) throw new AppError('DB-1');
    const detail = await fetchAdminService(supabase, row.id);
    await saveAdminService(supabase, category, detailInput(detail, published), row.id);
  }

  return (
    <Page className="gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('services:title')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('services:summary', { count: page.total })}
          </p>
        </div>
        <div className="flex gap-2">
          {/* The partner entities' proposals wait for the entities (RAPP-1041). */}
          {ENTITIES_ENABLED ? (
            <Button asChild variant="outline">
              <Link to="/content/services/reviews">{t('services:reviewQueueAction')}</Link>
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link to="/content/services/categories">{t('services:categoriesAction')}</Link>
          </Button>
          <Button asChild>
            <Link to="/content/services/new">{t('services:newAction')}</Link>
          </Button>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t('services:filterCategory')}</span>
          <NativeSelect
            data-testid="service-category-filter"
            value={search.category}
            onChange={(event) =>
              applySearch({ category: event.target.value as ServiceSearch['category'] })
            }
          >
            <option value="all">{t('services:filterAll')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name[locale] ?? category.name.ca}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t('services:filterStatus')}</span>
          <NativeSelect
            data-testid="service-status-filter"
            value={search.status}
            onChange={(event) =>
              applySearch({ status: event.target.value as ServiceSearch['status'] })
            }
          >
            <option value="all">{t('services:filterAll')}</option>
            {SERVICE_LIFECYCLES.map((status) => (
              <option key={status} value={status}>
                {t(`services:status${capitalize(status)}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('services:columnTitle')}</TableHead>
              <TableHead>{t('services:columnCategory')}</TableHead>
              <TableHead>{t('services:columnStatus')}</TableHead>
              <TableHead>{t('services:columnInterests')}</TableHead>
              <TableHead>{t('services:columnUpdated')}</TableHead>
              <TableHead className="text-end">{t('services:columnActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.rows.map((row) => {
              const lifecycle = getServiceLifecycle({
                status: row.status,
                publishedAt: row.published_at,
                expiresAt: row.expires_at,
              });
              return (
                <TableRow key={row.id} data-testid={`service-row-${row.id}`}>
                  <TableCell>
                    <Link
                      className="font-medium hover:underline"
                      data-testid={`service-link-${row.id}`}
                      to="/content/services/$serviceId"
                      params={{ serviceId: row.id }}
                    >
                      {row.title.ca}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {categoryById.get(row.category_id)?.name[locale] ??
                      categoryById.get(row.category_id)?.name.ca}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {t(`services:status${capitalize(lifecycle)}`)}
                    </Badge>
                  </TableCell>
                  <TableCell
                    className="tabular-nums"
                    data-testid={`service-interest-count-${row.id}`}
                  >
                    {row.interest_count}
                  </TableCell>
                  <TableCell>
                    {new Date(row.updated_at).toLocaleString(i18n.resolvedLanguage)}
                  </TableCell>
                  <TableCell>
                    <TableActions>
                      {row.status === 'draft' || row.status === 'published' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === row.id}
                          data-testid={`service-publish-${row.id}`}
                          onClick={() =>
                            void mutate(row.id, () => setPublished(row, row.status !== 'published'))
                          }
                        >
                          <StableLabel
                            label={
                              row.status === 'published'
                                ? t('services:unpublish')
                                : t('services:publish')
                            }
                            labels={[t('services:publish'), t('services:unpublish')]}
                          />
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busyId === row.id}
                        data-testid={`service-delete-${row.id}`}
                        onClick={() => {
                          if (window.confirm(t('services:deleteConfirm')))
                            void mutate(row.id, () => deleteAdminService(supabase, row.id));
                        }}
                      >
                        {t('services:delete')}
                      </Button>
                    </TableActions>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableCard>
      {page.rows.length === 0 ? (
        <EmptyState>
          <p className="font-medium">{t('services:emptyTitle')}</p>
          <p className="text-sm text-muted-foreground">{t('services:emptyBody')}</p>
        </EmptyState>
      ) : null}
      {errorCode === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors:${errorCode}`)}
        </p>
      )}
      <footer className="flex items-center justify-between">
        <Button
          type="button"
          variant="outline"
          disabled={search.page <= 1}
          onClick={() =>
            void navigate({ search: (previous) => ({ ...previous, page: previous.page - 1 }) })
          }
        >
          {t('services:previous')}
        </Button>
        <span className="text-sm">{t('services:page', { page: search.page, pages })}</span>
        <Button
          type="button"
          variant="outline"
          disabled={search.page >= pages}
          onClick={() =>
            void navigate({ search: (previous) => ({ ...previous, page: previous.page + 1 }) })
          }
        >
          {t('services:next')}
        </Button>
      </footer>
    </Page>
  );
}

function detailInput(detail: AdminServiceDetail, published: boolean) {
  const service = detail.service;
  return {
    categoryId: service.category_id,
    title: service.title,
    description: service.description,
    providerName: service.provider_name,
    location: service.location,
    zone: service.zone,
    costType: service.cost_type,
    costAmount: service.cost_amount,
    costDetails: service.cost_details,
    contactName: service.contact_name,
    contactPhone: service.contact_phone,
    contactEmail: service.contact_email,
    contactRole: service.contact_role,
    schedule: service.schedule,
    externalUrl: service.external_url,
    availability: service.availability,
    metadata: service.metadata,
    status: published ? ('published' as const) : ('draft' as const),
    publishedAt: published ? new Date().toISOString() : null,
    expiresAt: published ? service.expires_at : null,
    images: detail.images.map((image) => ({
      url: image.url,
      altText: image.alt_text,
      focus: photoFocusFromColumns(image.focus_x, image.focus_y),
    })),
  };
}

function capitalize(value: string): string {
  return `${value.slice(0, 1).toUpperCase()}${value.slice(1)}`;
}
