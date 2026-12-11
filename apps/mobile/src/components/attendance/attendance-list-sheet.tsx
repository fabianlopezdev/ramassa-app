import { attendanceStatusKey } from '@/components/attendance/attendance-row';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { AuthTextField } from '@/components/auth/auth-text-field';
import { ChoiceOption } from '@/components/equipment/choice-option';
import { FieldLabel } from '@/components/forms/field-label';
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { AppSheet } from '@/components/layout/app-sheet';
import { useAttendanceListFields, useAttendanceListShare } from '@/lib/attendance-list';
import { playHaptic } from '@/lib/haptics/haptics';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import type { AttendanceStatus } from '@ramassa/shared/attendance';
import {
  attendanceListFieldsFor,
  attendanceListLabels,
  attendanceListScope,
} from '@ramassa/shared/data-exports';
import { toAppError } from '@ramassa/shared/errors';
import { resolveLocalizedText, useLanguage } from '@ramassa/shared/i18n';

const REASON_MIN = 10;
const REASON_MAX = 500;

/**
 * A session's attendance list from the phone (RAPP-1033): the columns from
 * Dades de les jugadores and which players, then a CSV to the share sheet.
 * The dashboard's print and download, shaped for a phone; a printed PDF needs
 * a native module this build does not have.
 */
export function AttendanceListSheet({
  occurrenceId,
  fileDate,
}: {
  readonly occurrenceId: string;
  /** The session's day, for the file name. */
  readonly fileDate: string;
}) {
  const { t } = useTranslation('attendance');
  const { t: tAdmin } = useTranslation('admin');
  const { t: tErrors } = useTranslation('errors');
  const { language } = useLanguage();
  const fontClass = useLanguageFontClass();
  const { permissions } = useAccountAccess();
  const [visible, setVisible] = useState(false);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [presentOnly, setPresentOnly] = useState(false);
  const [reason, setReason] = useState('');
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [notice, setNotice] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );
  const fieldsQuery = useAttendanceListFields(visible);
  const share = useAttendanceListShare(t('listTitle'));
  const offered = useMemo(
    () => attendanceListFieldsFor(fieldsQuery.data ?? [], permissions),
    [fieldsQuery.data, permissions],
  );
  const scope = attendanceListScope(offered, chosen);
  const isReady = scope === 'default' || (isConfirmed && reason.trim().length >= REASON_MIN);
  const open = useCallback(() => {
    setNotice(null);
    setVisible(true);
  }, []);
  const close = useCallback(() => setVisible(false), []);
  const toggle = useCallback(
    (fieldId: string) =>
      setChosen((current) =>
        current.includes(fieldId) ? current.filter((id) => id !== fieldId) : [...current, fieldId],
      ),
    [],
  );

  const run = () => {
    setNotice(null);
    share.mutate(
      {
        request: {
          occurrenceId,
          fieldIds: [...chosen],
          presentOnly,
          scope,
          ...(scope === 'full' ? { reason, confirmed: isConfirmed } : { confirmed: false }),
        },
        labels: attendanceListLabels(fieldsQuery.data ?? [], language, {
          firstName: t('listFirstName'),
          lastName: t('listLastName'),
          status: t('columnStatus'),
          statusValue: (status) => t(attendanceStatusKey(status as AttendanceStatus)),
        }),
        fileName: `ramassa-${t('listTitle')}-${fileDate}`,
      },
      {
        onSuccess: (rows) => {
          playHaptic('success');
          setVisible(false);
          setNotice({ ok: true, text: tAdmin('exportShared', { count: rows }) });
          if (scope === 'full') {
            setReason('');
            setIsConfirmed(false);
          }
        },
        onError: (error) => {
          playHaptic('error');
          const code = toAppError(error).code;
          setNotice({
            ok: false,
            text: code === 'AUTH-9' ? tErrors('AUTH-9') : tAdmin('exportFailed'),
          });
        },
      },
    );
  };

  return (
    <View className="gap-xs">
      <RaisedActionButton testID="attendance-list-open" label={t('listShare')} onPress={open} />
      {notice === null || visible ? null : (
        <Text
          testID="attendance-list-notice"
          accessibilityLiveRegion="polite"
          className={`text-start text-sm ${notice.ok ? 'text-success' : 'text-error'} ${fontClass}`}
        >
          {notice.text}
        </Text>
      )}
      <AppSheet
        testID="attendance-list-sheet"
        title={t('listTitle')}
        visible={visible}
        onClose={close}
        action={
          <AuthSubmitButton
            testID="attendance-list-share"
            label={t('listShare')}
            onPress={run}
            isLoading={share.isPending}
            disabled={!isReady || share.isPending}
          />
        }
      >
        <View className="gap-sm">
          <FieldLabel>{t('listPlayers')}</FieldLabel>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-sm">
            <ChoiceOption
              testID="attendance-list-players-all"
              value="all"
              label={t('listPlayersAll')}
              selected={!presentOnly}
              onSelect={() => setPresentOnly(false)}
              languageFontClass={fontClass}
            />
            <ChoiceOption
              testID="attendance-list-players-present"
              value="present"
              label={t('listPlayersPresent')}
              selected={presentOnly}
              onSelect={() => setPresentOnly(true)}
              languageFontClass={fontClass}
            />
          </View>
        </View>
        {offered.length === 0 ? null : (
          <View className="gap-sm">
            <FieldLabel>{t('listColumns')}</FieldLabel>
            <View className="flex-row flex-wrap gap-sm">
              {offered.map((field) => (
                <ChoiceOption
                  key={field.id}
                  testID={`attendance-list-field-${field.id}`}
                  value={field.id}
                  label={resolveLocalizedText(field.label, language)?.text ?? field.label.ca ?? ''}
                  selected={chosen.includes(field.id)}
                  onSelect={toggle}
                  languageFontClass={fontClass}
                />
              ))}
            </View>
          </View>
        )}
        {scope === 'full' ? (
          <View className="gap-sm">
            <AuthTextField
              testID="attendance-list-reason"
              label={tAdmin('exportReason')}
              value={reason}
              onChangeText={setReason}
              maxLength={REASON_MAX}
              multiline
            />
            <View className="flex-row flex-wrap">
              <ChoiceOption
                testID="attendance-list-confirm"
                value="confirm"
                label={tAdmin('exportFullConfirm')}
                selected={isConfirmed}
                onSelect={() => setIsConfirmed((current) => !current)}
                languageFontClass={fontClass}
              />
            </View>
          </View>
        ) : null}
      </AppSheet>
    </View>
  );
}
