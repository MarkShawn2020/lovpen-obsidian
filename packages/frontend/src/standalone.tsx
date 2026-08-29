import ReactDOM from 'react-dom/client';
import {StandaloneApp} from './components/StandaloneApp';
import Auth from './pages/Auth';
import {AuthProvider} from './hooks/useAuth';
import {JotaiProvider} from './providers/JotaiProvider';
import {TableLayoutLab} from './components/TableLayoutLab';
import './index.css';

const rootElement = document.getElementById('root');
const isAuthRoute = window.location.pathname === '/auth';
const isTableLayoutRoute = window.location.pathname === '/table-layout'
	|| window.location.hostname === 'mable.lovstudio.ai';

if (rootElement) {
	ReactDOM.createRoot(rootElement).render(
			<JotaiProvider>
				<AuthProvider>
					{isAuthRoute ? <Auth /> : isTableLayoutRoute ? <TableLayoutLab /> : <StandaloneApp />}
				</AuthProvider>
			</JotaiProvider>
	);
}
