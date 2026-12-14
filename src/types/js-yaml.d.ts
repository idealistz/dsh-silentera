declare module 'js-yaml' {
  export interface TypeOptions {
    kind: 'scalar' | 'sequence' | 'mapping'
    construct?: (data: unknown) => unknown
  }
  export class Type {
    constructor(tag: string, options: TypeOptions)
  }
  export const DEFAULT_SCHEMA: { extend(types: Type[]): unknown }
  export function load(input: string, options?: { schema?: unknown }): unknown
  const yaml: {
    Type: typeof Type
    DEFAULT_SCHEMA: typeof DEFAULT_SCHEMA
    load: typeof load
  }
  export default yaml
}