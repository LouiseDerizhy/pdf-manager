// Bahasa Indonesia. Typed against the English dictionary: a missing or extra text is a
// type error.
import type { Messages } from './en.ts';
import { common } from './id/common.ts';
import { compress } from './id/compress.ts';
import { errors } from './id/errors.ts';
import { merge } from './id/merge.ts';
import { reader } from './id/reader.ts';
import { split } from './id/split.ts';

export const id: Messages = { common, errors, split, merge, compress, reader };
