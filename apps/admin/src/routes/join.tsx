import { AdminAuthField } from '@/components/auth/admin-auth-field';
import { Button } from '@/components/ui/button';
import { isAppleMobileDevice, joinPageLanguage, readJoinToken } from '@/lib/join-link';
import { getJoinInstallUrl, getJoinPageLanguage, sendJoinRequest } from '@/lib/join-link-server';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { I18nextProvider, useTranslation } from 'react-i18next';
import {
  createI18n,
  createInMemoryLanguageStorage,
  getLanguageDirection,
} from '@ramassa/shared/i18n';
import { emailOtpRequestSchema, type EmailOtpRequest } from '@ramassa/shared/schemas';

/**
 * The shared join link (RAPP-1056): `/join#<token>`, posted by the club in the
 * team's WhatsApp group. A player gives her own address, then installs the
 * Android app and signs in with it. The page is public, has no link into the
 * staff dashboard and speaks the browser's language in all six languages.
 */
export const Route = createFileRoute('/join')({
  // The browser's language: from Accept-Language on the server, from the
  // browser itself after a client navigation.
  loader: () =>
    typeof document === 'undefined'
      ? getJoinPageLanguage()
      : joinPageLanguage(navigator.languages).language,
  head: () => ({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] }),
  component: JoinPage,
});

function JoinPage() {
  const language = Route.useLoaderData();
  const [i18n] = useState(() =>
    createI18n({
      languageStorage: { ...createInMemoryLanguageStorage(), getLanguage: () => language },
    }),
  );
  return (
    <I18nextProvider i18n={i18n}>
      <div lang={language} dir={getLanguageDirection(language)}>
        <JoinForm />
      </div>
    </I18nextProvider>
  );
}

type AppleDeviceState = 'unknown' | 'apple' | 'other';

function JoinForm() {
  const { t } = useTranslation('auth');
  const [received, setReceived] = useState(false);
  const [installUrl, setInstallUrl] = useState<string | null>(null);
  const [appleDevice, setAppleDevice] = useState<AppleDeviceState>('unknown');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EmailOtpRequest>({
    resolver: zodResolver(emailOtpRequestSchema),
    defaultValues: { email: '' },
  });

  // Browser only: the token is in the fragment and the device in the user agent.
  useEffect(() => {
    const isApple = isAppleMobileDevice({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
    });
    setAppleDevice(isApple ? 'apple' : 'other');
    if (isApple) return;
    let active = true;
    void getJoinInstallUrl({ data: { token: readJoinToken(window.location.hash) } }).then(
      (answer) => {
        if (active) setInstallUrl(answer.installUrl);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const submit = handleSubmit(async ({ email }) => {
    await sendJoinRequest({ data: { token: readJoinToken(window.location.hash), email } });
    setReceived(true);
  });

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="flex min-h-svh flex-col items-center justify-center p-6"
    >
      <div className="flex w-full max-w-sm flex-col gap-6">
        <h1 className="text-start text-2xl font-semibold text-foreground">{t('joinTitle')}</h1>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <AdminAuthField
            id="join-email"
            label={t('emailLabel')}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            disabled={received}
            errorMessage={errors.email ? t('emailInvalid') : undefined}
            {...register('email')}
          />
          <Button
            type="submit"
            className="h-11 w-full text-base"
            disabled={isSubmitting || received}
          >
            {t('joinAction')}
          </Button>
        </form>
        {received ? (
          <p className="text-start text-base text-foreground" role="status">
            {t('joinDone')}
          </p>
        ) : null}
        {appleDevice === 'apple' ? (
          <p className="text-start text-base text-muted-foreground">{t('joinIphoneLater')}</p>
        ) : null}
        {appleDevice === 'other' && installUrl !== null ? (
          <Button asChild variant="outline" className="h-11 w-full text-base">
            <a href={installUrl} rel="noreferrer noopener">
              {t('joinDownload')}
            </a>
          </Button>
        ) : null}
      </div>
    </main>
  );
}
