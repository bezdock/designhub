import { renderToString } from 'react-dom/server';
import { Landing } from './views/Landing';

/** Build-time HTML for the landing, so it paints before any JS runs. */
export const render = () => renderToString(<Landing onSignIn={() => {}} />);
