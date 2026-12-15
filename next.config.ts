import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Câmera, microfone e tela só para o próprio site.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Não embutir o SDK do Ably no bundle do servidor: assim o import fica como especificador
  // "nu" e o @opennextjs/cloudflare resolve o build correto para o Workers (condição de
  // exportação "workerd" → build fetch, sem `new Function`/eval). Se embutido pelo Turbopack,
  // cairia no build Node (got + `new Function`) e quebraria no Worker. Ver docs/ably-v3.md.
  serverExternalPackages: ["@ably/pubsub-server", "@ably/pubsub-core"],
  // Envio de logos (até 1 MB) pelas Server Actions.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  // Tailwind CSS v4 via loader do Turbopack.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
