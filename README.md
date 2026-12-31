# mongo-express-sanitize

Express middleware that blocks MongoDB operator injection by removing (or renaming)
keys that start with `$` or contain `.`, plus `__proto__` keys. Works with Express 4
and Express 5. No runtime dependencies.

## Install

    npm install mongo-express-sanitize

## Use

Add it **after** your body parsers and **before** your routes and sub-apps.

```js
const express = require('express');
const mongoSanitize = require('mongo-express-sanitize');
// ESM: import mongoSanitize, { sanitize, has } from 'mongo-express-sanitize';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(mongoSanitize());
```

`{"password": {"$ne": null}}` becomes `{"password": {}}`.

This only checks key names. Still validate types, for example require `password`
to be a string.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `replaceWith` | remove | Rename prohibited keys, e.g. `'_'`. `null` or `false` mean remove |
| `allowDots` | `false` | Keep dotted keys; `$` keys are still removed |
| `dryRun` | `false` | Report through `onSanitize` without changing anything |
| `onSanitize` | none | `({ req, key }) => {}` |
| `targets` | `body`, `params`, `headers`, `query` | Also useful: `cookies`, `signedCookies` |

`replaceWith` cannot contain `$`, or `.` unless `allowDots` is `true`. An unsafe value
throws at startup. A renamed key is dropped if it would overwrite an existing field or
become `constructor`, `prototype` or `__proto__`.

With `cookies` in `targets`, dotted names such as `connect.sid` are removed unless
`allowDots` is `true`. An unrecognized target name is still processed, but logs a warning.

## onSanitize

Called at most once per target each time the middleware runs. Throw from it to reject
the request;
the other targets are still cleaned before your error handler runs.

```js
app.use(mongoSanitize({
  onSanitize: ({ req, key }) => console.warn(`Sanitized req.${key} on ${req.path}`),
}));
```

An `async` callback is not awaited, so it cannot reject a request. If it fails, a
`MongoSanitizeWarning` is emitted.

## Express 5 and sub-apps

Express 5 parses `req.query` again on every read, using the current app's
`query parser`. The middleware sanitizes every one of those parses, so a mounted
sub-app with a different parser is covered. If the first operator only appears in a
sub-app's parse, `onSanitize` is called when the query is first read there.

## Data that arrives later

The middleware cleans what exists when it runs. Add it again after any parser that
runs later, such as multer on a route or a body parser inside a sub-app:

```js
const sub = express();
sub.use(express.json(), mongoSanitize());
```

## Manual use

```js
const { sanitize, has } = require('mongo-express-sanitize');

if (has(payload)) sanitize(payload); // changes payload in place
has(payload, { allowDots: true });   // has(payload, true) also works
```

## Coming from express-mongo-sanitize

Options and method names are the same. The differences:

- Express 5 is supported.
- `replaceWith: '$'` or `'.'` throws instead of silently removing keys.
- Renaming never overwrites a field, and replaces every leading `$` (`$$a` becomes `__a`).
- `__proto__` keys are removed and count as prohibited.
- Deeply nested and circular data do not overflow the stack.

## Limitations

- Only keys are checked. It is not protection against XSS or SQL injection, or against
  your own code putting user strings into `$where` or `$regex`.
- Route params (`req.params`) are not visible to app-wide middleware. Their values are
  strings, and their names come from your route definitions.
- Keys named `constructor` or `prototype` sent by a client are left in place. Code that
  deep-merges request data must guard against them itself.

## License

MIT
