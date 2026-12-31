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

  /** Cleans `target` in place. `onSanitize` is accepted but not called. */
  function sanitize<T>(target: T, options?: SanitizeOptions & Pick<Options, 'onSanitize'>): T;
  /** The second argument is an options object, or `allowDots` itself. */
  function has(target: unknown, options?: boolean | { allowDots?: boolean }): boolean;
}

export = mongoSanitize;
