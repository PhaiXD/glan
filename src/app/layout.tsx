import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Thai } from "next/font/google";
import { cookies } from "next/headers";
import "katex/dist/katex.min.css";
import "./globals.css";
import { LocaleProvider, LOCALE_COOKIE } from "@/lib/i18n/provider";
import { DriveProvider } from "@/lib/drive/provider";
import { ThemeProvider } from "@/lib/theme/provider";
import type { Locale } from "@/lib/i18n/messages";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const thai = Noto_Sans_Thai({ variable: "--font-thai", subsets: ["thai"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "GLAN — Guided Learning AI Notebook",
  description: "Your personal Socratic AI tutor, roadmap and whiteboard.",
  appleWebApp: { capable: true, title: "GLAN", statusBarStyle: "default" },
  applicationName: "GLAN",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#f8fafd",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const store = await cookies();
  const locale: Locale = store.get(LOCALE_COOKIE)?.value === "th" ? "th" : "en";
  const googleClientId = (
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    ""
  ).trim();
  return (
    <html lang={locale} className={`${inter.variable} ${thai.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('glan_theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme:dark)').matches))document.documentElement.classList.add('dark');}catch(e){}})();`,
          }}
        />
      </head>
      <body className="h-full">
        <ThemeProvider>
          <LocaleProvider initial={locale}>
            <DriveProvider clientId={googleClientId}>{children}</DriveProvider>
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
