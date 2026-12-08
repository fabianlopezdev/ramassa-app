/**
 * Design tokens: the single source of truth for every color, dimension, and
 * typographic value in both apps (ADR-015). No component, config, or stylesheet
 * anywhere in the codebase may hardcode a hex code, pixel value, or radius. They
 * reference these tokens instead. Change a value here and it changes everywhere.
 *
 * Consumed by the mobile NativeWind config (`apps/mobile/tailwind.config.js`) and
 * the admin Tailwind theme (`apps/admin/src/styles/app.css` via the vite plugin
 * that calls `tokensToCssVariables`). White-label organizations override the
 * `primary` and `secondary` palettes at runtime from the `organizations` table.
 */

// Neutral ramp for text, surfaces, and borders. Declared first so the page
// colour below can name one of its steps.
const neutral = {
  50: '#F8FAFC',
  100: '#F1F5F9',
  200: '#E2E8F0',
  300: '#CBD5E1',
  400: '#94A3B8',
  500: '#64748B',
  600: '#475569',
  700: '#334155',
  800: '#1E293B',
  900: '#0F172A',
} as const;

export const tokens = {
  colors: {
    // Club identity: blue primary, gold secondary.
    primary: { DEFAULT: '#0077B6', light: '#4DA8DA', dark: '#005A8C' },
    secondary: { DEFAULT: '#FFD166', light: '#FFE08A', dark: '#E6B84D' },

    // Semantic status roles. Never communicate state with color alone (WCAG AA):
    // always pair with an icon or text label.
    success: '#06D6A0',
    warning: '#FFD166',
    error: '#BE123C',
    info: '#118AB2',

    neutral,

    // The warm page canvas behind cards (RAPP-631): the same warm white as the
    // player app's splash screen, so both apps share one paper colour.
    // `page` (RAPP-847): the light grey behind the cards of the player app,
    // on every tab, its tab bar and the header of pushed screens.
    surface: { warm: '#F7F5EE', page: neutral[50] },

    // Service category hues (RAPP-856): each Ajuda category is told apart by
    // a pale wash of one of these, on its icon circle and behind its list.
    // Kept apart from the status colours, so no category reads as an error;
    // `pink` sits on the magenta side, away from the Urgent avisos red.
    category: {
      sky: '#0284C7',
      green: '#16A34A',
      purple: '#9333EA',
      orange: '#EA580C',
      pink: '#DB2777',
      teal: '#0D9488',
      amber: '#D97706',
      indigo: '#4F46E5',
    },

    white: '#FFFFFF',
    black: '#000000',
  },

  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, '2xl': 48, '3xl': 64 },

  radius: { sm: 8, md: 12, lg: 16, xl: 24, full: 9999 },

  // Shared readable baseline for onboarding and its form primitives (RAPP-562).
  fontSize: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    form: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
    '4xl': 36,
    '5xl': 48,
  },

  // Long body copy needs enough room for the bundled Arabic and Farsi fonts.
  // 27dp at the 16dp body size is approximately 1.7em on every platform.
  lineHeight: { body: 27 },

  // Font families are named here; the actual font files (which must render Arabic
  // and Farsi as a first-class concern, per the SPEC Design Direction) are bundled
  // per app. `sans` is the Latin/Cyrillic default; `arabic` and `farsi` carry the
  // RTL scripts so the language switch can select the right family at runtime.
  fontFamily: {
    sans: ['Inter', 'system-ui', 'sans-serif'],
    arabic: ['Noto Kufi Arabic', 'Noto Sans Arabic', 'sans-serif'],
    farsi: ['Vazirmatn', 'Noto Sans Arabic', 'sans-serif'],
  },

  // Minimum and recommended touch-target sizes (WCAG AA / hard constraint). Every
  // interactive element is at least `min`; player-facing controls aim for `recommended`.
  tapTarget: { min: 48, recommended: 56 },

  formField: {
    minHeight: 64,
    textAreaMinHeight: 192,
    focusBorderWidth: 2,
    focusRingWidth: 4,
    width: { short: 96, medium: 160 },
  },

  onboarding: {
    languageHeadingMinHeight: 56,
    logoHeight: 128,
    footerBlurIntensity: 50,
  },

  // The club's logo inside the app (RAPP-907): beside "Hola" at the top of
  // Inici, above the credits at the foot of the profile, and large and faint
  // behind a chat, faint enough that the bubbles and their text stay clear.
  brandLogo: {
    headerSize: 64,
    footerHeight: 96,
    backdropHeight: 320,
    backdropOpacity: 0.07,
  },

  // The funder's mark (RAPP-1011): the official Generalitat identification
  // under "Projecte finançat per", at the foot of the dashboard sidebar and
  // of the app profile. Heights only; the width follows the official file.
  fundingLogo: {
    sidebarHeight: 40,
    profileHeight: 48,
  },

  // The launch splash (RAPP-955): the club shield builds itself in a centred
  // square on the soft brand blue, the tile of the app icon (RAPP-948). The
  // native splash draws the clip's first frame at the same size, so the swap
  // to the animated overlay lines up on every phone. `fadeMs` is the fade into
  // the app; `minDisplayMs` and `maxDisplayMs` bound how long it stays.
  splash: {
    backgroundColor: '#DBE0E9',
    size: 220,
    // Android 12 and later show the splash image in a 288 dp square but only
    // reveal a circle 192 dp across. The shield reaches 0.51 of the image width
    // from its centre, so at 180 dp its corners stay inside the circle.
    androidSize: 180,
    fadeMs: 500,
    minDisplayMs: 600,
    maxDisplayMs: 5_000,
    // The native splash waits for the overlay's first frame to be drawn, at
    // most this long, so the shield never blinks out in between.
    nativeHandOffMaxMs: 500,
  },

  // The login title sits just above a centred block of this height, so every
  // login step puts its title in the same place on a tall screen.
  authForm: { titleAnchorBlockHeight: 276 },
  languageChoice: { shadowInlineOffset: 2, shadowBlockOffset: 3 },
  checkmark: {
    size: 24,
    strokeWidth: 3,
    short: { x: 4, y: 11, length: 8, angle: '45deg' },
    long: { x: 9.66, y: 16.66, length: 15, angle: '-48deg' },
  },

  // How wide a player screen's content is allowed to grow (RAPP-80). The player app
  // is the phone app exported to the browser (ADR-008), so without a ceiling a form
  // spans a whole desktop window: a single email field a metre wide. `form` is one
  // column of inputs, `page` is a reading or listing column.
  //
  // Both sit above the widest handset this app runs on, so the ceiling can never
  // bind on a phone and change the native layout. The layout container applies them
  // from the `sm` breakpoint up for the same reason.
  contentWidth: { form: 480, page: 768 },

  // Conversation bubbles stay comfortably readable without spanning the full
  // thread width. A percentage keeps the measure responsive at large text and
  // across phone widths while leaving sender alignment visually obvious.
  // A chat bubble (RAPP-899): round corners, and one small corner on the side
  // of the person who wrote it, the bubble's tail.
  messaging: { messageBubbleMaxWidth: '84%', bubbleRadius: 20, bubbleTailRadius: 4 },

  // Client-side upload ceilings, enforced before the R2 upload (ADR-013).
  upload: {
    maxImageBytes: 1_048_576,
    maxImageDimension: 1_200,
    maxVideoBytes: 10_485_760,
    maxDocumentBytes: 10_485_760,
  },

  // Number of flags that auto-hides a forum post pending moderation (ADR-014).
  // `threadLineWidth` (RAPP-884): the line that joins a forum post to its answers.
  forum: { autoHideFlagThreshold: 3, threadLineWidth: 2 },

  // The photo of a preview card (RAPP-921): one landscape shape for every
  // card, cropped to fill it, so a tall photo never makes a tall card.
  photoCard: { aspectRatio: 16 / 9 },
} as const;

