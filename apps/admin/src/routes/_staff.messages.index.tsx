import { Card } from '@/components/ui/card';
import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export const Route = createFileRoute('/_staff/messages/')({
  component: StaffMessagesLanding,
});

function StaffMessagesLanding() {
  const { t } = useTranslation('messaging');
  return (
    <Card asChild>
      <section
        data-testid="conversation-empty-pane"
        className="grid min-h-72 place-content-center gap-2 text-center md:h-full"
      >
        <h2 className="text-lg font-semibold">{t('selectConversationTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('selectConversationBody')}</p>
      </section>
    </Card>
  );
}
