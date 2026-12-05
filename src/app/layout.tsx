import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';
import { Toaster } from '@/components/ui/toaster';
import { AuthProvider } from '@/hooks/useAuth';
import WhatsAppButton from '@/components/layout/whatsapp-button';
import ApplyNowButton from '@/components/layout/apply-now-button';
import CollegeAssistantLoader from '@/components/layout/college-assistant-loader';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.rbanmsfgc.edu.in/'),
  title: {
    default: "RBANMS FIRST GRADE COLLEGE",
    template: "%s | RBANMS FIRST GRADE COLLEGE",
  },
  description: "RBANMS First Grade College - Affiliated to Bengaluru City University & Accredited by NAAC. Established in 1983, we provide quality education in Arts, Commerce, Management, and Computer Applications.",
  keywords: 'RBANMS, RBANMS First Grade College, Bengaluru City University, NAAC accredited college Bangalore, BCA college Bangalore, BCom college Bangalore, BBA college Bangalore, BA college Bangalore',
  other: {
    'google-adsense-account': 'ca-pub-1490226050512529',
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: 'https://www.rbanmsfgc.edu.in/',
    siteName: "RBANMS FIRST GRADE COLLEGE",
    title: "RBANMS FIRST GRADE COLLEGE",
    description: "RBANMS First Grade College - Affiliated to Bengaluru City University & Accredited by NAAC. Empowering students with quality education since 1983.",
    images: [
      {
        url: "/images/logo-full.png",
        width: 1200,
        height: 630,
        alt: "RBANMS First Grade College Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "RBANMS FIRST GRADE COLLEGE",
    description: "RBANMS First Grade College - Affiliated to Bengaluru City University & Accredited by NAAC.",
    images: ["/images/logo-full.png"],
  },
  alternates: {
    canonical: 'https://www.rbanmsfgc.edu.in/',
  },
  icons: {
    icon: '/icon.png',
    apple: '/apple-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=PT+Sans:ital,wght@0,400;0,700;1,400;1,700&display=swap" rel="stylesheet" />
      </head>
      <body className="font-body antialiased" suppressHydrationWarning>
        <Script
          strategy="afterInteractive"
          src="https://www.googletagmanager.com/gtag/js?id=G-F78ZGW994S"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-F78ZGW994S');
            gtag('config', 'AW-17909091166');
          `}
        </Script>
        <Script
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1490226050512529"
          crossOrigin="anonymous"
          strategy="afterInteractive"
        />
        <AuthProvider>
          {children}
        </AuthProvider>
        <Toaster />
        <CollegeAssistantLoader />
        <WhatsAppButton />
        <ApplyNowButton />
      </body>
    </html>
  );
}
