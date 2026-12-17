import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const description = "Set a season, pick your goals, block the time. Todalo keeps the plan, you keep the calm.";

// metadataBase makes app/opengraph-image.jpg an absolute URL, which link previews need.
export const metadata: Metadata = {
  metadataBase: new URL("https://todalo.app"),
  title: "Todalo",
  description,
  openGraph: { type: "website", siteName: "Todalo", title: "Todalo · Plan your season. Let the rest flow.", description },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
