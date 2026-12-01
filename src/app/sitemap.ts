import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: 'https://lims.chittortech.in/',
      changeFrequency: 'monthly',
      priority: 0.8,
    },
  ];
}

