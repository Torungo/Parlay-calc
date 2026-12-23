import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Provider } from '@/components/Provider';
import { Shell } from '@/components/Shell';

export const metadata: Metadata = { title: '100K Sims', description: 'Every NFL and NBA game simulated 100,000 times. See the odds, the spread of outcomes and how often a parlay really hits.' };
export const viewport: Viewport = { themeColor: '#050b18', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Provider><Shell>{children}</Shell></Provider></body></html>;
}