export type Tokens = typeof tokens;

type TokenLeaf = string | number | readonly string[];
type TokenTree = { readonly [key: string]: TokenLeaf | TokenTree };

/**
 * Flattens the token tree into CSS custom properties for the Tailwind v4 admin,
 * which is CSS-first and cannot import a TypeScript object directly. Nested keys
 * become kebab-cased segments; numeric dimensions gain a `px` unit, unitless
 * ratios (like `forum.autoHideFlagThreshold`) stay raw, and font-family arrays
 * join into a single font stack.
 *
 * `tokens.colors.primary.DEFAULT` -> `--ramassa-color-primary`
 * `tokens.radius.lg`              -> `--ramassa-radius-lg: 16px`
 * `tokens.spacing.md`             -> `--ramassa-spacing-md: 16px`
 *
 * Returns the declarations wrapped in a `:root { ... }` rule.
 */
export function tokensToCssVariables(source: TokenTree = tokens, prefix = 'ramassa'): string {
  const declarations: string[] = [];

  const dimensionGroups = new Set([
    'spacing',
    'radius',
    'fontSize',
    'lineHeight',
    'tapTarget',
    'contentWidth',
    'formField',
  ]);

  const walk = (value: unknown, path: string[], group: string | null): void => {
    if (Array.isArray(value)) {
      declarations.push(`  --${[prefix, ...path].join('-')}: ${value.join(', ')};`);
      return;
    }

    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        // A `DEFAULT` child collapses onto its parent's name (Tailwind convention),
        // so `colors.primary.DEFAULT` -> `--ramassa-color-primary`.
        const nextPath = key === 'DEFAULT' ? path : [...path, kebabCase(key)];
        walk(child, nextPath, group ?? key);
      }
      return;
    }

    const unit =
      typeof value === 'number' && group !== null && dimensionGroups.has(group) ? 'px' : '';
    declarations.push(`  --${[prefix, ...path].join('-')}: ${String(value)}${unit};`);
  };

  // The `colors` group is renamed to the singular `color` prefix so variables read
  // as `--ramassa-color-primary` rather than `--ramassa-colors-primary`.
  for (const [group, value] of Object.entries(source)) {
    const groupName = group === 'colors' ? 'color' : kebabCase(group);
    walk(value, [groupName], group);
  }

  return `:root {\n${declarations.join('\n')}\n}\n`;
}

function kebabCase(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}
