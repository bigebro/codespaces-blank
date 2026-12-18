import type { Metadata } from "next";

// Самбарыг нүүр дэлгэцэд нэмэхэд /kiosk биш /dashboard нээгдэнэ.
export const metadata: Metadata = {
  manifest: "/manifest-dashboard.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Operlink",
  },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
