import { createFromSource } from 'fumadocs-core/search/server';
import { source } from '@/lib/source';

/** The search box on this site. */
export const { GET } = createFromSource(source);
