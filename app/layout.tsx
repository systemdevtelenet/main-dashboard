import "@fontsource-variable/inter";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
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
