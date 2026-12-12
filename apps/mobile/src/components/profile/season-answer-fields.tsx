/**
 * The season registration answers (RAPP-303): applicant status, other
 * entities that support her, which season this is, childcare and specific
 * needs. Every one is optional, so tapping a chosen chip again clears it.
 *
 * Used by the entity's referral form, her own profile edit and the staff
 * record edit. Applicant status and specific needs are sensitive: a screen
 * without participants.view_sensitive passes `showSensitive={false}` and the
 * two never render.
 *
 * Her wizard and re-registration pass staff's wording (RAPP-307): reworded
 * questions, help lines, and relabelled or hidden choices.
 */

import { AuthTextField } from '@/components/auth/auth-text-field';
import { SelectionChoiceCard } from '@/components/auth/selection-choice-card';
import { FieldLabel } from '@/components/forms/field-label';
import { FieldErrorText } from '@/components/onboarding/field-error-text';
import { OptionChip } from '@/components/onboarding/option-chip';
import { ChoiceGrid } from '@/components/onboarding/option-grid';
import { QuestionHelp } from '@/components/onboarding/question-help';
import type { BuiltinWording } from '@/lib/onboarding-intake-context';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import {
  APPLICANT_STATUSES,
  CHILDCARE_NEEDS,
  formatSupportNeeds,
  SEASON_NUMBERS,
  SUPPORT_NEED_DETAIL_MAX_LENGTH,
  type ApplicantStatus,
  type ChildcareNeed,
  type SeasonNumber,
} from '@ramassa/shared/schemas';
import { SupportingEntitiesField } from './supporting-entities-field';

export interface SeasonAnswers {
  readonly applicantStatus: ApplicantStatus | null;
  readonly supportingEntities: readonly string[];
  readonly seasonNumber: SeasonNumber | null;
  readonly childcareNeed: ChildcareNeed | null;
  readonly specificNeeds: string;
}

export type SeasonQuestion =
  'applicant_status' | 'supporting_entities' | 'childcare_need' | 'specific_needs';

/**
 * The season questions that need an answer and have none (RAPP-611): her
 * wizard and her re-registration refuse to go on while one is missing.
 */
export function missingSeasonAnswers(
  value: SeasonAnswers,
  isRequiredHere: (question: SeasonQuestion) => boolean,
): ReadonlySet<SeasonQuestion> {
  const answered: Readonly<Record<SeasonQuestion, boolean>> = {
    applicant_status: value.applicantStatus !== null,
    supporting_entities: value.supportingEntities.some((name) => name.trim() !== ''),
    childcare_need: value.childcareNeed !== null,
    specific_needs: value.specificNeeds.trim() !== '',
  };
  return new Set(
    (Object.keys(answered) as SeasonQuestion[]).filter(
      (question) => isRequiredHere(question) && !answered[question],
    ),
  );
}

export const EMPTY_SEASON_ANSWERS: SeasonAnswers = {
  applicantStatus: null,
  supportingEntities: [],
  seasonNumber: null,
  childcareNeed: null,
  specificNeeds: '',
};

const APPLICANT_STATUS_KEYS: Readonly<Record<ApplicantStatus, string>> = {
  asylum_seeker: 'onboarding:applicantStatusAsylumSeeker',
  refugee: 'onboarding:applicantStatusRefugee',
  migrant: 'onboarding:applicantStatusMigrant',
  other: 'onboarding:applicantStatusOther',
  prefer_not_to_say: 'onboarding:applicantStatusPreferNotToSay',
};

const CHILDCARE_KEYS: Readonly<Record<ChildcareNeed, string>> = {
  yes: 'onboarding:childcareNeedYes',
  no: 'onboarding:childcareNeedNo',
  maybe: 'onboarding:childcareNeedMaybe',
};

function Question({
  label,
  help = null,
  children,
}: {
  readonly label: string;
  readonly help?: string | null;
  readonly children: React.ReactNode;
}) {
  return (
    <View className="gap-sm">
      <FieldLabel>{label}</FieldLabel>
      <QuestionHelp text={help} />
      <View className="flex-row flex-wrap gap-sm">{children}</View>
    </View>
  );
}

export interface SeasonAnswerFieldsProps {
  /**
   * Who answers: she herself reads "tu" (RAPP-1063); staff and an entity read
   * about her. Staff when omitted.
   */
  readonly audience?: 'self' | 'staff';
  readonly value: SeasonAnswers;
  readonly onChange: (patch: Partial<SeasonAnswers>) => void;
  /** The organization's partner entities, offered as choices. */
  readonly entityNames: readonly string[];
  /** False hides applicant status and specific needs (no participants.view_sensitive). */
  readonly showSensitive: boolean;
  /**
   * The season number is counted since RAPP-306: only the entity's referral
   * still asks "which year is this for her" (it sets her earlier seasons).
   */
  readonly showSeasonNumber?: boolean;
  /** Which questions to show; the wizard hides the ones already answered. */
  readonly shows?: (question: SeasonQuestion) => boolean;
  /** Staff's wording of these questions (RAPP-307); the app's own without it. */
  readonly wording?: BuiltinWording;
  readonly testIDPrefix: string;
  readonly applicantStatusPresentation?: 'chips' | 'picker';
  readonly referenceEntity?: string | null;
  /** Required questions she left empty (RAPP-611): each says so under it. */
  readonly missing?: ReadonlySet<SeasonQuestion>;
}

