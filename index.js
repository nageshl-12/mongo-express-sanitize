'use strict';

const DEFAULT_TARGETS = ['body', 'params', 'headers', 'query'];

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
  if (replaceWith === undefined) return;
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

      if (isTraversable(value) && !seen.has(value)) {
        seen.add(value);
        stack.push(value);
      }

      if (!isProhibited(key, allowDots)) continue;
      found = true;
      if (dryRun) continue;

      delete node[key];
      if (!replaceWith || key === '__proto__') continue;

      const next = rename(key, replaceWith, allowDots);
      // Never overwrite a legitimate field with a renamed malicious one.
      if (next !== '__proto__' && !Object.prototype.hasOwnProperty.call(node, next)) {
        node[next] = value;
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

/** True if `target` contains a prohibited key at any depth. */
function has(target, options = {}) {
  return walk(target, { allowDots: options.allowDots, dryRun: true });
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

  return function mongoSanitizeMiddleware(req, res, next) {
    for (const key of keys) {
      const value = req[key];
      if (!isTraversable(value) || !walk(value, settings)) continue;

      // Express 5 exposes req.query as a getter that re-parses the URL on
      // every read, which would bring the removed keys back. Pin the clean
      // object on the request instead.
      if (!settings.dryRun && req[key] !== value) {
        Object.defineProperty(req, key, {
          value,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }

      if (onSanitize) onSanitize({ req, key });
    }
    next();
  };
}

module.exports = mongoSanitize;
module.exports.sanitize = sanitize;
module.exports.has = has;
