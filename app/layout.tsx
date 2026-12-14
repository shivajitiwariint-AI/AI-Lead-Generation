import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "sonner";
import { BusyProvider } from "@/components/busy-provider";
import { AppDialogHost } from "@/components/app-dialogs";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "AI Lead Generation & Sales Automation",
  description: "Multi-tenant AI Lead Generation & Sales Automation SaaS",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${inter.className} antialiased`}>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          <BusyProvider>
            {children}
            <Toaster position="bottom-right" richColors />
            <AppDialogHost />
          </BusyProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
