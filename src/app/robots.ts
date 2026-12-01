import type { MetadataRoute } from 'next';

const DISALLOWED_PATHS = ['/api/', '/auth/'];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Traditional search & AI search discovery / user-initiated retrieval crawlers
      {
        userAgent: [
          'Googlebot',
          'Googlebot-Image',
          'Bingbot',
          'OAI-SearchBot',
          'ChatGPT-User',
          'Claude-SearchBot',
          'Claude-User',
          'PerplexityBot',
          'Perplexity-User',
        ],
        allow: ['/'],
        disallow: DISALLOWED_PATHS,
      },
      // Opt out of foundation model training crawlers by default
      {
        userAgent: ['GPTBot', 'ClaudeBot', 'Google-Extended'],
        disallow: ['/'],
      },
      // Default policy for other crawlers
      {
        userAgent: '*',
        allow: ['/'],
        disallow: DISALLOWED_PATHS,
      },
    ],
    sitemap: 'https://lims.chittortech.in/sitemap.xml',
  };
}

