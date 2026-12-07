import { INPUT_FRAME_CLASS_NAME } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';

/**
 * The dashboard's ONE native select (RAPP-988), from shadcn's `native-select`.
 * It draws the shared field frame (`INPUT_FRAME_CLASS_NAME`), so it matches
 * Input, Textarea and SelectTrigger: white, h-9, the same border and ring. The
 * chevron sits inset from the edge.
 *
 * The wrapper is inline-level, so the select sizes the way a bare `<select>`
 * did: its content width in a row, the full column in a grid or a stacked
 * label. `min-w-0` lets it shrink to a grid column instead of spilling over
 * the gap. `className` goes to the wrapper (width, grid placement); every
 * other prop, `ref` included, goes to the `<select>`, so react-hook-form's
 * `{...field}` and `register()` work unchanged. The guard in
 * native-select.test.tsx fails when a screen renders a bare `<select>` again.
 */
type NativeSelectProps = Omit<React.ComponentProps<'select'>, 'size'> & {
  readonly size?: 'sm' | 'default';
};

function NativeSelect({ className, size = 'default', ...props }: NativeSelectProps) {
  return (
    <div
      data-slot="native-select-wrapper"
      data-size={size}
      className={cn(
        'group/native-select relative inline-grid min-w-0 has-[select:disabled]:opacity-50',
        className,
      )}
    >
      <select
        data-slot="native-select"
        data-size={size}
        className={cn(
          'h-9 w-full min-w-0 appearance-none py-1 pe-9 ps-3 text-sm text-foreground disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=sm]:h-8',
          INPUT_FRAME_CLASS_NAME,
        )}
        {...props}
      />
      <ChevronDownIcon
        aria-hidden="true"
        data-slot="native-select-icon"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

function NativeSelectOption({ className, ...props }: React.ComponentProps<'option'>) {
  return (
    <option
      data-slot="native-select-option"
      className={cn('bg-[Canvas] text-[CanvasText]', className)}
      {...props}
    />
  );
}

function NativeSelectOptGroup({ className, ...props }: React.ComponentProps<'optgroup'>) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn('bg-[Canvas] text-[CanvasText]', className)}
      {...props}
    />
  );
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption };
