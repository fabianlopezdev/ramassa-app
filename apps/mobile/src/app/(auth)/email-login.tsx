import { AuthFormError } from '@/components/auth/auth-form-error';
import type { AuthFormLayout } from '@/components/auth/auth-form-layout';
import { AuthScreen } from '@/components/auth/auth-screen';
import { EmailOtpRequestForm, EmailOtpVerifyForm } from '@/components/auth/email-otp-form';
import { ShakeOnError } from '@/components/motion/shake-on-error';
import { useAuthFlowStatus } from '@/lib/auth-flow-status';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export default function EmailLoginScreen() {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const { errorCode, setErrorCode } = useAuthFlowStatus();
  const [codeStep, setCodeStep] = useState<{ email: string; wasSent: boolean } | null>(null);
  const sentToEmail = codeStep?.email ?? null;
  const goBack = () => {
    setErrorCode(null);
    if (sentToEmail) setCodeStep(null);
    else if (router.canGoBack()) router.back();
    else router.replace('/(auth)');
  };
  const renderLayout: AuthFormLayout = (fields, action) => (
    <AuthScreen
      title={sentToEmail ? t('emailOtpSentTitle') : t('emailLoginTitle')}
      subtitle={
        codeStep === null
          ? t('emailOtpFreshHint')
          : // "Ja tinc un codi" sends nothing, so the line says only whose code it is (RAPP-1063).
            t(codeStep.wasSent ? 'emailOtpSentBody' : 'emailOtpOwnCodeBody', {
              email: codeStep.email,
            })
      }
      onBack={goBack}
      bottomAction={action}
    >
      <View className="gap-md" accessibilityLiveRegion="polite">
        {errorCode ? (
          <ShakeOnError errorCode={errorCode}>
            <AuthFormError code={errorCode} />
          </ShakeOnError>
        ) : null}
        {fields}
      </View>
    </AuthScreen>
  );
  return sentToEmail ? (
    <EmailOtpVerifyForm email={sentToEmail} renderLayout={renderLayout} />
  ) : (
    <EmailOtpRequestForm
      onSent={(email, wasSent) => setCodeStep({ email, wasSent })}
      renderLayout={renderLayout}
    />
  );
}
