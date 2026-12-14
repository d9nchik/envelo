import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppUpdateBanner } from "@/components/shell/AppUpdateBanner";
import { PerfMetricsHud } from "@/components/shell/PerfMetricsHud";
import { PwaRegister } from "@/components/shell/PwaRegister";
import { PwaInstallProvider } from "@/components/shell/PwaInstallPrompt";
import { UiFeedbackProvider } from "@/components/ui/UiFeedbackProvider";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Envelo — Zero-Based Envelope Budgeting",
  description:
    "Give every unit of money a job with deterministic zero-based envelope budgeting.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Envelo",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#020617" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans antialiased">
        <PwaRegister />
        <AppUpdateBanner />
        <PerfMetricsHud />
        <PwaInstallProvider>
          <UiFeedbackProvider>{children}</UiFeedbackProvider>
        </PwaInstallProvider>
      </body>
    </html>
  );
}
