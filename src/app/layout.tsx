import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/contexts/AuthContext';
import { ConfirmationModalProvider } from '@/contexts/ConfirmationModalContext';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  metadataBase: new URL('https://lims.chittortech.in'),
  title: {
    default: 'ChittorTech | Cement QA Laboratory Management System',
    template: '%s | ChittorTech QA LMS',
  },
  description:
    'ChittorTech QA Laboratory Management System supports cement and industrial laboratory testing, sample management, quality control, approval workflows, audit trails, XRF data management, analytics and reporting.',
  applicationName: 'ChittorTech QA Laboratory Management System',
  authors: [{ name: 'ChittorTech', url: 'https://chittortech.in/' }],
  creator: 'ChittorTech',
  publisher: 'ChittorTech',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico?v=2', sizes: 'any' },
      { url: '/icon-48.png?v=2', type: 'image/png', sizes: '48x48' },
      { url: '/icon-96.png?v=2', type: 'image/png', sizes: '96x96' },
      { url: '/icon-192.png?v=2', type: 'image/png', sizes: '192x192' },
    ],
    shortcut: '/favicon.ico?v=2',
    apple: [{ url: '/apple-touch-icon.png?v=2', type: 'image/png', sizes: '180x180' }],
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: 'https://lims.chittortech.in/',
    siteName: 'ChittorTech QA Laboratory Management System',
    title: 'ChittorTech | Cement QA Laboratory Management System',
    description:
      'ChittorTech QA Laboratory Management System supports cement and industrial laboratory testing, sample management, quality control, approval workflows, audit trails, XRF data management, analytics and reporting.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'ChittorTech QA Laboratory Management System',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ChittorTech | Cement QA Laboratory Management System',
    description:
      'Enterprise QA/QC Laboratory Information Management System (LIMS) for cement plants and industrial testing laboratories by ChittorTech.',
    images: ['/og-image.png'],
  },
  robots: {
    index: true,
    follow: true,
  },
};

const ENTITY_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': 'https://chittortech.in/#organization',
      name: 'ChittorTech',
      url: 'https://chittortech.in/',
      logo: {
        '@type': 'ImageObject',
        url: 'https://lims.chittortech.in/assets/images/ct-logo.png',
        width: 1024,
        height: 1024,
      },
      contactPoint: {
        '@type': 'ContactPoint',
        email: 'contact@chittortech.in',
        contactType: 'sales',
      },
    },
    {
      '@type': 'WebSite',
      '@id': 'https://lims.chittortech.in/#website',
      url: 'https://lims.chittortech.in/',
      name: 'ChittorTech QA Laboratory Management System',
      alternateName: 'ChittorTech LIMS',
      description:
        'Industrial Quality Assurance and Laboratory Information Management System (LIMS) for cement manufacturing plants and materials testing laboratories.',
      publisher: {
        '@id': 'https://chittortech.in/#organization',
      },
    },
    {
      '@type': 'WebPage',
      '@id': 'https://lims.chittortech.in/#webpage',
      url: 'https://lims.chittortech.in/',
      name: 'ChittorTech | Cement QA Laboratory Management System',
      isPartOf: {
        '@id': 'https://lims.chittortech.in/#website',
      },
      about: {
        '@id': 'https://chittortech.in/#organization',
      },
      inLanguage: 'en-IN',
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={jakarta.variable}>
      <head>
        <link rel="stylesheet" href="/styles.css" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(ENTITY_JSON_LD) }}
        />
      </head>
      <body className="min-h-[100dvh] bg-slate-50 text-slate-900 antialiased">
        <AuthProvider>
          <ConfirmationModalProvider>
            {children}
          </ConfirmationModalProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
