// Nitro's virtual module, resolved at build time inside a Nuxt app.
declare module "#imports" {
  export function useRuntimeConfig(): Record<string, unknown>;
}
