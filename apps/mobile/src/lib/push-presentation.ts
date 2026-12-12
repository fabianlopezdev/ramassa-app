/**
 * Presentation policy for a notification received while the app is open.
 *
 * Expo discards foreground notifications unless the app installs a handler.
 * Keep the message visible in the system banner and notification list. Expo
 * requires sound to be enabled for Android's drop-down alert to appear.
 *
 * One exception (RAPP-1019): a chat message that arrives while her chat with
 * the team is open on screen already shows in the thread, so it drops no
 * banner, plays no sound and stays out of the list. The handler only runs
 * while the app is open; in the background the system shows every push.
 */

export interface ForegroundNotificationBehavior {
  readonly shouldShowBanner: boolean;
  readonly shouldShowList: boolean;
  readonly shouldPlaySound: boolean;
  readonly shouldSetBadge: false;
}

const SHOWN: ForegroundNotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
};

const SILENT: ForegroundNotificationBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

function pushContentType(data: unknown): unknown {
  if (data === null || typeof data !== 'object') return undefined;
  return (data as { readonly contentType?: unknown }).contentType;
}

/**
 * How a push received in the foreground is presented.
 *
 * `isOwnChatOpen` is true while her chat with the team is the screen in
 * front. A player has exactly one conversation (unique per organisation and
 * user), and only players receive chat pushes, so every `message` push then
 * belongs to the open chat.
 */
export function foregroundNotificationBehavior(
  data: unknown,
  isOwnChatOpen: boolean,
): ForegroundNotificationBehavior {
  if (isOwnChatOpen && pushContentType(data) === 'message') return SILENT;
  return SHOWN;
}
