import { z } from 'zod';

export const STATUSES = ['draft', 'in_review', 'approved', 'deprecated'] as const;
export type Status = (typeof STATUSES)[number];

export const ALIAS_RE = /^\{([a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*)\}$/;
export const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const Meta = z
  .object({
    status: z.enum(STATUSES),
    by: z.string().min(1).describe('"agent" or the GitHub login of the human who approved'),
    note: z.string().nullish().describe('path under design/ to the latest review note'),
    replacedBy: z.string().nullish().describe('set when deprecated'),
  })
  .strict();
export type Meta = z.infer<typeof Meta>;

/**
 * Contrast pair: [foreground token, background token, size?], or an object that can name the opaque surface under a
 * translucent background (`over`) or exempt the pair with a reason (WCAG exempts disabled controls, for example).
 * Size `ui` is WCAG 1.4.11 non-text contrast (3:1) for borders, focus rings and icons.
 */
export const Pair = z.union([
  z.tuple([z.string(), z.string()]),
  z.tuple([z.string(), z.string(), z.enum(['body', 'large', 'ui'])]),
  z.object({
    fg: z.string(), bg: z.string(), size: z.enum(['body', 'large', 'ui']).optional(),
    over: z.string().optional().describe('opaque surface under a translucent bg'),
    exempt: z.string().min(3).optional().describe('why this pair is exempt, e.g. "disabled state"'),
  }).strict(),
]);
export type Pair = z.infer<typeof Pair>;

export const FileMeta = Meta.extend({
  pairs: z.array(Pair).optional().describe('text/surface pairs checked for contrast in every theme'),
}).strict();
export type FileMeta = z.infer<typeof FileMeta>;

const Ext = <T extends z.ZodType>(m: T) => z.object({ designhub: m }).passthrough();

/* ---------- DTCG 2025.10 values ---------- */

export const Alias = z.string().regex(ALIAS_RE, 'alias must look like {group.token}');
const orAlias = <T extends z.ZodType>(t: T) => z.union([Alias, t]);

export const COLOR_SPACES = [
  'srgb', 'srgb-linear', 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz-d65', 'xyz-d50',
] as const;
export const ColorValue = z
  .object({
    colorSpace: z.enum(COLOR_SPACES),
    components: z.array(z.union([z.number(), z.literal('none')])).length(3),
    alpha: z.number().min(0).max(1).optional(),
    hex: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  })
  .strict();
export type ColorValue = z.infer<typeof ColorValue>;

export const DimensionValue = z.object({ value: z.number(), unit: z.enum(['px', 'rem']) }).strict();
export type DimensionValue = z.infer<typeof DimensionValue>;
export const DurationValue = z.object({ value: z.number().min(0), unit: z.enum(['ms', 's']) }).strict();
export type DurationValue = z.infer<typeof DurationValue>;
export const FontFamilyValue = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);
export const FontWeightValue = z.union([
  z.number().int().min(1).max(1000),
  z.enum(['thin', 'hairline', 'extra-light', 'ultra-light', 'light', 'normal', 'regular', 'book', 'medium', 'semi-bold', 'demi-bold', 'bold', 'extra-bold', 'ultra-bold', 'black', 'heavy', 'extra-black', 'ultra-black']),
]);
export const CubicBezierValue = z.tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()]);
export const TypographyValue = z
  .object({
    fontFamily: orAlias(FontFamilyValue),
    fontSize: orAlias(DimensionValue),
    fontWeight: orAlias(FontWeightValue),
    letterSpacing: orAlias(DimensionValue).optional(),
    lineHeight: orAlias(z.number()),
  })
  .strict();
const ShadowLayer = z
  .object({
    color: orAlias(ColorValue),
    offsetX: orAlias(DimensionValue),
    offsetY: orAlias(DimensionValue),
    blur: orAlias(DimensionValue),
    spread: orAlias(DimensionValue),
    inset: z.boolean().optional(),
  })
  .strict();
export const ShadowValue = z.union([ShadowLayer, z.array(ShadowLayer).min(1)]);
/** DTCG transition: how screens and overlays move. Presets and the reduced-motion fallback live in $extensions.designhub. */
export const TransitionValue = z
  .object({
    duration: orAlias(DurationValue),
    delay: orAlias(DurationValue).optional(),
    timingFunction: orAlias(CubicBezierValue),
  })
  .strict();
export const MOTION_PRESETS = ['fade', 'push', 'pop', 'slide-up', 'scale', 'shared', 'rise', 'none'] as const;
/** DTCG gradient: color stops. The angle (linear) or shape (radial) lives in $extensions.designhub. */
export const GradientValue = z.array(z.object({ color: orAlias(ColorValue), position: orAlias(z.number().min(0).max(1)) }).strict()).min(2);

/** Font names the app loads for a family, by weight. React Native has one font per weight: {"600": "Inter_600SemiBold"}. */
export const FontFaces = z.record(z.string().regex(/^[1-9]00$/, 'weights are 100 to 900'), z.string().min(1)).refine((f) => Object.keys(f).length > 0, 'needs at least one weight');

