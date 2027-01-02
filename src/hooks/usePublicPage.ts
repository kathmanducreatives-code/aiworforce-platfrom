import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const SITE = 'https://agentory.space';

/** Title, description and address of a public page, for browsers and search engines. It also opens at the top. */
export function usePublicPage(title: string, description: string, path: string) {
  const { hash } = useLocation();
  const navigation = useNavigationType();

  // A link keeps the scroll position of the page before it. Going back should keep it.
  useEffect(() => {
    if (navigation !== 'POP' && !hash) window.scrollTo(0, 0);
  }, [path, hash, navigation]);

  useEffect(() => {
    document.title = title;
    const set = (selector: string, attribute: string, value: string) =>
      document.querySelector(selector)?.setAttribute(attribute, value);
    set('meta[name="description"]', 'content', description);
    set('link[rel="canonical"]', 'href', SITE + path);
    set('meta[property="og:url"]', 'content', SITE + path);
    for (const name of ['meta[property="og:title"]', 'meta[name="twitter:title"]']) set(name, 'content', title);
    for (const name of ['meta[property="og:description"]', 'meta[name="twitter:description"]']) set(name, 'content', description);
  }, [title, description, path]);
}
