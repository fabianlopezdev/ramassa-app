import type { AttendanceParticipant } from '@ramassa/shared/attendance';

/**
 * The rows of a session's sheet (RAPP-1065). The sheet lists every active
 * player and everyone signed up, since a player may come without signing up
 * (RAPP-38). The ones who signed up come first, under their own heading, so
 * the team finds them without scrolling; the rest follow under theirs. With
 * nobody signed up, or everybody, the list needs no headings.
 */
export type AttendanceSheetItem =
  | { readonly kind: 'heading'; readonly key: string; readonly group: 'signedUp' | 'notSignedUp' }
  | {
      readonly kind: 'participant';
      readonly key: string;
      readonly participant: AttendanceParticipant;
    };

export function attendanceSheetItems(
  participants: readonly AttendanceParticipant[],
): readonly AttendanceSheetItem[] {
  const signedUp = participants.filter((participant) => participant.signed_up);
  const others = participants.filter((participant) => !participant.signed_up);
  const rows = (group: readonly AttendanceParticipant[]) =>
    group.map((participant) => ({
      kind: 'participant' as const,
      key: participant.id,
      participant,
    }));
  if (signedUp.length === 0 || others.length === 0) return rows(participants);
  return [
    { kind: 'heading', key: 'heading:signedUp', group: 'signedUp' },
    ...rows(signedUp),
    { kind: 'heading', key: 'heading:notSignedUp', group: 'notSignedUp' },
    ...rows(others),
  ];
}
