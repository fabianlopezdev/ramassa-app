/**
 * Small faults of the players' sign-up screens (RAPP-1063), held by reading the
 * wiring: the code step's sentence, a failed save above the button, and the
 * childcare question asked of her in her own voice.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

const sourceRoot = resolve(import.meta.dir, '..');
const read = (path: string) => readFileSync(resolve(sourceRoot, path), 'utf8');

describe('the sign-up screens', () => {
  test('the code step says a code was sent only when one was', () => {
    const screen = read('app/(auth)/email-login.tsx');
    expect(screen).toContain("t(codeStep.wasSent ? 'emailOtpSentBody' : 'emailOtpOwnCodeBody', {");
    const form = read('components/auth/email-otp-form.tsx');
    expect(form).toContain('onSent(email, true);');
    expect(form).toContain('onSent(email, false);');
  });

  test('a failed send sits above the main button, and only while there is one', () => {
    const walker = read('components/forms/form-walker.tsx');
    expect(walker).toMatch(/actionNotice=\{\s*failure === null \? undefined : \(/);
    const frame = read('components/onboarding/wizard-frame.tsx');
    expect(frame).toMatch(/<View className="gap-sm">\s*\{actionNotice\}\s*<AuthSubmitButton/);
  });

  test('she reads the childcare question as asked of her; staff read it about her', () => {
    const fields = read('components/profile/season-answer-fields.tsx');
    expect(fields).toContain("audience = 'staff'");
    expect(fields).toContain("'onboarding:childcareNeedOwnLabel'");
    for (const path of [
      'components/onboarding/season-wizard-step.tsx',
      'components/authorization/reregistration-steps.tsx',
    ]) {
      expect(read(path)).toMatch(/<SeasonAnswerFields\s+audience="self"/);
    }
    expect(read('components/profile/profile-form-fields.tsx')).toContain('audience={audience}');
    expect(read('components/profile/season-answer-rows.tsx')).toContain(
      "t('onboarding:childcareNeedOwnLabel')",
    );
  });
});
