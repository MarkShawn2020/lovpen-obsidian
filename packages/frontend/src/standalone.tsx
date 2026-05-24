import ReactDOM from 'react-dom/client';
import {StandaloneApp} from './components/StandaloneApp';
import Auth from './pages/Auth';
import {AuthProvider} from './hooks/useAuth';
import {JotaiProvider} from './providers/JotaiProvider';
import './index.css';

const rootElement = document.getElementById('root');
const isAuthRoute = window.location.pathname === '/auth';

if (rootElement) {
	ReactDOM.createRoot(rootElement).render(
		<JotaiProvider>
			<AuthProvider>
				{isAuthRoute ? <Auth /> : <StandaloneApp />}
			</AuthProvider>
		</JotaiProvider>
	);
}
