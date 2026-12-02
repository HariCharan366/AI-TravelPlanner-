import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { AppToaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

const geistSans = Inter({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const appUrl =
  process.env.APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : "http://localhost:3000");

function resolveMetadataBase(): URL {
  try {
    return new URL(appUrl);
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "TravelMate AI — Free AI Trip Planner & Live Route Maps",
    template: "%s | TravelMate AI",
  },
  description:
    "Generate day-by-day itineraries with a multi-step free AI pipeline that validates every plan against your budget, adds live weather, currency conversion, an interactive route map, budget charts, and PDF or .ics export.",
  openGraph: {
    title: "TravelMate AI — Free AI Trip Planner & Live Route Maps",
    description:
      "Multi-step free AI itinerary pipeline with budget validation, live weather, currency conversion, interactive route maps, budget charts, and PDF or .ics export.",
    type: "website",
    siteName: "TravelMate AI",
    images: [
      {
        url: "/images/hero-destination.jpg",
        width: 1200,
        height: 630,
        alt: "TravelMate AI destination preview",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "TravelMate AI — Free AI Trip Planner & Live Route Maps",
    description:
      "Free multi-provider AI trip planner with budget validation, live weather, currency conversion, interactive route maps, and PDF or .ics export.",
    images: ["/images/hero-destination.jpg"],
  },
  icons: {
    icon: "/images/logo-mark.png",
    apple: "/images/logo-mark.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('travelmate-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme:dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
        >
          Skip to main content
        </a>
        <TooltipProvider delayDuration={250}>
          {children}
          <AppToaster />
        </TooltipProvider>
      </body>
    </html>
  );
}
