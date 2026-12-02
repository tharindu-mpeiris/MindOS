/**
 * Entry point of the robot surface: global tokens, then the page. Nothing else lives here.
 */
import '../../design-system/tokens/tokens.css';
import { mountRobotPage } from '../../pages/robot-page';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element: the HTML entry and this script disagree.');
void mountRobotPage(root);
