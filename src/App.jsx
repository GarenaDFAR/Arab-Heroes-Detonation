import { lazy, Suspense, useRef } from 'react';
import { RouterProvider, useRouter, match, useQuery } from './lib/router.jsx';
import { LangProvider, useT } from './lib/i18n.jsx';
import { DataProvider, AuthProvider, useData } from './lib/data.jsx';
import { ToastProvider, ConfirmProvider } from './components/ui.jsx';
import { Header, Footer } from './components/brand.jsx';
import Home from './pages/Home.jsx';
import BracketPage from './pages/BracketPage.jsx';
import Schedule from './pages/Schedule.jsx';
import { TeamsPage, TeamPage, PlayersPage } from './pages/Teams.jsx';
import MatchPage from './pages/MatchPage.jsx';
import Rules from './pages/Rules.jsx';
import Register from './pages/Register.jsx';
import DrawPage from './pages/DrawPage.jsx';
import { SNAPSHOT, asset } from './lib/env.js';
import { Maximize2 } from './icons.js';

// The shared preview (SNAPSHOT) shows the standalone draw page kept in the artifact's draw/ folder
// instead of DrawPage. This change was made in the shared copy.
function SharedDraw({ broadcast }) {
  const t = useT();
  const frame = useRef(null);
  const src = asset('draw/index.html') + '?site=1';
  if (broadcast) {
    return <iframe src={src} title="Draw" style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', border: 0, background: '#000' }} />;
  }
  // The frame is as large as the window allows while staying fully in view, and never smaller than the page width.
  // Full screen shows the frame alone on the whole screen, without reloading the draw.
  const fullScreen = () => frame.current?.requestFullscreen?.().catch(() => {});
  return (
    <div className="shared-draw">
      <div className="shared-draw-frame" ref={frame}>
        <iframe src={src} title="Draw" allowFullScreen />
      </div>
      {document.fullscreenEnabled && (
        <div className="shared-draw-tools">
          <button className="btn btn-ghost btn-sm" onClick={fullScreen}><Maximize2 />{t('Full screen')}</button>
        </div>
      )}
    </div>
  );
}

const StaffApp = SNAPSHOT ? null : lazy(() => import('./staff/StaffApp.jsx'));
// The GitHub Pages copy has no server: its admin page works through GitHub (see src/lib/github.js).
const GitHubAdmin = SNAPSHOT ? lazy(() => import('./pages/GitHubAdmin.jsx')) : null;
const AdminPage = () => <Suspense fallback={<Loading />}><GitHubAdmin /></Suspense>;
const Kols = lazy(() => import('./pages/Kols.jsx'));
const Spot = lazy(() => import('./pages/Spotlight.jsx')); const SpotPage = () => <Suspense fallback={<Loading />}><Spot /></Suspense>;
const KolsPage = () => <Suspense fallback={<Loading />}><Kols /></Suspense>;

const ROUTES = [
  ['/', Home],
  ['/bracket', BracketPage],
  ['/bracket/:stageId', BracketPage],
  ['/schedule', Schedule],
  ['/teams', TeamsPage],
  ['/teams/:id', TeamPage],
  ['/players', PlayersPage],
  ['/match/:stageId/:matchId', MatchPage],
  ['/rules', Rules],
  ['/register', Register],
  ['/draw', SNAPSHOT ? SharedDraw : DrawPage],
  ...(SNAPSHOT ? [['/admin', AdminPage], ['/kols', KolsPage], ['/stats', SpotPage], ['/spotlight', SpotPage]] : []),
].filter(([p]) => !(SNAPSHOT && p === '/register'));

function NotFound() {
  const t = useT();
  return (
    <div className="wrap page">
      <h1 className="page-title">{t('Page not found')}</h1>
      <p className="dim" style={{ marginTop: 12 }}>{t('This page does not exist. Try the bracket or the schedule.')}</p>
    </div>
  );
}

function Loading() {
  return <div style={{ minHeight: '60vh', display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>;
}

function Site() {
  const { path } = useRouter();
  const query = useQuery();
  const { state, error } = useData();
  const t = useT();
  if (StaffApp && (path === '/staff' || path.startsWith('/staff/'))) {
    return <Suspense fallback={<Loading />}><StaffApp /></Suspense>;
  }
  if (!state) {
    return error
      ? <div className="wrap page"><h1 className="page-title">{t('Can’t reach the server')}</h1><p className="dim" style={{ marginTop: 12 }}>{error.message}</p></div>
      : <Loading />;
  }
  if (path === '/draw' && query.get('broadcast')) return SNAPSHOT ? <SharedDraw broadcast /> : <DrawPage broadcast />;
  let Page = NotFound;
  let params = {};
  for (const [pattern, C] of ROUTES) {
    const p = match(pattern, path);
    if (p) { Page = C; params = p; break; }
  }
  return (
    <>
      <Header />
      <main style={{ minHeight: '70vh' }}><Page {...params} /></main>
      <Footer />
    </>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <LangProvider>
        <ToastProvider>
          <ConfirmProvider>
            <DataProvider>
              <AuthProvider>
                <Site />
              </AuthProvider>
            </DataProvider>
          </ConfirmProvider>
        </ToastProvider>
      </LangProvider>
    </RouterProvider>
  );
}
