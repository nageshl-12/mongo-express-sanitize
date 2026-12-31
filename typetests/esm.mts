import express from 'express';
import mongoSanitize, { sanitize, has } from 'mongo-express-sanitize';

express().use(mongoSanitize());
const same: { a: number } = sanitize({ a: 1 });
const found: boolean = has(same, true);
