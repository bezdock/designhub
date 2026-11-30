import { login } from '../../server/auth.js';

export const GET = (request: Request) => login(request, process.env);
