/**
 * Entry point of the sign-in surface: global tokens, then the page. Nothing else lives here.
 */
import '../../design-system/tokens/tokens.css';
import { mountSignInPage } from '../../pages/sign-in-page';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element: the HTML entry and this script disagree.');
void mountSignInPage(root);
