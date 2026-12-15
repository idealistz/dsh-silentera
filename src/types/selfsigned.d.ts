declare module 'selfsigned' {
  export interface GenerateResult {
    cert: string
    private: string
    public: string
  }
  export function generate(
    attrs: Array<{ name: string; value?: string }>,
    options?: {
      keySize?: number
      algorithm?: string
      extensions?: Array<Record<string, unknown>>
    },
  ): GenerateResult | Promise<GenerateResult>
}