import { renderToString } from 'react-dom/server';
import { LandingPage } from './components/pages/landing/LandingPage';

const noop = () => {};

/**
 * Renders the public landing page to static HTML for search engine prerendering.
 */
export function renderLandingHtml(): string {
  return renderToString(<LandingPage isAuthenticated={false} onLogin={noop} />);
}
