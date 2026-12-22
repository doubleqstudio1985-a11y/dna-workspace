import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DNA workspace", short_name: "DNA", start_url: "/", display: "standalone", lang: "vi", background_color: "#0a0a0b", theme_color: "#0a0a0b",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
