# mongo-express-sanitize

Express middleware that blocks MongoDB operator injection by removing (or renaming)
keys that start with `$` or contain `.`. Works with Express 4 and Express 5.
No runtime dependencies. Modeled on `express-mongo-sanitize`.

## Install

    npm install mongo-express-sanitize

## Use

Add it **after** your body parsers and **before** your routes.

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

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `replaceWith` | remove | Rename prohibited keys, e.g. `'_'`. Cannot contain `$` or `.` |
| `allowDots` | `false` | Keep dotted keys; `$` keys are still removed |
| `dryRun` | `false` | Report through `onSanitize` without changing anything |
| `onSanitize` | none | `({ req, key }) => {}` |
| `targets` | `body, params, headers, query` | Add `cookies`, `signedCookies` if you use JSON cookies |

With `cookies` in `targets`, dotted cookie names such as `connect.sid` are removed
unless `allowDots` is `true`.

## Manual use

```js
const { sanitize, has } = require('mongo-express-sanitize');
if (has(payload)) sanitize(payload); // changes payload in place
```

Use this for data that arrives after the global middleware runs, such as multipart
fields parsed by multer inside a route, or WebSocket messages.

## What it does not do

It only inspects keys. Still validate types and shapes (for example, require
`password` to be a string). It does not protect against XSS, SQL injection, or
user input placed into `$where` or `$regex` by your own code.

## License

MIT
