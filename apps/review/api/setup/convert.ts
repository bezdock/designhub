import { convert } from '../../server/auth.js';

export const POST = (request: Request) => convert(request);
