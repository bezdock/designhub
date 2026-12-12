import { clientError } from '../../server/client-error';

export const onRequestPost: PagesFunction = ({ request }) => clientError(request);
