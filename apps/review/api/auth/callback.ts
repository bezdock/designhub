import { callback } from '../../server/auth.js';

export const GET = (request: Request) => callback(request, process.env);
