import { fireEvent, render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ImpactReport } from '@ramassa/shared/analytics';
import { ImpactDashboard } from './impact-dashboard';

const report: ImpactReport = {
  version: 1,
  period: { startDate: '2026-03-29', endDate: '2026-03-31', timeZone: 'Europe/Madrid' },
  filters: {},
  availableFilters: {
    categories: [
      {
        id: '62000000-0000-4000-8600-000000000001',
        name: {
          ca: 'Entrenament',
          es: 'Entrenamiento',
          en: 'Training',
          fr: 'Entraînement',
          ar: 'تدريب',
          fa: 'تمرین',
        },
      },
    ],
    entities: [{ id: '62000000-0000-4000-8400-000000000001', name: 'Entity Alpha' }],
  },
  summary: {
    suppressed: false,
    participantCount: 5,
    activeParticipantCount: 5,
    newParticipantCount: 4,
    participatingParticipantCount: 5,
    attendancePresentCount: 5,
    attendanceEligibleCount: 7,
    attendanceMarkedCount: 8,
    attendanceRate: 71.43,
  },
  participantTrend: [
    {
      monthStart: '2026-03-01',
      newParticipantCount: 4,
      participatingParticipantCount: 5,
      attendancePresentCount: 5,
      attendanceEligibleCount: 7,
      attendanceMarkedCount: 8,
      attendanceRate: 71.43,
    },
  ],
  categories: [
    {
      categoryId: '62000000-0000-4000-8600-000000000001',
      categoryName: {
        ca: 'Entrenament',
        es: 'Entrenamiento',
        en: 'Training',
        ar: 'تدريب',
        fa: 'تمرین',
      },
      categoryColor: 'primary',
      participantCount: 5,
      attendancePresentCount: 3,
      attendanceEligibleCount: 4,
      attendanceMarkedCount: 5,
      attendanceRate: 75,
    },
  ],
  demographics: {
    nationalities: [
      { label: 'Syria', suppressed: false, count: 3, small: false },
      { label: 'Bolivia', suppressed: true },
    ],
    ageBands: [{ label: '18-24', suppressed: false, count: 3, small: false }],
  },
  entities: [
    {
      entityId: '62000000-0000-4000-8400-000000000001',
      entityName: 'Entity Alpha',
      suppressed: false,
      participantCount: 3,
      attendancePresentCount: 3,
      attendanceEligibleCount: 4,
      attendanceMarkedCount: 5,
      attendanceRate: 75,
    },
  ],
  forumActivity: { suppressed: false, postCount: 2, replyCount: 2, contributorCount: 3 },
  referrals: { suppressed: false, referralCount: 5, convertedCount: 5, conversionRate: 100 },
};

test('renders canonical KPIs, an accessible trend, suppression, and funding credit', () => {
  const view = render(<ImpactDashboard report={report} onFiltersChange={() => undefined} />);

  expect(view.getByTestId('impact-participants').textContent).toContain('5');
  expect(view.getByTestId('impact-attendance-rate').textContent).toContain('71.43%');
  expect(view.getByRole('img').getAttribute('aria-labelledby')).toContain('impact-trend-title');
  expect(view.getByTestId('impact-trend-table').textContent).toContain('71.43%');
  expect(view.getByTestId('impact-demographic-nationalities').textContent).toContain('Bolivia');
  expect(view.getByTestId('impact-demographic-nationalities').textContent).not.toMatch(
    /Bolivia\s*2/,
  );
  expect(view.queryByTestId('generalitat-funding')).toBeNull();
});

test('the entity filter, the referral numbers and the entities card wait for the entities (RAPP-997)', () => {
  const view = render(<ImpactDashboard report={report} onFiltersChange={() => undefined} />);

  expect(view.queryByLabelText(/Entity|filterEntity/)).toBeNull();
  expect(view.container.querySelector('[name="collaboratingEntityId"]')).toBeNull();
  expect(view.queryByText(/impactReferrals|impactReferralConversion|Referral/)).toBeNull();
  expect(view.queryByText(/impactEntitiesTitle|Collaborating entities/)).toBeNull();
  expect(view.queryByText('Entity Alpha')).toBeNull();
  expect(view.queryByText(/impactActivityTitle|Community and referrals/)).toBeNull();
  expect(view.getByRole('heading', { name: 'nav:tabs.community' })).toBeTruthy();
});

const categoryId = '62000000-0000-4000-8600-000000000001';

function renderDashboard() {
  const onFiltersChange = mock(() => undefined);
  const view = render(<ImpactDashboard report={report} onFiltersChange={onFiltersChange} />);
  return { view, onFiltersChange };
}

