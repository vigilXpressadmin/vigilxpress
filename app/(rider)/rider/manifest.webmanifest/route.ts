import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site';

export function GET() {
  const manifest: MetadataRoute.Manifest = {
    id: '/rider/',
    name: SITE.appNames.rider,
    short_name: 'VX Rider',
    description: 'Manage delivery jobs and earnings.',
    start_url: '/rider/',
    scope: '/rider/',
    display: 'standalone',
    background_color: '#f7f7f5',
    theme_color: '#ff6b1a',
    icons: [
      { src: '/rider/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/rider/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/rider/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  return Response.json(manifest, {
    headers: {
      'Cache-Control': 'public, max-age=3600',
      'Content-Type': 'application/manifest+json; charset=utf-8',
    },
  });
}
