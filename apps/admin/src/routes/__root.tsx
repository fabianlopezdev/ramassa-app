import { SessionFreshness } from '@/components/auth/session-freshness';
import { StepUpProvider } from '@/components/auth/step-up';
import { OrganizationBrandingProvider } from '@/components/branding/organization-branding-provider';
import { NotFoundFallback } from '@/components/not-found-fallback';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ADMIN_META_DESCRIPTION } from '@/lib/admin-metadata';
import { reportAuthError } from '@/lib/auth';
import { createAdminI18n, resolveClientLanguage } from '@/lib/i18n';
import { getRequestLanguage } from '@/lib/request-language';
import type { StaffAccessCache } from '@/lib/staff-route-guard';
import { supabase } from '@/lib/supabase';
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { AuthProvider } from '@ramassa/shared/auth';
import { getLanguageDirection, type SupportedLanguage } from '@ramassa/shared/i18n';
import appCss from '../styles/app.css?url';

/**
 * What every route's `beforeLoad` receives (RAPP-615): the staff guard's
 * per-session cache, created once with the router
 * (https://tanstack.com/router/latest/docs/framework/react/guide/router-context).
 */
export interface AdminRouterContext {
  readonly staffAccess: StaffAccessCache;
}

export const Route = createRootRouteWithContext<AdminRouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'description', content: ADMIN_META_DESCRIPTION },
      { title: 'Ramassa Admin' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      // The club crest without its wordmark, so it reads at tab size.
      { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32.png' },
      { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
      { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
    ],
  }),
  // Resolved once per request on the server (cookie -> Accept-Language -> ca)
  // and dehydrated, so the client hydrates in the language the server rendered.
  // A reload in the browser (every save calls router.invalidate) reads the same
  // choice from the cookie and the browser and asks the server nothing: a failed
  // request here put the whole root behind the error page, which dropped the
  // signed-in session from memory and showed "Iniciant la sessió" for seconds
  // after publishing (RAPP-1013). The page keeps the language it shows anyway.
  loader: () => (typeof document === 'undefined' ? getRequestLanguage() : resolveClientLanguage()),
  notFoundComponent: NotFoundFallback,
  component: RootComponent,
});

function RootComponent() {
  const initialLanguage = Route.useLoaderData();
  const [i18n] = useState(() => createAdminI18n(initialLanguage));
  const [language, setLanguage] = useState<SupportedLanguage>(initialLanguage);
  // Marks the document once React has taken over the server markup, so the
  // browser specs act only after handlers are attached (RAPP-437): TanStack
  // Start 1.169 clears its own stream global earlier than hydration ends.
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);

  // React owns <html lang dir>: explicit switches after mount flow through the
  // i18next event back into render, replacing the old direct DOM pokes.
  useEffect(() => {
    const handleLanguageChanged = (nextLanguage: string) => {
      setLanguage(nextLanguage as SupportedLanguage);
    };
    i18n.on('languageChanged', handleLanguageChanged);
    return () => {
      i18n.off('languageChanged', handleLanguageChanged);
    };
  }, [i18n]);

  return (
    <html lang={language} dir={getLanguageDirection(language)}>
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nextProvider i18n={i18n}>
          <a
            href="#main-content"
            className="fixed start-4 top-0 z-50 -translate-y-[150%] rounded-md bg-background px-4 py-3 font-medium text-foreground shadow-lg transition-transform motion-reduce:transition-none focus:translate-y-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            onClick={(event) => {
              const main = document.getElementById('main-content');
              if (main === null) return;
              event.preventDefault();
              main.focus();
              window.history.replaceState(null, '', '#main-content');
            }}
          >
            {i18n.t('common:skipToMainContent')}
          </a>
          <AuthProvider client={supabase} onError={reportAuthError}>
            <SessionFreshness />
            {/* Required by any shadcn Tooltip in the tree. The staff sidebar
                shows its labels as tooltips when collapsed to the icon rail, and
                a Tooltip without this provider THROWS rather than degrading, so
                its absence crashed the whole staff area on load (RAPP-16). */}
            <OrganizationBrandingProvider>
              <TooltipProvider>
                <StepUpProvider>
                  <Outlet />
                </StepUpProvider>
              </TooltipProvider>
            </OrganizationBrandingProvider>
          </AuthProvider>
        </I18nextProvider>
        <Scripts />
      </body>
    </html>
  );
}
