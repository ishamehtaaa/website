type Page = "home" | "scrapbook" | "bookshelf" | "login";

const LINKS: [Page, string, string][] = [
  ["home", "/", "home"],
  ["scrapbook", "/scrapbook", "scrapbook"],
  ["bookshelf", "/bookshelf", "bookshelf"],
];

// The same home · scrapbook · bookshelf row on every page. Plain links: each
// page is its own full load.
export function SiteNav({ current }: { current: Page }) {
  return (
    <nav className="sitenav">
      {LINKS.map(([page, href, label]) => (
        <a key={page} href={href} aria-current={page === current ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}
