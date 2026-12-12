/**
 * The shell every wizard step renders inside (RAPP-21): in-screen header with
 * back and a visual progress bar, keyboard-safe scrolling body, and the
 * primary action pinned at the bottom through the shared login form layout.
 *
 * The header is in-screen, not the native stack header, for the same reasons
 * the dev menu's is (RAPP-93/94): the native header vanishes under RTL on
 * Android and its custom subviews have upstream RTL defects, and this flow is
 * the first thing an Arabic-speaking player ever sees.
 *
 * Progress is a BAR plus a "step X of Y" line, not just text: the SPEC's
 * low-literacy rule is visual progress, and five segments filling up needs no
 * reading at all.
 *
 * Inside the wizard, staff wording of a built-in screen (RAPP-612) replaces
 * the title, intro and button the screen passes, in her language only, and a
 * help line staff wrote shows first in the body. Validation messages are the
 * screens' own and never change.
 *
 * A Ramassà screen and a form's screen (RAPP-771) pass their own help line
 * and main button (`formScreenTextsIn`, the rule the Control Center
 * previews).
 *
 * The Fitxa fields placed on a built-in screen (RAPP-655) follow the screen's
 * own questions. Continue checks and saves them before the screen's own
 * Continue runs; Back saves them.
 */

import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { AuthTitle } from '@/components/auth/auth-title';
import { FormScreen } from '@/components/layout/form-screen';
import { usePlacedFields } from '@/components/onboarding/placed-fields';
import { QuestionHelp } from '@/components/onboarding/question-help';
import { WizardProgress } from '@/components/onboarding/wizard-progress';
import { WizardValidationSummary } from '@/components/onboarding/wizard-validation-summary';
import { useScreenEntrance } from '@/lib/screen-entrance';
import { useScreenWording } from '@/lib/screen-wording';
import { useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  WIZARD_QUESTION_SCREENS,
  type DetailScreen,
  type WizardStepKey,
} from '@ramassa/shared/intake';

/** Question screens followed by review, introduction and app terms. */
const WIZARD_TOTAL_STEPS = WIZARD_QUESTION_SCREENS.length + 3;

export interface WizardFrameProps {
  /** Stable identity, independent of language and position in a personalized wizard. */
  readonly screenId?:
    | WizardStepKey
    | DetailScreen
    | 'documentation-details'
    | 'applicant-status-details'
    | `needs-detail:${string}`;
  /**
   * Omit outside the wizard. The profile edit screen reuses this frame for its
   * header, keyboard handling and pinned action, but it is not step N of
   * anything: showing a progress bar there would promise a sequence that does
   * not exist.
   */
  readonly stepNumber?: number;
  readonly scrollEnabled?: boolean;
  /**
   * How many screens she will see. Fewer than the full wizard when staff or an
   * entity already answered whole screens (RAPP-300).
   */
  readonly totalSteps?: number;
  /** The flow's name over the progress; the sign-up's "Alta a l'app" when omitted. */
  readonly flowLabel?: string;
  readonly title: string;
  readonly intro?: string;
  readonly children: ReactNode;
  readonly continueLabel: string;
  readonly onContinue: () => void;
  readonly isContinueBusy?: boolean;
  /** Omit on the first step: there is nowhere to go back to. */
  readonly onBack?: () => void;
  /** A Ramassà or form screen's own help line (RAPP-771); its button comes as `continueLabel`. */
  readonly help?: string;
  /** Above the progress: the staff tablet's way back to the coach and her language (RAPP-773). */
  readonly header?: ReactNode;
  /**
   * A line pinned above the main button, such as a failed send (RAPP-1063).
   * Undefined in the normal state, so the button never moves.
   */
  readonly actionNotice?: ReactNode;
}

export function WizardFrame(props: WizardFrameProps) {
  return <WizardFrameContent key={props.screenId} {...props} />;
}

function WizardFrameContent({
  screenId,
  stepNumber,
  scrollEnabled,
  totalSteps = WIZARD_TOTAL_STEPS,
  flowLabel,
  title,
  intro,
  children,
  continueLabel,
  onContinue,
  isContinueBusy,
  onBack,
  help,
  header,
  actionNotice,
}: WizardFrameProps) {
  const { entrance, edit } = useLocalSearchParams<{ entrance?: string; edit?: string }>();
  const showProgress = stepNumber !== undefined && edit !== '1';
  const entranceMode = useScreenEntrance(screenId, entrance !== 'none' && edit !== '1');
  const wording = useScreenWording(screenId);
  const { t } = useTranslation('onboarding');
  const added = usePlacedFields(screenId);

  return (
    <FormScreen
      entrance={entranceMode}
      scrollEnabled={added.isDrawing ? false : scrollEnabled}
      navigation={
        <View>
          {header === undefined ? null : <View className="px-lg pt-sm">{header}</View>}
          <WizardProgress
            step={showProgress ? stepNumber : undefined}
            total={totalSteps}
            flowLabel={flowLabel}
            onBack={
              onBack === undefined || !added.hasQuestions
                ? onBack
                : () => {
                    added.save();
                    onBack();
                  }
            }
          />
        </View>
      }
      heading={
        <AuthTitle
          title={wording.text('title', title)}
          subtitle={wording.text('intro', intro)}
          align="start"
        />
      }
      bottomAction={
        <View className="gap-sm">
          {actionNotice}
          <AuthSubmitButton
            label={wording.text('continue_label', continueLabel)}
            onPress={
              added.hasQuestions
                ? () => {
                    if (added.checkAndSave()) onContinue();
                  }
                : onContinue
            }
            isLoading={isContinueBusy}
          />
        </View>
      }
    >
      <View className="gap-lg">
        <QuestionHelp text={wording.help ?? help ?? null} />
        {children}
        <WizardValidationSummary
          testID="wizard-added-errors"
          isVisible={added.hasErrors}
          message={t('errorSummary')}
        />
        {added.fields}
      </View>
    </FormScreen>
  );
}
