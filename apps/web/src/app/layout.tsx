import type { Metadata, Viewport } from 'next';
import { Inter, Manrope } from 'next/font/google';
import { Providers } from '@/components/providers';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

/** Brand face: the MINDOS wordmark, the rail tile, and the orb legend only. */
const manrope = Manrope({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-manrope',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'MINDOS Mission Control',
  description:
    'Live mission telemetry for the MINDOS agent: phase pipeline, objectives, gauges, and the solution-path search space.',
};

export const viewport: Viewport = {
  // Matches --hud-void, so the browser chrome does not flash a lighter shade
  // before the first paint.
  themeColor: '#03070f',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${manrope.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
