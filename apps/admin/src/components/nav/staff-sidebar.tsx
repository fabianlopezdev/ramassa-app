import { FundingCredit } from '@/components/branding/funding-credit';
import { OrganizationBrand } from '@/components/branding/organization-brand';
import { PreviewAsPlayer } from '@/components/content/preview-as-player';
import { MenuCountBadge } from '@/components/nav/menu-count-badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { fetchSystemFormId } from '@/lib/custom-forms';
import { knowledgeScopePath } from '@/lib/knowledge-scope';
import {
  ATTENTION_FOLD_LABEL_KEY,
  ATTENTION_LABEL_KEYS,
  attentionKindOf,
  foldCount,
  type MenuAttention,
} from '@/lib/menu-attention';
import {
  activeStaffNavPath,
  CUSTOM_FORMS_PERMISSIONS,
  holdsAnyPermission,
  STAFF_NAV_PARENTS,
  staffNavRows,
  visibleStaffNavGroups,
  type StaffNavGroup,
  type StaffNavRow,
  type VisibleStaffNavItem,
} from '@/lib/nav-items';
import { supabase } from '@/lib/supabase';
import { useMenuAttention } from '@/lib/use-menu-attention';
import { cn } from '@/lib/utils';
import { Link, useLocation, useMatches } from '@tanstack/react-router';
import { ChevronRight, Scale, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import type { LayoutDirection } from '@ramassa/shared/i18n';
import {
  customFormById,
  fetchLegalFormEntries,
  textIn,
  type IntakeCatalog,
  type LegalFormEntry,
} from '@ramassa/shared/intake-builder';
import { knowledgeScopeOf, type KnowledgeArticleListRow } from '@ramassa/shared/knowledge';
import type { LanguageCode } from '@ramassa/shared/schemas';
import { formatAttentionCount } from '@ramassa/shared/staff-attention';

/**
 * A menu row on the navy sidebar (RAPP-631): white text, a lighter row on
 * hover, and for the current page a yellow marker at the start edge with a
 * yellow icon. Yellow only ever sits on the navy, never on white. A long name
 * wraps to a second line, with no ellipsis (RAPP-702).
 *
 * The current page keeps the same font weight as every other row (RAPP-925):
 * bold letters are wider, so a name that fits would wrap when it is picked
 * and the menu would jump.
 */
const NAV_BUTTON_CLASS =
  'relative h-auto min-h-9 leading-snug [&>span:last-child]:text-clip before:absolute before:inset-y-2 before:start-0 before:w-1 before:rounded-full before:bg-sidebar-primary before:opacity-0 data-active:font-normal data-active:before:opacity-100 data-active:[&>svg]:text-sidebar-primary group-data-[collapsible=icon]:before:inset-y-1.5';

/**
 * The scrolling body of the menu (RAPP-999). shadcn hides its overflow in the
 * icon rail, so a menu taller than the window left the lower icons out of
 * reach. Here the rail scrolls up and down, with no scrollbar drawn
 * (`no-scrollbar` comes from shadcn) and no sideways scroll. `cn` inside
 * `SidebarContent` drops shadcn's icon-mode `overflow-hidden` for this
 * `overflow-auto` of the same variant, and Tailwind writes `overflow-x` after
 * `overflow`, so the sideways axis stays hidden.
 */
export const SIDEBAR_CONTENT_CLASS =
  'pt-2 group-data-[collapsible=icon]:overflow-auto group-data-[collapsible=icon]:overflow-x-hidden';

export function sidebarSideForDirection(direction: LayoutDirection): 'left' | 'right' {
  return direction === 'rtl' ? 'right' : 'left';
}

/**
 * The staff CMS navigation shell (RAPP-16): the sidebar every staff feature
 * mounts beside, collapsible to an icon rail (SPEC: desktop, data-dense). Its
 * items group by audience (RAPP-654): Tauler and Participants on top, then
 * App de les jugadores, Entitats and Organització, each under its label; a
 * group with nothing she may open is left out. In the icon rail the labels
 * fold away and every icon keeps its tooltip.
 *
 * Each item pairs a lucide icon with a translated label (SPEC UX rule: never
 * icon-only) and marks the active route with `aria-current` for both screen
 * readers and the visual active state. Reachable only by staff/admin: the
 * `_staff` layout guards the whole area deny-by-default (RAPP-13). The item map
 * itself lives in `lib/nav-items` so its destinations stay directly testable.
 */
export function StaffSidebar() {
  const { t, i18n } = useTranslation(['nav', 'common', 'admin']);
  const pathname = useLocation({ select: (location) => location.pathname });
  const { permissions } = useAuth();
  // What waits for her in each queue she may open (RAPP-1014).
  const attention = useMenuAttention();
  const hasLegalRows = visibleStaffNavGroups(permissions).some((group) =>
    group.items.some((item) => item.parent === 'legal'),
  );
  // The app's legal forms are forms of the engine (RAPP-772, RAPP-773): each row opens its page.
  const systemFormIds = useSystemFormIds(hasLegalRows);
  const groups = visibleStaffNavGroups(permissions).map((group) => ({
    ...group,
    items: group.items.map((item) => {
      // The season authorization opens on its overview (RAPP-927); the app terms on their board.
      const formId = item.to === '/forms/authorization' ? null : (systemFormIds[item.to] ?? null);
      if (formId === null) return item;
      // The row's own address, read at run time: the menu links by string.
      const to = legalFormPath(formId);
      return { ...item, to, paths: [to] };
    }),
  }));
  // The legal forms the team created, under Condicions legals (RAPP-771).
  const legalForms = useLegalFormEntries(
    holdsAnyPermission(permissions, CUSTOM_FORMS_PERMISSIONS) && hasLegalRows,
    pathname,
  );
  // The authorization's board, screens and versions light its overview's row (RAPP-927).
  const authorizationId = systemFormIds['/forms/authorization'] ?? null;
  const authorizationPath = authorizationId === null ? null : legalFormPath(authorizationId);
  // A survey's board, screens, responses and versions light Enquestes (RAPP-929).
  const isSurveyPage = useMatches({ select: (matches) => matches.some(isSurveyMatch) });
  // A guide, story or document editor lights the entry of its own kind (RAPP-999).
  const knowledgePath = useMatches({ select: knowledgeEntryPath });
  const navPathname =
    authorizationPath !== null &&
    (pathname === authorizationPath || pathname.startsWith(`${authorizationPath}/`))
      ? '/forms/authorization'
      : isSurveyPage
        ? '/surveys'
        : (knowledgePath ?? pathname);
  const activePath = activeStaffNavPath(navPathname, [
    ...groups.flatMap((group) => group.items),
    ...legalForms.map((form) => ({ to: legalFormPath(form.id) })),
  ]);

  return (
    <Sidebar collapsible="icon" side={sidebarSideForDirection(i18n.dir())}>
      {/* One brand block (RAPP-631): logo tile and name side by side, the
        tile alone in the collapsed icon rail. */}
      <SidebarHeader className="border-b border-sidebar-border px-3 py-4 group-data-[collapsible=icon]:px-2">
        <OrganizationBrand
          subtitle={t('admin:loginTitle')}
          className="group-data-[collapsible=icon]:justify-center"
          tileClassName="group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:rounded-lg"
          textClassName="group-data-[collapsible=icon]:hidden"
        />
      </SidebarHeader>
      <SidebarContent className={SIDEBAR_CONTENT_CLASS}>
        {/* One named navigation landmark around every group. */}
        <nav aria-label={t('nav:a11y.staffSidebar')} className="flex flex-col">
          {groups.map((group) => (
            <StaffNavGroupSection
              key={group.id}
              group={group}
              activePath={activePath}
              attention={attention}
              legalForms={legalForms}
            />
          ))}
        </nav>
      </SidebarContent>
      {/* Sign out moved to the top bar (RAPP-632). */}
      <SidebarFooter className="p-3 group-data-[collapsible=icon]:hidden">
        {/* Every team member, with no permission needed (ADR-026, RAPP-372). */}
        <PreviewAsPlayer
          target={null}
          variant="ghost"
          buttonClassName="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        />
        {/* The funder's mark, a grant obligation (RAPP-1011). It hides with the
          footer in the icon rail, where it could not be read. */}
        <FundingCredit className="mt-3 border-t border-sidebar-border px-2 pt-3" />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/**
 * Whether a matched route shows a survey: its `formId` is a survey of the
 * catalog it loaded (RAPP-929). A form page's loader returns the catalog, or
 * holds it under `data`.
 */
function isSurveyMatch(match: {
  readonly params: unknown;
  readonly loaderData?: unknown;
}): boolean {
  const formId = (match.params as { readonly formId?: unknown }).formId;
  if (typeof formId !== 'string') return false;
  const loaded = match.loaderData as
    | {
        readonly intakeCatalog?: IntakeCatalog;
        readonly data?: { readonly intakeCatalog?: IntakeCatalog };
      }
    | undefined;
  const catalog = loaded?.intakeCatalog ?? loaded?.data?.intakeCatalog;
  return catalog !== undefined && customFormById(catalog, formId)?.kind === 'survey';
}

/**
 * The menu entry of the knowledge editor she is on (RAPP-999): an article
 * marks Guies, Històries or Documents by its kind, and a new one by the list
 * it was started from. Null on every other page.
 */
function knowledgeEntryPath(
  matches: readonly {
    readonly routeId: string;
    readonly loaderData?: unknown;
    readonly search: unknown;
  }[],
): string | null {
  for (const match of matches) {
    if (match.routeId === '/_staff/content/knowledge/$articleId') {
      const loaded = match.loaderData as
        | readonly [Pick<KnowledgeArticleListRow, 'content_type' | 'category'>, ...unknown[]]
        | undefined;
      const article = loaded?.[0];
      return article === undefined ? null : knowledgeScopePath(knowledgeScopeOf(article));
    }
    if (match.routeId === '/_staff/content/knowledge/new') {
      const scope = (match.search as { readonly scope?: unknown }).scope;
      return knowledgeScopePath(scope === 'documents' ? 'documents' : 'guides');
    }
  }
  return null;
}

/** Where a created legal form opens: its board, the engine of every form (RAPP-771). */
function legalFormPath(id: string): string {
  return `/forms/custom/${id}`;
}

/** The menu's rows of the app's legal forms, which open their forms once read (RAPP-772, RAPP-773). */
const SYSTEM_FORM_PATHS = {
  '/forms/terms': 'app_terms',
  '/forms/authorization': 'season_authorization',
} as const;

/** The app's legal forms by their menu row, read once; empty until read, and on an older database. */
function useSystemFormIds(enabled: boolean): Readonly<Record<string, string | null>> {
  const [formIds, setFormIds] = useState<Readonly<Record<string, string | null>>>({});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void Promise.all(
      Object.entries(SYSTEM_FORM_PATHS).map(async ([path, key]) => [
        path,
        await fetchSystemFormId(key, controller.signal),
      ]),
    ).then((loaded) => {
      if (!controller.signal.aborted) setFormIds(Object.fromEntries(loaded));
    });
    return () => controller.abort();
  }, [enabled]);
  return formIds;
}

/**
 * The legal forms the team created, read again as she moves around, so a form
 * she just created or archived shows in the menu.
 */
function useLegalFormEntries(enabled: boolean, pathname: string): readonly LegalFormEntry[] {
  const [forms, setForms] = useState<readonly LegalFormEntry[]>([]);
  useEffect(() => {
    if (!enabled) {
      setForms([]);
      return;
    }
    const controller = new AbortController();
    void fetchLegalFormEntries(supabase, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setForms(loaded);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled, pathname]);
  return forms;
}

function StaffNavGroupSection({
  group,
  activePath,
  attention,
  legalForms,
}: {
  readonly group: StaffNavGroup;
  readonly activePath: string | null;
  readonly attention: MenuAttention;
  readonly legalForms: readonly LegalFormEntry[];
}) {
  const { t } = useTranslation('nav');
  const { state, isMobile } = useSidebar();
  const isRail = state === 'collapsed' && !isMobile;
  const rows = staffNavRows(group.items);
  // In the icon rail every page is one flat icon: folds and indents need labels.
  if (group.labelKey === null || isRail) {
    return (
      <SidebarGroup data-testid={`staff-nav-group-${group.id}`}>
        <SidebarGroupContent>
          <SidebarMenu>
            {group.items.map((item) => (
              <NavItemRow key={item.to} item={item} activePath={activePath} attention={attention} />
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }
  return (
    <SidebarGroup data-testid={`staff-nav-group-${group.id}`}>
      <SidebarGroupContent>
        <SidebarMenu>
          <NavFold
            foldKey={`group:${group.id}`}
            testId={group.id}
            label={t(group.labelKey)}
            icon={group.icon}
            count={foldCount(group.items, attention)}
            holdsActive={
              group.items.some((item) => item.to === activePath) ||
              (group.id === 'forms' &&
                legalForms.some((form) => legalFormPath(form.id) === activePath))
            }
          >
            <NavRows
              rows={rows}
              activePath={activePath}
              attention={attention}
              legalForms={legalForms}
            />
          </NavFold>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** A group's rows under its fold: pages, and rows holding pages that fold again. */
function NavRows({
  rows,
  activePath,
  attention,
  legalForms,
}: {
  readonly rows: readonly StaffNavRow[];
  readonly activePath: string | null;
  readonly attention: MenuAttention;
  readonly legalForms: readonly LegalFormEntry[];
}) {
  const { t, i18n } = useTranslation('nav');
  const language = (i18n.resolvedLanguage ?? 'ca') as LanguageCode;
  return (
    <>
      {rows.map((row) => {
        if (row.kind === 'item') {
          return (
            <NavItemRow
              key={row.item.to}
              item={row.item}
              activePath={activePath}
              attention={attention}
            />
          );
        }
        const parent = STAFF_NAV_PARENTS[row.parent];
        const created = row.parent === 'legal' ? legalForms : [];
        return (
          <NavFold
            key={row.parent}
            foldKey={`parent:${row.parent}`}
            testId={row.parent}
            label={t(parent.labelKey)}
            icon={parent.icon}
            count={foldCount(row.items, attention)}
            holdsActive={
              row.items.some((item) => item.to === activePath) ||
              created.some((form) => legalFormPath(form.id) === activePath)
            }
          >
            {row.items.map((item) => (
              <NavItemRow key={item.to} item={item} activePath={activePath} attention={attention} />
            ))}
            {created.map((form) => (
              <NavItemRow
                key={form.id}
                item={{
                  to: legalFormPath(form.id),
                  icon: Scale,
                  label: textIn(form.name, language),
                }}
                activePath={activePath}
                attention={attention}
              />
            ))}
          </NavFold>
        );
      })}
    </>
  );
}

/**
 * One fold of the menu (RAPP-702), shared by the groups, Condicions legals and
 * the app's five tabs: a row drawn like any page, with its icon and a chevron,
 * that opens and closes on a click anywhere on it (RAPP-999); what it holds
 * sits indented under it. No fold has a page of its own.
 *
 * `count` is the sum of what waits under it (RAPP-1014), or null for a fold
 * that holds nothing that counts. Folded, the sum shows before the chevron;
 * open, the numbers show on its entries. The label keeps the number's room
 * either way, so nothing moves when it appears.
 */
function NavFold({
  foldKey,
  testId,
  label,
  icon: Icon,
  count,
  holdsActive,
  children,
}: {
  readonly foldKey: string;
  readonly testId: string;
  readonly label: string;
  readonly icon: LucideIcon | null;
  readonly count: number | null;
  readonly holdsActive: boolean;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation('admin');
  const [isOpen, setIsOpen] = useFoldState(foldKey, holdsActive);
  // A fold opened by a click at the bottom of the menu brings its rows into
  // sight (RAPP-999). Only a click scrolls: a fold opened by the page she is
  // on leaves the scrolling to the active entry.
  const contentRef = useRef<HTMLDivElement>(null);
  const isOpenedByClick = useRef(false);
  useEffect(() => {
    if (!isOpen || !isOpenedByClick.current) return;
    isOpenedByClick.current = false;
    contentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);
  const shownCount = !isOpen && count !== null ? count : 0;
  const countName =
    formatAttentionCount(shownCount) === null
      ? null
      : t(ATTENTION_FOLD_LABEL_KEY, { count: shownCount });
  return (
    <Collapsible
      open={isOpen}
      onOpenChange={(open) => {
        isOpenedByClick.current = open;
        setIsOpen(open);
      }}
      asChild
    >
      <SidebarMenuItem data-testid={`staff-nav-fold-${testId}`}>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton
            tooltip={label}
            className={NAV_BUTTON_CLASS}
            data-testid={`staff-nav-fold-${testId}-toggle`}
            aria-label={countName === null ? undefined : `${label}, ${countName}`}
          >
            {Icon === null ? null : <Icon aria-hidden="true" />}
            <span className={count === null ? undefined : 'me-9'}>{label}</span>
            <ChevronRight
              aria-hidden="true"
              className={cn(
                'ms-auto transition-transform motion-reduce:transition-none',
                isOpen ? 'rotate-90' : 'rtl:rotate-180',
              )}
            />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <MenuCountBadge count={shownCount} placement="fold" />
        <CollapsibleContent ref={contentRef}>
          <SidebarMenuSub className="me-0 pe-0">{children}</SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

/** One page of the menu, the same row at every depth. */
function NavItemRow({
  item,
  activePath,
  attention,
}: {
  /** A page of the menu, or a legal form the team created, named as typed (RAPP-771). */
  readonly item:
    | VisibleStaffNavItem
    | { readonly to: string; readonly icon: LucideIcon; readonly label: string };
  readonly activePath: string | null;
  readonly attention: MenuAttention;
}) {
  const { t } = useTranslation(['nav', 'messaging', 'admin']);
  const label = 'label' in item ? item.label : t(item.labelKey);
  const isActive = item.to === activePath;
  const Icon = item.icon;
  // The number of what waits behind this entry (RAPP-1014); a created legal form has none.
  const kind = attentionKindOf(item);
  const count = kind === null ? 0 : attention[kind];
  const countName =
    kind === null || formatAttentionCount(count) === null
      ? null
      : t(ATTENTION_LABEL_KEYS[kind], { count });
  const name = countName === null ? label : `${label}, ${countName}`;
  // The current page's entry scrolls into sight in the open menu and in the rail
  // (RAPP-999), on a route change and when the menu opens or folds to icons. The
  // second scroll runs once the sidebar's width transition has settled.
  const linkRef = useRef<HTMLAnchorElement>(null);
  const { state: sidebarState } = useSidebar();
  useEffect(() => {
    const link = linkRef.current;
    if (!isActive || link === null) return;
    link.scrollIntoView({ block: 'nearest' });
    const timer = window.setTimeout(
      () => link.scrollIntoView({ block: 'nearest' }),
      SIDEBAR_SETTLE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [isActive, sidebarState]);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        tooltip={name}
        // An entry that can count keeps the number's room always, so nothing moves.
        className={cn(NAV_BUTTON_CLASS, kind !== null && 'pe-9')}
      >
        {/* The router would mark every link the path sits in (Participants
          under /participants/referrals); exact matching leaves the marking
          to the one item chosen above. */}
        <Link
          ref={linkRef}
          to={item.to}
          activeOptions={{ exact: true, includeSearch: false }}
          aria-current={isActive ? 'page' : undefined}
          aria-label={countName === null ? undefined : name}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </Link>
      </SidebarMenuButton>
      <MenuCountBadge
        count={count}
        placement="row"
        testId={kind === 'messages' ? 'staff-message-badge' : undefined}
      />
    </SidebarMenuItem>
  );
}

// The sidebar's width transition lasts 200 ms (`duration-200` in ui/sidebar.tsx).
const SIDEBAR_SETTLE_MS = 250;

const FOLD_STORAGE_KEY = 'ramassa.staff-nav.folded';

function readFolded(): readonly string[] {
  try {
    const raw = window.localStorage.getItem(FOLD_STORAGE_KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

function writeFolded(keys: readonly string[]) {
  try {
    window.localStorage.setItem(FOLD_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // A blocked store only means the menu opens unfolded next time.
  }
}

/**
 * Whether a menu fold is open (RAPP-702): open by default, remembered per
 * browser, opened again when it holds the page she is on, and always open in
 * the icon rail, where the labels are gone and the icons are the only way in.
 */
function useFoldState(key: string, holdsActive: boolean): [boolean, (open: boolean) => void] {
  const { state, isMobile } = useSidebar();
  const [isFolded, setIsFolded] = useState(false);
  useEffect(() => setIsFolded(readFolded().includes(key)), [key]);
  useEffect(() => {
    if (holdsActive) setIsFolded(false);
  }, [holdsActive]);
  const isRail = state === 'collapsed' && !isMobile;
  const setOpen = (open: boolean) => {
    setIsFolded(!open);
    const others = readFolded().filter((each) => each !== key);
    writeFolded(open ? others : [...others, key]);
  };
  return [isRail || !isFolded, setOpen];
}
