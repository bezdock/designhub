// Entry point of the Vercel Function. See handler.ts.
import { fileURLToPath } from 'node:url';
import { vercelHandler } from './handler';

export default vercelHandler(fileURLToPath(new URL('./dist', import.meta.url)), process.env);
