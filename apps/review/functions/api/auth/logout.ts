import { logout } from '../../../server/auth';

export const onRequestPost: PagesFunction = ({ request }) => logout(request);
