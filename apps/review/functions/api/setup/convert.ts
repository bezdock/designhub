import { convert } from '../../../server/auth';

export const onRequestPost: PagesFunction = ({ request }) => convert(request);
