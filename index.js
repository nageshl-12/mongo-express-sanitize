'use strict';

const { inspect } = require('node:util');

const DEFAULT_TARGETS = ['body', 'params', 'headers', 'query'];
const KNOWN_TARGETS = new Set([...DEFAULT_TARGETS, 'cookies', 'signedCookies']);
// Renaming a prohibited key must never produce one of these.
const UNSAFE_RENAMES = new Set(['__proto__', 'constructor', 'prototype']);
const hasOwn = Object.prototype.hasOwnProperty;
const WARNING = 'MongoSanitizeWarning';

function isTraversable(value) {
  // Binary data (e.g. express.raw()) is skipped: it has no operator keys
  // and walking it byte by byte would be very slow.
  return (
    value !== null &&
    typeof value === 'object' &&
    !ArrayBuffer.isView(value) &&
    !(value instanceof ArrayBuffer)
  );
}

function isProhibited(key, allowDots) {
  return (
    key.charCodeAt(0) === 36 /* $ */ ||
    key === '__proto__' ||
    (!allowDots && key.includes('.'))
  );
}

function checkOptions(options) {
  const { replaceWith, allowDots } = options;
  // null and false mean "remove", as they do in express-mongo-sanitize.
  if (replaceWith === undefined || replaceWith === null || replaceWith === false) return;
  if (
    typeof replaceWith !== 'string' ||
    replaceWith.includes('$') ||
    (!allowDots && replaceWith.includes('.'))
  ) {
    throw new TypeError('replaceWith must be a string without "$" or "."');
  }
}

function rename(key, replaceWith, allowDots) {
  const renamed = key.replace(/^\$+/, (run) => replaceWith.repeat(run.length));
  return allowDots ? renamed : renamed.split('.').join(replaceWith);
}

// Iterative walk, so deeply nested payloads cannot overflow the call stack.
// Returns true if a prohibited key was found.
function walk(root, { replaceWith, allowDots, dryRun }) {
  if (!isTraversable(root)) return false;

  const stack = [root];
  const seen = new WeakSet(stack);
  let found = false;

  while (stack.length > 0) {
    const node = stack.pop();

    for (const key of Object.keys(node)) {
      const value = node[key];

      if (isProhibited(key, allowDots)) {
        found = true;
        if (!dryRun) {
          delete node[key];
          // A dropped value is left untouched: skip the traversal below.
          if (!replaceWith || key === '__proto__') continue;

          const next = rename(key, replaceWith, allowDots);
          // Never overwrite a legitimate field with a renamed malicious one.
          if (UNSAFE_RENAMES.has(next) || hasOwn.call(node, next)) continue;
          node[next] = value;
        }
      }

      if (isTraversable(value) && !seen.has(value)) {
        seen.add(value);
        stack.push(value);
      }
    }
  }

  return found;
}

/** Sanitizes `target` in place and returns it. */
function sanitize(target, options = {}) {
  checkOptions(options);
  walk(target, options);
  return target;
}

/**
 * True if `target` contains a prohibited key at any depth. The second argument
 * is an options object, or `allowDots` itself as in express-mongo-sanitize.
 */
function has(target, options) {
  const allowDots = typeof options === 'object' && options !== null ? options.allowDots : options;
  return walk(target, { allowDots: Boolean(allowDots), dryRun: true });
}

function pin(req, key, value) {
  Object.defineProperty(req, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

// Returns the getter behind obj[key], or undefined for a plain property.
function findGetter(obj, key) {
  for (let o = obj; o !== null; o = Object.getPrototypeOf(o)) {
    const descriptor = Object.getOwnPropertyDescriptor(o, key);
    if (descriptor) return descriptor.get;
  }
  return undefined;
}

// What decides the result of parsing req.query: the parser and the query string.
function queryContext(req) {
  const app = req.app;
  const parser = app && typeof app.get === 'function' ? app.get('query parser fn') : undefined;
  const url = req.url || '';
  const mark = url.indexOf('?');
  return { parser, search: mark === -1 ? '' : url.slice(mark + 1) };
}

/*
 * Express 5 parses req.query again on every read, using the query parser of
 * whichever app is handling the request. A mounted sub-app or a rewritten URL
 * can therefore produce operators that the first parse never contained, so
 * every parse is sanitized, not just the first.
 */
function guardQuery(req, parse, settings, report) {
  const cleaned = new Map(); // query parser -> { search, value }
  let reported = false;

  Object.defineProperty(req, 'query', {
    enumerable: true,
    configurable: true,
    get() {
      const { parser, search } = queryContext(this);
      const hit = cleaned.get(parser);
      if (hit && hit.search === search) return hit.value;

      const value = parse.call(this);
      if (settings.dryRun && reported) return value;
      if (!walk(value, settings)) return value;

      // A query that had to be cleaned stays the same object, so changes made
      // to it by later code are kept.
      if (!settings.dryRun) cleaned.set(parser, { search, value });
      if (!reported) {
        reported = true;
        report();
      }
      return value;
    },
    set(value) {
      pin(this, 'query', value);
    },
  });
}

function cleanTarget(req, key, settings, report) {
  if (key === 'query') {
    const parse = findGetter(req, key);
    if (parse) {
      guardQuery(req, parse, settings, report);
      void req.query; // sanitize and report now, not on first use
      return;
    }
  }

  const value = req[key];
  if (!walk(value, settings)) return;
  // A custom target may be a getter that builds a new object on each read.
  if (!settings.dryRun && req[key] !== value) pin(req, key, value);
  report();
}

function notify(onSanitize, req, key) {
  const result = onSanitize({ req, key });
  // An async callback is not awaited (requests should not wait on a logger),
  // but its rejection must not take the process down.
  if (result && typeof result.then === 'function') {
    result.then(undefined, (error) => {
      process.emitWarning(`onSanitize rejected: ${inspect(error)}`, WARNING);
    });
  }
}

function mongoSanitize(options = {}) {
  checkOptions(options);
  const { targets = DEFAULT_TARGETS, onSanitize } = options;
  if (!Array.isArray(targets)) {
    throw new TypeError('targets must be an array');
  }
  if (onSanitize !== undefined && typeof onSanitize !== 'function') {
    throw new TypeError('onSanitize must be a function');
  }
  // Copy, so later mutation of the caller's object has no effect.
  const settings = {
    replaceWith: options.replaceWith,
    allowDots: Boolean(options.allowDots),
    dryRun: Boolean(options.dryRun),
  };
  const keys = [...targets];
  for (const key of keys) {
    if (!KNOWN_TARGETS.has(key)) {
      process.emitWarning(
        `unknown target ${inspect(key)}: it is still sanitized, but check for a typo`,
        WARNING,
      );
    }
  }

  return function mongoSanitizeMiddleware(req, res, next) {
    let failure;
    for (const key of keys) {
      try {
        cleanTarget(req, key, settings, () => {
          if (onSanitize && !failure) notify(onSanitize, req, key);
        });
      } catch (error) {
        // Keep cleaning the other targets (without further callbacks), so
        // error handlers never receive unsanitized input.
        failure = failure || { error };
      }
    }
    if (failure) throw failure.error;
    next();
  };
}

module.exports = mongoSanitize;
module.exports.sanitize = sanitize;
module.exports.has = has;
