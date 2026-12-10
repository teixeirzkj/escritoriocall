import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Saída do build do Cloudflare (OpenNext / wrangler).
    ".open-next/**",
    ".wrangler/**",
    // Supressor de ruído (RNNoise): arquivos prontos da biblioteca, copiados para /public.
    "public/noise/**",
  ]),
]);

export default eslintConfig;
