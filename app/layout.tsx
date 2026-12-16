import "@fontsource-variable/inter";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: `${process.env.APP_NAME || "Northstar Admin"} | Overview`,
  description: "A unified overview of workforce activity and connected systems.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="scroll-smooth overflow-x-clip overflow-y-scroll" suppressHydrationWarning>
      <body className="m-0 overflow-x-clip">{children}</body>
    </html>
  );
}
