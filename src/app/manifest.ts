import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GLAN — Guided Learning AI Notebook",
    short_name: "GLAN",
    description: "Personal Socratic AI tutor, learning roadmap, and interactive whiteboard.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafd",
    theme_color: "#f8fafd",
    orientation: "any",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
