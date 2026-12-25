import type { Metadata } from "next";

// Кафены таблет /kiosk хуудаснаас «Киоск» аппыг суулгана. Бусад бүх хуудас «Самбар» аппыг суулгана.
export const metadata: Metadata = {
  manifest: "/manifest.json?v=2",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Киоск",
  },
};

export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return children;
}
