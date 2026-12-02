/**
 * Entry point of the model-config surface: global tokens, then the page. Nothing else lives here.
 */
import '../../design-system/tokens/tokens.css';
import { mountModelConfigPage } from '../../pages/model-config-page';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element: the HTML entry and this script disagree.');
void mountModelConfigPage(root);
