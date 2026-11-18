export interface FieldSchema {
  description?:string;
  type: "string" | "integer" | "array";
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  items?: { type: "string" };
}

export interface InputSchema {
  type: "object";
  properties: Record<string, FieldSchema>;
  required: string[];
  additionalProperties: false;
}

export function objectSchema(properties: Record<string, FieldSchema>, required = Object.keys(properties)): InputSchema {
  return { type: "object", properties, required, additionalProperties: false };
}

export const stringField: FieldSchema = { type: "string", maxLength: 1048576 };
export const pathField: FieldSchema = { type: "string", maxLength: 512 };

export function validateInput(schema: InputSchema, value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("tool input must be an object");
  const input = value as Record<string, unknown>;
  for (const key of schema.required) if (!(key in input)) throw new Error(`missing tool input: ${key}`);
  for (const [key, item] of Object.entries(input)) {
    const field = schema.properties[key];
    if (!field) throw new Error(`unknown tool input: ${key}`);
    if (field.type === "string" && (typeof item !== "string" || Buffer.byteLength(item) > (field.maxLength ?? 1048576))) throw new Error(`invalid string input: ${key}`);
    if (field.type === "array" && (!Array.isArray(item) || item.length > 128 || item.some((arg) => typeof arg !== "string" || arg.includes("\0") || Buffer.byteLength(arg) > 65536))) throw new Error(`invalid argument array: ${key}`);
    if (field.type === "integer" && (typeof item !== "number" || !Number.isSafeInteger(item) || item < (field.minimum ?? 0) || item > (field.maximum ?? Number.MAX_SAFE_INTEGER))) throw new Error(`invalid numeric input: ${key}`);
  }
}
