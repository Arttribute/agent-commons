import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();
const pages = ['quickstart', 'ai-agents', 'authentication', 'concepts', 'errors', 'api', 'sdk', 'cli', 'ui'];

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  // Search and the Markdown pages read the sources while the site is running.
  outputFileTracingIncludes: { '/**': ['./content/docs/**/*'] },
  async redirects() {
    return [
      { source: `/:page(${pages.join('|')})`, destination: '/docs/:page', permanent: false },
      { source: '/:group(guides|models)/:page*', destination: '/docs/:group/:page*', permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/docs.md', destination: '/md/index' },
        { source: '/docs/:path*.md', destination: '/md/:path*' },
        // An assistant that asks for Markdown gets it at the usual address.
        { source: '/docs', has: [{ type: 'header', key: 'accept', value: '.*text/markdown.*' }], destination: '/md/index' },
        { source: '/docs/:path*', has: [{ type: 'header', key: 'accept', value: '.*text/markdown.*' }], destination: '/md/:path*' },
      ],
    };
  },
};

export default withMDX(config);
