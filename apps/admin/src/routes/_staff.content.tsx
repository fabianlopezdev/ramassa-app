import { createFileRoute } from '@tanstack/react-router';

/**
 * The content pages' shared address, with no page of its own: each list is a
 * menu entry under the app tab where the player meets it (RAPP-999), so the
 * old Continguts tab bar is gone. A route with no component renders its child.
 */
export const Route = createFileRoute('/_staff/content')({});
