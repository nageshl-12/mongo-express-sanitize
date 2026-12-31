# Changelog

## 2.1.0 (unreleased)

### Security

- **Express 5:** `req.query` could reach a handler unsanitized when it was parsed
  differently after the middleware ran: in a mounted sub-app with another query parser,
  or after `req.url` was rewritten. Every parse is now sanitized. Upgrade from 2.0.0.
- A throwing `onSanitize` no longer leaves other targets unsanitized for error handlers.
- `replaceWith` can no longer rename a key to `constructor` or `prototype`.

### Fixed

- `has(target, true)` now honors `allowDots`.
- `replaceWith: null` and `false` remove keys instead of throwing.
- A rejected async `onSanitize` emits a warning instead of an unhandled rejection.
- Values under removed keys are no longer modified.
- TypeScript: `sanitize()` accepts `onSanitize`, and `has()` accepts a boolean.

### Added

- A warning for unrecognized `targets`.

### Behavior changes

- Express 5: `req.query` is always assignable.
- Express 5: a sub-app with a different query parser now gets its own parser's result
  (sanitized), even when the parent app's query had to be cleaned.

## 2.0.0

- First release.
