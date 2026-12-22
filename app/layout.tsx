import "@fontsource-variable/inter";
import type { Metadata } from "next";
import "./globals.css";

// Child pages supply the page title while the root layout supplies the application name.
export const metadata: Metadata = {
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  title: {
    default: "Central Admin | Organization Overview",
    template: "Central Admin | %s",
  },
  description: "Review workforce, operations, quality, and training across Telenet accounts.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="scroll-smooth overflow-x-clip overflow-y-scroll" suppressHydrationWarning>
      <body className="m-0 overflow-x-clip">{children}</body>
    </html>
  );
}
