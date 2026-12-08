import { AuthenticatedMediaImage } from '@/components/content/authenticated-media-image';
import { ImageUploadField, type ImageUploadState } from '@/components/content/image-upload-field';
import { MessageToast } from '@/components/layout/message-toast';
import { Page, PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { fileContentType } from '@/lib/file-content-type';
import { mediaWorkerUrl } from '@/lib/media-worker';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AppError } from '@ramassa/shared/errors';
import {
  LANGUAGE_NATIVE_NAMES,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@ramassa/shared/i18n/languages';
import {
  organizationSettingsSchema,
  type OrganizationRow,
  type OrganizationSettingsInput,
} from '@ramassa/shared/organization-settings';
import type { PermissionCode } from '@ramassa/shared/permissions';
import { uploadFile } from '@ramassa/shared/upload-client';

interface OrganizationSettingsPanelProps {
  readonly organization: OrganizationRow;
  /** Which fields the caller may edit (RAPP-231); the database enforces them again. */
  readonly permissions: ReadonlySet<PermissionCode>;
  readonly accessToken: string | undefined;
  readonly onSaveOrganization: (
    input: OrganizationSettingsInput & { readonly logoUrl: string | null },
  ) => Promise<void>;
}

function Field({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function OrganizationSettingsPanel({
  organization,
  permissions,
  accessToken,
  onSaveOrganization,
}: OrganizationSettingsPanelProps) {
  const { t } = useTranslation('settings');
  const [pending, setPending] = useState<'organization' | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [name, setName] = useState(organization.name);
  const [contactEmail, setContactEmail] = useState(organization.contact_email ?? '');
  const [contactPhone, setContactPhone] = useState(organization.contact_phone ?? '');
  const [primaryColor, setPrimaryColor] = useState(organization.primary_color);
  const [secondaryColor, setSecondaryColor] = useState(organization.secondary_color);
  const [availableLanguages, setAvailableLanguages] = useState<SupportedLanguage[]>(
    organization.available_languages,
  );
  const [defaultLanguage, setDefaultLanguage] = useState<SupportedLanguage>(
    organization.default_language,
  );

  const canEditOrganization = permissions.has('settings.organization');
  const canEditBranding = permissions.has('settings.branding');
  const logoState: ImageUploadState =
    pending === 'organization' && logoFile !== null
      ? 'uploading'
      : logoFile !== null
        ? 'ready'
        : organization.logo_url !== null
          ? 'stored'
          : 'empty';

  useEffect(() => {
    setName(organization.name);
    setContactEmail(organization.contact_email ?? '');
    setContactPhone(organization.contact_phone ?? '');
    setPrimaryColor(organization.primary_color);
    setSecondaryColor(organization.secondary_color);
    setAvailableLanguages(organization.available_languages);
    setDefaultLanguage(organization.default_language);
  }, [organization]);

  async function run(action: 'organization', operation: () => Promise<void>, success?: string) {
    setPending(action);
    setMessage(null);
    try {
      await operation();
      setMessage(success ? { kind: 'success', text: success } : null);
    } catch (error) {
      setMessage({
        kind: 'error',
        text: error instanceof Error && error.message.length > 0 ? error.message : t('actionError'),
      });
    } finally {
      setPending(null);
    }
  }

  function toggleLanguage(language: SupportedLanguage) {
    const isLocked = organization.locked_default_language === language;
    if (isLocked) return;
    setAvailableLanguages((current) => {
      if (current.includes(language)) {
        const next = current.filter((entry) => entry !== language);
        if (defaultLanguage === language && next[0] !== undefined) setDefaultLanguage(next[0]);
        return next;
      }
      return [...current, language];
    });
  }

  function submitOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = organizationSettingsSchema.safeParse({
      name,
      contactEmail,
      contactPhone,
      primaryColor,
      secondaryColor,
      availableLanguages,
      defaultLanguage,
    });
    if (!parsed.success) {
      setMessage({
        kind: 'error',
        text: parsed.error.issues.map((issue) => issue.message).join(' '),
      });
      return;
    }
    void run(
      'organization',
      async () => {
        let logoUrl = organization.logo_url;
        if (logoFile !== null) {
          if (accessToken === undefined || mediaWorkerUrl.length === 0)
            throw new AppError('AUTH-2');
          const contentType = fileContentType(logoFile);
          if (!contentType.startsWith('image/')) throw new AppError('UPLOAD-2');
          const uploaded = await uploadFile({
            mediaWorkerUrl,
            accessToken,
            folder: 'organization-branding',
            file: { data: logoFile, contentType, byteLength: logoFile.size },
          });
          if (!uploaded.ok) throw uploaded.error;
          logoUrl = uploaded.value.objectKey;
        }
        await onSaveOrganization({ ...parsed.data, logoUrl });
        setLogoFile(null);
      },
      t('saved'),
    );
  }

  return (
    <Page data-testid="organization-settings">
      <PageHeader title={t('title')} />

      <MessageToast message={message} onClose={() => setMessage(null)} />

      <Card asChild className="grid gap-5">
        <form
          onSubmit={submitOrganization}
          onChange={() => setMessage(null)}
          data-testid="organization-settings-form"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('organizationName')}>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                disabled={!canEditOrganization}
              />
            </Field>
            <Field label={t('contactEmail')}>
              <Input
                type="email"
                value={contactEmail}
                onChange={(event) => setContactEmail(event.target.value)}
                disabled={!canEditOrganization}
              />
            </Field>
            <Field label={t('contactPhone')}>
              <Input
                value={contactPhone}
                onChange={(event) => setContactPhone(event.target.value)}
                disabled={!canEditOrganization}
              />
            </Field>
          </div>
          <ImageUploadField
            fieldId="organization-logo"
            translationNamespace="settings"
            labelKeys={{
              legend: 'logo',
              choose: 'chooseLogo',
              uploading: 'working',
              ready: 'logoReady',
              stored: 'logoStored',
              remove: 'logoDiscard',
            }}
            state={logoState}
            disabled={!canEditBranding}
            preview={
              organization.logo_url !== null && accessToken !== undefined ? (
                <AuthenticatedMediaImage
                  objectKeyOrUrl={organization.logo_url}
                  mediaWorkerUrl={mediaWorkerUrl}
                  accessToken={accessToken}
                  alt={organization.name}
                  className="max-h-20 max-w-48 object-contain"
                />
              ) : undefined
            }
            onSelect={setLogoFile}
            onRemove={logoFile === null ? undefined : () => setLogoFile(null)}
          />
          <p className="text-xs text-muted-foreground">{t('logoHelp')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('primaryColor')}>
              <div className="flex gap-2">
                <Input
                  aria-label={`${t('primaryColor')} picker`}
                  type="color"
                  className="w-14 p-1"
                  value={primaryColor}
                  onChange={(event) => setPrimaryColor(event.target.value.toUpperCase())}
                  disabled={!canEditBranding}
                />
                <Input
                  aria-label={`${t('primaryColor')} hex`}
                  value={primaryColor}
                  onChange={(event) => setPrimaryColor(event.target.value)}
                  disabled={!canEditBranding}
                />
              </div>
            </Field>
            <Field label={t('secondaryColor')}>
              <div className="flex gap-2">
                <Input
                  aria-label={`${t('secondaryColor')} picker`}
                  type="color"
                  className="w-14 p-1"
                  value={secondaryColor}
                  onChange={(event) => setSecondaryColor(event.target.value.toUpperCase())}
                  disabled={!canEditBranding}
                />
                <Input
                  aria-label={`${t('secondaryColor')} hex`}
                  value={secondaryColor}
                  onChange={(event) => setSecondaryColor(event.target.value)}
                  disabled={!canEditBranding}
                />
              </div>
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">{t('contrastHelp')}</p>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{t('languages')}</legend>
            <div className="flex flex-wrap gap-4">
              {SUPPORTED_LANGUAGES.map((language) => (
                <label key={language} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={availableLanguages.includes(language)}
                    disabled={
                      !canEditOrganization || organization.locked_default_language === language
                    }
                    onChange={() => toggleLanguage(language)}
                  />
                  <span lang={language}>{LANGUAGE_NATIVE_NAMES[language]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field label={t('defaultLanguage')}>
            <NativeSelect
              value={defaultLanguage}
              disabled={!canEditOrganization || organization.locked_default_language !== null}
              onChange={(event) => setDefaultLanguage(event.target.value as SupportedLanguage)}
            >
              {availableLanguages.map((language) => (
                <option key={language} value={language}>
                  {LANGUAGE_NATIVE_NAMES[language]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {organization.locked_default_language !== null ? (
            <p className="rounded-lg bg-muted p-3 text-sm">{t('languageLocked')}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">{t('fundingNotice')}</p>
          <Button type="submit" className="w-fit" disabled={pending !== null}>
            {pending === 'organization' ? t('working') : t('save')}
          </Button>
        </form>
      </Card>
    </Page>
  );
}
