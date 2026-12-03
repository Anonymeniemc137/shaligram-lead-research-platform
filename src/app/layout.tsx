import type { Metadata } from "next";
// Fonts are bundled with the app (no request to Google at build or run time).
import "@fontsource/fira-sans/latin-400.css";
import "@fontsource/fira-sans/latin-500.css";
import "@fontsource/fira-sans/latin-600.css";
import "@fontsource/fira-sans/latin-700.css";
import "@fontsource/fira-code/latin-400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Lead Research", template: "%s · Lead Research" },
  description: "AI-assisted prospect research and personalised outreach.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
