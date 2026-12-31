import type { Request, RequestHandler } from 'express';

declare function mongoSanitize(options?: mongoSanitize.Options): RequestHandler;

declare namespace mongoSanitize {
  type Target = 'body' | 'params' | 'headers' | 'query' | 'cookies' | 'signedCookies';

  interface SanitizeOptions {
    /** Rename prohibited keys using this string instead of removing them. */
    replaceWith?: string;
    /** Keep keys containing "."; keys starting with "$" are still removed. */
    allowDots?: boolean;
    /** Report only, change nothing. */
    dryRun?: boolean;
  }

  interface Options extends SanitizeOptions {
    /** Request properties to clean. Default: body, params, headers, query. */
    targets?: Target[];
    /** Called once for each request property that had a prohibited key. */
    onSanitize?: (info: { req: Request; key: Target }) => void;
  }

  function sanitize<T>(target: T, options?: SanitizeOptions): T;
  function has(target: unknown, options?: { allowDots?: boolean }): boolean;
}

export = mongoSanitize;