test('a category change applies at once', () => {
  const { view, onFiltersChange } = renderDashboard();

  fireEvent.change(view.getByLabelText(/Category|filterCategory/), {
    target: { value: categoryId },
  });

  expect(onFiltersChange).toHaveBeenCalledTimes(1);
  expect(onFiltersChange).toHaveBeenCalledWith({
    startDate: '2026-03-29',
    endDate: '2026-03-31',
    categoryId,
  });
});

test('a complete start date applies at once', () => {
  const { view, onFiltersChange } = renderDashboard();

  fireEvent.change(view.getByLabelText(/Start date|filterStartDate/), {
    target: { value: '2026-03-01' },
  });

  expect(onFiltersChange).toHaveBeenCalledTimes(1);
  expect(onFiltersChange).toHaveBeenCalledWith({ startDate: '2026-03-01', endDate: '2026-03-31' });
});

test('a year still being typed does not apply', () => {
  const { view, onFiltersChange } = renderDashboard();

  fireEvent.change(view.getByLabelText(/Start date|filterStartDate/), {
    target: { value: '0002-03-01' },
  });

  expect(onFiltersChange).not.toHaveBeenCalled();
});

test('a start after the end does not apply', () => {
  const { view, onFiltersChange } = renderDashboard();

  fireEvent.change(view.getByLabelText(/Start date|filterStartDate/), {
    target: { value: '2026-04-01' },
  });

  expect(onFiltersChange).not.toHaveBeenCalled();
  expect(view.getByLabelText(/End date|filterEndDate/).getAttribute('aria-invalid')).toBe('true');
});

test('the card has one button, Imprimeix', () => {
  const print = mock(() => undefined);
  const originalPrint = window.print;
  window.print = print;
  try {
    const { view } = renderDashboard();

    expect(view.queryByRole('button', { name: /filterApply|Aplica/ })).toBeNull();
    expect(view.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(view.getByRole('button', { name: /impactPrint|Imprimeix/ }));
    expect(print).toHaveBeenCalledTimes(1);
  } finally {
    window.print = originalPrint;
  }
});

test('the fields follow the report when the address changes from outside', () => {
  const { view, onFiltersChange } = renderDashboard();

  view.rerender(
    <ImpactDashboard
      report={{
        ...report,
        period: { ...report.period, startDate: '2026-02-01' },
        filters: { categoryId },
      }}
      onFiltersChange={onFiltersChange}
    />,
  );

  expect((view.getByLabelText(/Start date|filterStartDate/) as HTMLInputElement).value).toBe(
    '2026-02-01',
  );
  expect((view.getByLabelText(/Category|filterCategory/) as HTMLSelectElement).value).toBe(
    categoryId,
  );
  expect(onFiltersChange).not.toHaveBeenCalled();
});

test('small cohorts show only the privacy explanation', () => {
  const view = render(
    <ImpactDashboard
      report={{
        ...report,
        summary: { suppressed: true },
        participantTrend: [],
        categories: [],
        forumActivity: { suppressed: true },
        referrals: { suppressed: true },
      }}
      onFiltersChange={() => undefined}
    />,
  );

  expect(view.getByTestId('impact-suppressed')).not.toBeNull();
  expect(view.queryByTestId('impact-participants')).toBeNull();
  expect(view.queryByRole('img')).toBeNull();
});

test('staff see every count on screen, and print folds groups below three into Altres', () => {
  const view = render(
    <ImpactDashboard
      report={{
        ...report,
        demographics: {
          nationalities: [
            { label: 'Syria', suppressed: false, count: 3, small: false },
            { label: 'Bolivia', suppressed: false, count: 2, small: true },
            { label: 'Chile', suppressed: false, count: 1, small: true },
          ],
          ageBands: [{ label: '18-24', suppressed: false, count: 6, small: false }],
        },
      }}
      onFiltersChange={() => undefined}
    />,
  );

  const screen = view.getByTestId('impact-demographic-nationalities');
  expect(screen.textContent).toMatch(/Bolivia\s*2/);
  expect(screen.textContent).toMatch(/Chile\s*1/);
  const printed = view.getByTestId('impact-demographic-nationalities-print');
  expect(printed.textContent).not.toContain('Bolivia');
  expect(printed.textContent).toMatch(/(Altres|impactOtherGroups)\s*3/);
  expect(view.getByTestId('impact-small-groups-note').textContent).toMatch(
    /impactSmallGroupsScreenNote|imprès|printed/,
  );
});
