import { renderToString } from 'react-dom/server';
import { Landing } from './views/Landing';
import { AppShell } from './views/Shell';
import { SignIn } from './views/SignIn';

/** Build-time HTML for the landing, so it paints before any JS runs. */
export const render = () => renderToString(<Landing onSignIn={() => {}} />);
/** Build-time HTML for the app frame, shown on other routes while the app's code loads. */
export const renderShell = () => renderToString(<AppShell />);
/** Build-time HTML for the sign-in page. */
export const renderSignIn = () => renderToString(<SignIn onToken={() => {}} />);
