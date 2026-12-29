import type { MetadataRoute } from "next";
import { APP_ICON_192, APP_ICON_512 } from "../../lib/app-icons";

export const dynamic = "force-dynamic";

export function GET() {
  const appName = process.env.PI_WEB_APP_NAME?.trim() || "PI-YUN";
  const manifest: MetadataRoute.Manifest = {
    id: "/",
    name: appName,
    short_name: appName,
    description: "Local web interface for the pi coding agent",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1a1a1a",
    categories: ["developer", "productivity"],
    lang: "en",
    icons: [
      {
        src: APP_ICON_192,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: APP_ICON_512,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };

  return Response.json(manifest, {
    headers: { "content-type": "application/manifest+json" },
  });
}
