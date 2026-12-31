import express = require('express');
import mongoSanitize = require('mongo-express-sanitize');

const handler: express.Handler = mongoSanitize();
express().use(handler, mongoSanitize({ replaceWith: '_', allowDots: true, dryRun: true, targets: ['body', 'cookies'] }));
mongoSanitize({
  onSanitize: ({ req, key }) => {
    const ip: string | undefined = req.ip;
    const name: string = key;
  },
});
mongoSanitize({ onSanitize: async () => {} });

// Code written for express-mongo-sanitize keeps compiling.
mongoSanitize({ onSanitize: ({ key }: { key: string; req: express.Request }) => key });
mongoSanitize.sanitize({ a: 1 }, { replaceWith: '_', onSanitize: () => {} });
const found: boolean = mongoSanitize.has({ a: 1 }, true);
mongoSanitize.has({ a: 1 }, { allowDots: true });
const same: { a: number } = mongoSanitize.sanitize({ a: 1 });

// @ts-expect-error replaceWith must be a string
mongoSanitize({ replaceWith: 5 });
// @ts-expect-error unknown target
mongoSanitize({ targets: ['qurey'] });
// @ts-expect-error unknown option
mongoSanitize({ allowDot: true });
