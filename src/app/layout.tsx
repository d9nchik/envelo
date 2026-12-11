import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppUpdateBanner } from "@/components/shell/AppUpdateBanner";
import { PwaRegister } from "@/components/shell/PwaRegister";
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
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Envelo",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d9488",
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
        <UiFeedbackProvider>{children}</UiFeedbackProvider>
      </body>
    </html>
  );
}
