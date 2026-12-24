const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

/** A page of the public site. Opens next to the app, so nothing typed here is lost. */
export function SiteLink({ page, children }: { page: "terms" | "privacy"; children: React.ReactNode }) {
  return (
    <a href={`${SITE_URL}/${page}`} target="_blank" rel="noreferrer" className="font-medium underline">
      {children}
    </a>
  );
}
