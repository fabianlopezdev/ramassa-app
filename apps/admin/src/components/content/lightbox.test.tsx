import { Lightbox, type LightboxItem } from '@/components/content/lightbox';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { useState } from 'react';

const photos: readonly LightboxItem[] = [1, 2, 3].map((number) => ({
  id: `photo-${number}`,
  objectKeyOrUrl: `https://example.test/photo-${number}.jpg`,
  alt: `Photo ${number}`,
  caption: number === 2 ? 'Second caption' : null,
  details: `Shared by Ana ${number}`,
}));

const labels = {
  previous: 'Previous',
  next: 'Next',
  close: 'Close',
  counter: (position: number, total: number) => `${position} of ${total}`,
};

function Harness({ start, onClose }: { readonly start: number; readonly onClose: () => void }) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <Lightbox
      items={photos}
      index={index}
      onIndexChange={setIndex}
      onClose={() => {
        setIndex(null);
        onClose();
      }}
      labels={labels}
      mediaWorkerUrl="https://media.example.test"
      accessToken="token"
    />
  );
}

test('the lightbox moves through the list with arrows and keys, and closes (RAPP-1016)', () => {
  const onClose = mock(() => undefined);
  render(<Harness start={0} onClose={onClose} />);

  expect(screen.getByTestId('lightbox-counter').textContent).toBe('1 of 3');
  expect(screen.queryByTestId('lightbox-previous')).toBeNull();
  expect(screen.getByTestId('lightbox-image').getAttribute('src')).toBe(
    'https://example.test/photo-1.jpg',
  );

  fireEvent.click(screen.getByTestId('lightbox-next'));
  expect(screen.getByTestId('lightbox-counter').textContent).toBe('2 of 3');
  expect(screen.getByText('Second caption')).toBeTruthy();
  expect(screen.getByText('Shared by Ana 2')).toBeTruthy();

  fireEvent.keyDown(screen.getByTestId('lightbox'), { key: 'ArrowRight' });
  expect(screen.getByTestId('lightbox-counter').textContent).toBe('3 of 3');
  expect(screen.queryByTestId('lightbox-next')).toBeNull();

  fireEvent.keyDown(screen.getByTestId('lightbox'), { key: 'ArrowLeft' });
  expect(screen.getByTestId('lightbox-counter').textContent).toBe('2 of 3');

  fireEvent.click(screen.getByTestId('lightbox-close'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('lightbox')).toBeNull();
});
