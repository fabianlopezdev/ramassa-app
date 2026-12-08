/** One pick list for every dashboard filter: an "all" choice, then options or labelled groups. */
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

export type SelectOption = string | { value: string; label: string };

export interface SelectOptionGroup {
  readonly label: string;
  readonly options: readonly SelectOption[];
}

const toEntry = (option: SelectOption) =>
  typeof option === 'string' ? { value: option, label: option } : option;

export function FilterSelect({
  label,
  value,
  options,
  groups,
  allLabel,
  allValue = '',
  onSelect,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly groups?: readonly SelectOptionGroup[];
  readonly allLabel: string;
  readonly allValue?: string;
  readonly onSelect: (value: string) => void;
}) {
  const id = useId();
  const { i18n } = useTranslation();
  const entries = options.map(toEntry);
  const groupEntries = (groups ?? []).map((group) => ({
    label: group.label,
    entries: group.options.map(toEntry),
  }));
  const known =
    entries.some((entry) => entry.value === value) ||
    groupEntries.some((group) => group.entries.some((entry) => entry.value === value));
  if (value !== allValue && !known) entries.unshift({ value, label: value });
  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        dir={i18n.dir()}
        value={value === allValue ? 'all' : `value:${value}`}
        onValueChange={(next) => onSelect(next === 'all' ? allValue : next.slice(6))}
      >
        <SelectTrigger id={id} className="w-full min-w-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectItem value="all">{allLabel}</SelectItem>
          {entries.map((option) => (
            <SelectItem key={option.value} value={`value:${option.value}`}>
              {option.label}
            </SelectItem>
          ))}
          {groupEntries.map((group) => (
            <SelectGroup key={group.label}>
              <SelectLabel>{group.label}</SelectLabel>
              {group.entries.map((option) => (
                <SelectItem key={option.value} value={`value:${option.value}`}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
