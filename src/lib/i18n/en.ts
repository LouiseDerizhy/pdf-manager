// English messages: the reference dictionary. `id.ts` must have exactly this shape.
import { common } from './en/common.ts';
import { compress } from './en/compress.ts';
import { errors } from './en/errors.ts';
import { merge } from './en/merge.ts';
import { reader } from './en/reader.ts';
import { split } from './en/split.ts';

export const en = { common, errors, split, merge, compress, reader };

export type Messages = typeof en;
