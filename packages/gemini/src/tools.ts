/**
 * JSON Schema → Gemini function declaration.
 *
 * Gemini accepts a strict subset of OpenAPI 3.0 schema, not arbitrary JSON
 * Schema. Passing an unsupported keyword is a hard 400 on the *whole request*,
 * not a per-tool warning — one over-specified tool takes the entire turn down.
 * Since tool schemas come from third-party MCP servers we do not control, they
 * are sanitised rather than trusted.
 */

/** Gemini's `Type` enum values, as the wire format expects them. */
type GeminiType =
  | 'STRING'
  | 'NUMBER'
  | 'INTEGER'
  | 'BOOLEAN'
  | 'ARRAY'
  | 'OBJECT';

export interface GeminiSchema {
  type?: GeminiType;
  format?: string;
  description?: string;
  nullable?: boolean;
  enum?: string[];
  items?: GeminiSchema;
  properties?: Record<string, GeminiSchema>;
  required?: string[];
  anyOf?: GeminiSchema[];
  minItems?: string;
  maxItems?: string;
}

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters?: GeminiSchema;
}

/** Keywords Gemini rejects outright. Dropped silently — they are advisory. */
const UNSUPPORTED_KEYWORDS = new Set([
  '$schema',
  '$id',
  '$ref',
  '$defs',
  'definitions',
  'additionalProperties',
  'patternProperties',
  'oneOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
  'const',
  'default',
  'examples',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'uniqueItems',
  'readOnly',
  'writeOnly',
  'title',
]);

const TYPE_MAP: Record<string, GeminiType> = {
  string: 'STRING',
  number: 'NUMBER',
  integer: 'INTEGER',
  boolean: 'BOOLEAN',
  array: 'ARRAY',
  object: 'OBJECT',
  null: 'STRING',
};

/** Gemini's constraint on function names. */
const VALID_NAME = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/;

export function isValidToolName(name: string): boolean {
  return VALID_NAME.test(name);
}

/**
 * Convert one tool to a Gemini declaration.
 *
 * Returns null for a tool Gemini cannot represent — an invalid name, or a
 * parameter schema that sanitises down to nothing usable. Dropping one tool
 * degrades capability; sending it fails the turn.
 */
export function toFunctionDeclaration(tool: {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}): GeminiFunctionDeclaration | null {
  if (!isValidToolName(tool.name)) return null;

  const declaration: GeminiFunctionDeclaration = {
    name: tool.name,
    // An empty description measurably worsens tool selection, so give the
    // model at least the name to reason about.
    description: tool.description?.trim() || tool.name,
  };

  const parameters = sanitizeSchema(tool.parameters);
  // Gemini rejects an OBJECT schema with no properties; omit instead.
  if (parameters && hasUsableShape(parameters)) {
    declaration.parameters = parameters;
  }

  return declaration;
}

export function toFunctionDeclarations(
  tools: readonly {
    name: string;
    description: string;
    parameters?: Record<string, unknown>;
  }[],
): GeminiFunctionDeclaration[] {
  const out: GeminiFunctionDeclaration[] = [];
  const seen = new Set<string>();
  for (const tool of tools) {
    const declaration = toFunctionDeclaration(tool);
    // Duplicate names are a 400. Last registration wins elsewhere in the
    // registry, so keep the first here and let the registry own precedence.
    if (!declaration || seen.has(declaration.name)) continue;
    seen.add(declaration.name);
    out.push(declaration);
  }
  return out;
}

/**
 * Recursively strip a JSON Schema down to what Gemini accepts.
 *
 * Depth-bounded: a `$ref` cycle in a hostile MCP schema would otherwise
 * recurse until the stack gives out.
 */
export function sanitizeSchema(
  schema: unknown,
  depth = 0,
): GeminiSchema | undefined {
  if (depth > 8 || !schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return undefined;
  }

  const input = schema as Record<string, unknown>;
  const out: GeminiSchema = {};

  const type = normalizeType(input['type']);
  if (type) out.type = type;

  if (typeof input['description'] === 'string') {
    out.description = input['description'];
  }
  if (typeof input['format'] === 'string' && isSupportedFormat(input['format'])) {
    out.format = input['format'];
  }
  if (input['nullable'] === true) out.nullable = true;

  // A union of literals is expressible as an enum; anything richer is not.
  const enumValues = input['enum'];
  if (Array.isArray(enumValues) && enumValues.length > 0) {
    out.enum = enumValues.map((v) => String(v));
    out.type ??= 'STRING';
  }

  if (out.type === 'ARRAY' || input['items']) {
    const items = sanitizeSchema(input['items'], depth + 1);
    if (items) {
      out.items = items;
      out.type = 'ARRAY';
    }
  }

  const properties = input['properties'];
  if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
    const cleaned: Record<string, GeminiSchema> = {};
    for (const [key, value] of Object.entries(properties)) {
      const child = sanitizeSchema(value, depth + 1);
      if (child) cleaned[key] = child;
    }
    if (Object.keys(cleaned).length > 0) {
      out.properties = cleaned;
      out.type = 'OBJECT';
    }
  }

  const required = input['required'];
  if (Array.isArray(required)) {
    // A required key whose property was dropped would be unsatisfiable.
    const names = required
      .filter((r): r is string => typeof r === 'string')
      .filter((r) => !out.properties || r in out.properties);
    if (names.length > 0) out.required = names;
  }

  const anyOf = input['anyOf'];
  if (Array.isArray(anyOf)) {
    const branches = anyOf
      .map((branch) => sanitizeSchema(branch, depth + 1))
      .filter((b): b is GeminiSchema => b !== undefined);
    if (branches.length > 0) out.anyOf = branches;
  }

  // Array bounds cross the wire as strings in the OpenAPI subset.
  if (typeof input['minItems'] === 'number') out.minItems = String(input['minItems']);
  if (typeof input['maxItems'] === 'number') out.maxItems = String(input['maxItems']);

  return Object.keys(out).length > 0 ? out : undefined;
}

/** Exposed for tests — the keyword list is the whole point of this module. */
export function isUnsupportedKeyword(keyword: string): boolean {
  return UNSUPPORTED_KEYWORDS.has(keyword);
}

function normalizeType(value: unknown): GeminiType | undefined {
  if (typeof value === 'string') return TYPE_MAP[value.toLowerCase()];
  // `type: ["string", "null"]` is JSON Schema's nullable idiom.
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry !== 'string' || entry === 'null') continue;
      const mapped = TYPE_MAP[entry.toLowerCase()];
      if (mapped) return mapped;
    }
  }
  return undefined;
}

function isSupportedFormat(format: string): boolean {
  return ['date-time', 'date', 'time', 'duration', 'int32', 'int64', 'float', 'double', 'enum'].includes(
    format,
  );
}

function hasUsableShape(schema: GeminiSchema): boolean {
  if (schema.properties && Object.keys(schema.properties).length > 0) return true;
  return schema.type !== undefined && schema.type !== 'OBJECT';
}
