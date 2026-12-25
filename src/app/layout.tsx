import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Script from "next/script";
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// УТАСНЫ ДЭЛГЭЦИЙГ 100% БОДИТ ТОМ ХЭМЖЭЭГЭЭР НЬ ХАРУУЛАХ ҮНДСЭН ТОХИРГОО:
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1.0,
  maximumScale: 1.0,
  userScalable: false,
};

export const metadata: Metadata = {
  title: "Operlink",
  description: "Operlink — The Universal AI Operating System",
  // Үндсэн нь «Самбар» апп (нэвтрэх, нүүр, нууц үг солих г.м). Зөвхөн /kiosk «Киоск» аппыг заана.
  manifest: "/manifest-dashboard.json",
  icons: {
    icon: "/operlink.png?v=2",
    apple: "/apple-touch-icon.png?v=2",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Самбар",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="mn"
      translate="no"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"
        />
        {/* IPAD ДЭЭР ЯМАР АЛДАА ГАРЧ JAVASCRIPT-ИЙГ АЛЖ БАЙГААГ ДЭЛГЭЦЭНД ШУУД ХАРУУЛАХ КОД: */}

        {/* APPLE (IPAD / IPHONE) ТОХИРГОО: */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="apple-mobile-web-app-status-bar-style"
          content="black-translucent"
        />

        {/* ANDROID (GOOGLE CHROME) ТОХИРГОО: */}
        <meta name="theme-color" content="#070b14" />
        <Script
          id="sw-register"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', function() {
              navigator.serviceWorker.register('/sw.js');
            });
          }
        `,
          }}
        />
        {/* <script
          dangerouslySetInnerHTML={{
            __html: `
              window.onerror = function(message, source, lineno, colno, error) {
                alert("IPAD ДЭЭРХ БОДИТ АЛДАА: " + message + "\\nФайл: " + source + "\\nМөр: " + lineno);
              };
            `,
          }}
        /> */}
      </head>
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100">
        {children}
      </body>
    </html>
  );
}
