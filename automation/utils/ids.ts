import { randomUUID } from 'node:crypto';
import { config } from '../config';

export const uuid = () => randomUUID();
/** Run-scoped prefix: lets cleanup delete exactly the data this run created (parallel-safe, CI-safe). */
export const runPrefix = () => `qe-${config.runId}-`;
let counter = 0;
export const uniqueSuffix = () => `${process.pid}${Date.now().toString(36)}${(counter++).toString(36)}`;