export const TOKEN_TYPES = {
  color: ColorValue,
  dimension: DimensionValue,
  fontFamily: FontFamilyValue,
  fontWeight: FontWeightValue,
  duration: DurationValue,
  cubicBezier: CubicBezierValue,
  number: z.number(),
  typography: TypographyValue,
  shadow: ShadowValue,
  transition: TransitionValue,
  gradient: GradientValue,
} as const;
export type TokenType = keyof typeof TOKEN_TYPES;
export const TokenTypeEnum = z.enum(Object.keys(TOKEN_TYPES) as [TokenType, ...TokenType[]]);

/** A token node. The $value is checked per $type by the validator (types inherit from groups). */
export const TokenNode = z
  .object({
    $value: z.unknown(),
    $type: TokenTypeEnum.optional(),
    $description: z.string().optional(),
    $deprecated: z.union([z.boolean(), z.string()]).optional(),
    $extensions: Ext(
      Meta.partial()
        .extend({ preset: z.enum(MOTION_PRESETS).optional(), reduced: z.enum(MOTION_PRESETS).optional(), angle: z.number().min(0).max(360).optional(), shape: z.enum(['linear', 'radial']).optional(), faces: FontFaces.optional() })
        .strict(),
    ).optional(),
  })
  .strict();

/* ---------- Files ---------- */

export const TokenFile = z
  .object({
    $schema: z.string().optional(),
    $description: z.string().optional(),
    $extensions: Ext(FileMeta),
  })
  .catchall(z.unknown());

const PropValues = z.union([z.array(z.string().regex(KEBAB_RE)).min(1), z.enum(['boolean', 'string', 'number'])]);

export const Contract = z
  .object({
    $schema: z.string().optional(),
    name: z.string().regex(KEBAB_RE),
    description: z.string().max(140).optional(),
    anatomy: z.array(z.string().regex(/^[a-z0-9-]+\??$/)).min(1),
    props: z.record(z.string(), PropValues).optional(),
    states: z.array(z.string().regex(KEBAB_RE)).min(1),
    async: z.boolean().optional().describe('true when the component waits on async work (requires a loading state)'),
    tokens: z.record(z.string(), Alias),
    a11y: z
      .object({
        role: z.string().optional(),
        minTarget: z.number().optional(),
        focusRing: Alias.optional(),
        label: z.string().optional(),
      })
      .catchall(z.unknown())
      .optional(),
    rules: z.array(z.string().max(120)).optional(),
    impl: z.string().optional(),
    preview: z.string().regex(/^\/[^\s"<>]*$/).max(200).optional().describe('path on the preview deployment that renders this component, e.g. /design/button'),
    $extensions: Ext(Meta),
  })
  .strict();
export type Contract = z.infer<typeof Contract>;

export const Flow = z
  .object({
    $schema: z.string().optional(),
    name: z.string().regex(KEBAB_RE),
    description: z.string().max(140).optional(),
    nodes: z
      .array(
        z
          .object({
            id: z.string().regex(KEBAB_RE),
            label: z.string().optional(),
            screen: z.string().optional(),
            states: z.array(z.string()).optional(),
          })
          .strict(),
      )
      .min(1),
    edges: z.array(z.object({ from: z.string(), to: z.string(), on: z.string().optional() }).strict()),
    $extensions: Ext(Meta),
  })
  .strict();
export type Flow = z.infer<typeof Flow>;

/** Data stored in an icon's <metadata> element. */
export const IconMeta = z.object({ designhub: Meta, tags: z.array(z.string()).optional() }).strict();
export type IconMeta = z.infer<typeof IconMeta>;

export const MANIFEST_MAX_BYTES = 1200;
export const Manifest = z
  .object({
    v: z.literal(1),
    /** generator version that wrote manifest.json and generated/ (see GENERATOR_VERSION) */
    gen: z.number().int().optional(),
    name: z.string(),
    stack: z.string(),
    /** what tokens.ts and the code check speak: CSS when absent */
    target: z.enum(['react-native']).optional(),
    /** the brand repo this system inherits from: owner/repo@sha7 (design/brand.lock.json) */
    brand: z.string().optional(),
    /** preview deployment URL template; placeholders {pr} {branch} {sha} {path} */
    preview: z.string().optional(),
    themes: z.array(z.string()),
    tokens: z.record(z.string(), z.union([z.number(), z.string()])),
    components: z.record(z.string(), z.union([z.enum(STATUSES), z.number()])),
    icons: z.number(),
    flows: z.array(z.string()),
    pending: z.number(),
    rejected: z.number().optional(),
    /** screens and patterns by status (design/screens, design/patterns) */
    screens: z.partialRecord(z.enum(STATUSES), z.number()).optional(),
    /** open review comments (design/comments) */
    comments: z.number().optional(),
    /** open discovery questions (design/questions) */
    questions: z.number().optional(),
    rev: z.string(),
  })
  .strict();
export type Manifest = z.infer<typeof Manifest>;

export const SCHEMAS = { tokens: TokenFile, contract: Contract, flow: Flow, manifest: Manifest } as const;