export function SeasonAnswerFields({
  audience = 'staff',
  value,
  onChange,
  entityNames,
  showSensitive,
  showSeasonNumber = false,
  shows = () => true,
  wording,
  testIDPrefix,
  applicantStatusPresentation = 'chips',
  referenceEntity,
  missing = new Set(),
}: SeasonAnswerFieldsProps) {
  const { t } = useTranslation(['onboarding']);
  const label = (question: SeasonQuestion, appLabel: string) =>
    wording?.label(question, appLabel) ?? appLabel;
  const help = (question: SeasonQuestion) => wording?.help(question) ?? null;
  const childcareLabel = label(
    'childcare_need',
    t(audience === 'self' ? 'onboarding:childcareNeedOwnLabel' : 'onboarding:childcareNeedLabel'),
  );
  const applicantStatuses = APPLICANT_STATUSES.map((status) => ({
    value: status,
    label: t(APPLICANT_STATUS_KEYS[status]),
  }));
  const childcareNeeds = CHILDCARE_NEEDS.map((need) => ({
    value: need,
    label: t(CHILDCARE_KEYS[need]),
  }));
  const fontClass = useLanguageFontClass();
  const missingText = (question: SeasonQuestion) => (
    <FieldErrorText
      testID={`${testIDPrefix}-missing-${question}`}
      message={missing.has(question) ? t('onboarding:errorRequired') : undefined}
    />
  );

  return (
    <View className="gap-lg" testID={`${testIDPrefix}-season`}>
      {showSensitive && shows('applicant_status') ? (
        <View
          className="gap-sm"
          accessibilityRole="radiogroup"
          accessibilityLabel={
            applicantStatusPresentation === 'picker'
              ? t('onboarding:currentSituationTitle')
              : label('applicant_status', t('onboarding:applicantStatusLabel'))
          }
        >
          {applicantStatusPresentation === 'picker' ? null : (
            <>
              <FieldLabel>
                {label('applicant_status', t('onboarding:applicantStatusLabel'))}
              </FieldLabel>
              <QuestionHelp text={help('applicant_status')} />
            </>
          )}
          <View
            className={
              applicantStatusPresentation === 'picker' ? 'gap-sm' : 'flex-row flex-wrap gap-sm'
            }
          >
            {(
              wording?.options('applicant_status', applicantStatuses, value.applicantStatus) ??
              applicantStatuses
            ).map(({ value: status, label: statusLabel }) =>
              applicantStatusPresentation === 'picker' ? (
                <SelectionChoiceCard
                  key={status}
                  testID={`${testIDPrefix}-applicant-status-${status}`}
                  label={statusLabel}
                  fontClass={fontClass}
                  isSelected={value.applicantStatus === status}
                  onPress={() =>
                    onChange({ applicantStatus: value.applicantStatus === status ? null : status })
                  }
                />
              ) : (
                <OptionChip
                  key={status}
                  label={statusLabel}
                  accessibilityHint={label(
                    'applicant_status',
                    t('onboarding:applicantStatusLabel'),
                  )}
                  isSelected={value.applicantStatus === status}
                  onPress={() =>
                    onChange({ applicantStatus: value.applicantStatus === status ? null : status })
                  }
                />
              ),
            )}
          </View>
          {missingText('applicant_status')}
        </View>
      ) : null}

      {shows('supporting_entities') ? (
        <SupportingEntitiesField
          testIDPrefix={testIDPrefix}
          value={value.supportingEntities}
          onChange={(supportingEntities) => onChange({ supportingEntities })}
          entityNames={entityNames}
          label={label(
            'supporting_entities',
            referenceEntity
              ? t('onboarding:supportingEntitiesInstructionExcept', { entity: referenceEntity })
              : t('onboarding:supportingEntitiesInstruction'),
          )}
          help={help('supporting_entities')}
        />
      ) : null}
      {shows('supporting_entities') ? missingText('supporting_entities') : null}

      {showSeasonNumber ? (
        <Question label={t('onboarding:seasonNumberLabel')}>
          {SEASON_NUMBERS.map((season) => (
            <OptionChip
              key={season}
              label={t(`onboarding:seasonNumber${season}`)}
              accessibilityHint={t('onboarding:seasonNumberLabel')}
              isSelected={value.seasonNumber === season}
              onPress={() =>
                onChange({ seasonNumber: value.seasonNumber === season ? null : season })
              }
            />
          ))}
        </Question>
      ) : null}

      {shows('childcare_need') ? (
        <Question label={childcareLabel} help={help('childcare_need')}>
          <View className="w-full">
            <ChoiceGrid maximumColumns={3}>
              {(
                wording?.options('childcare_need', childcareNeeds, value.childcareNeed) ??
                childcareNeeds
              ).map(({ value: need, label: needLabel }) => (
                <OptionChip
                  key={need}
                  label={needLabel}
                  accessibilityHint={childcareLabel}
                  isSelected={value.childcareNeed === need}
                  onPress={() =>
                    onChange({ childcareNeed: value.childcareNeed === need ? null : need })
                  }
                />
              ))}
            </ChoiceGrid>
          </View>
        </Question>
      ) : null}
      {shows('childcare_need') ? missingText('childcare_need') : null}

      {showSensitive && shows('specific_needs') ? (
        <View className="gap-xs">
          <AuthTextField
            testID={`${testIDPrefix}-specific-needs`}
            label={label('specific_needs', t('onboarding:specificNeedsLabel'))}
            hint={help('specific_needs')}
            value={formatSupportNeeds(value.specificNeeds, t)}
            onChangeText={(specificNeeds) => onChange({ specificNeeds })}
            multiline
            // One details text of up to the field's 4000 characters (RAPP-663).
            maxLength={SUPPORT_NEED_DETAIL_MAX_LENGTH}
          />
          <Text className={`text-start text-form text-neutral-700 ${fontClass}`}>
            {t('onboarding:specificNeedsHint')}
          </Text>
          {missingText('specific_needs')}
        </View>
      ) : null}
    </View>
  );
}
