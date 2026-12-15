/**
 * 18px line icons drawn for this app (1.6px stroke, round joins), so every
 * nav item has the same weight. Decorative: the text label always carries
 * the meaning.
 */
const PATHS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="6" height="7" rx="1.5" />
      <rect x="11" y="3" width="6" height="4" rx="1.5" />
      <rect x="11" y="9" width="6" height="8" rx="1.5" />
      <rect x="3" y="12" width="6" height="5" rx="1.5" />
    </>
  ),
  services: (
    <>
      <rect x="3" y="3.5" width="14" height="5" rx="1.5" />
      <rect x="3" y="11.5" width="14" height="5" rx="1.5" />
      <path d="M6 6h.01M6 14h.01" />
    </>
  ),
  incidents: (
    <>
      <path d="M10 3.2 17.4 16H2.6Z" />
      <path d="M10 8.2v3.6M10 14h.01" />
    </>
  ),
  alerts: (
    <>
      <path d="M5.2 13.5V9a4.8 4.8 0 0 1 9.6 0v4.5l1.2 1.5H4z" />
      <path d="M8.3 17a1.9 1.9 0 0 0 3.4 0" />
    </>
  ),
  reports: (
    <>
      <path d="M5 2.8h7l3 3v11.4H5z" />
      <path d="M8 10h4M8 13h4M8 7h1.5" />
    </>
  ),
  status: <path d="M2.5 10.5h3.2l2-5 3.2 9 2-4h4.6" />,
  users: (
    <>
      <circle cx="10" cy="6.8" r="3.2" />
      <path d="M3.8 17a6.2 6.2 0 0 1 12.4 0" />
    </>
  ),
  signout: (
    <>
      <path d="M8 3.5H4.5v13H8" />
      <path d="M11.5 6.5 15 10l-3.5 3.5M15 10H7.5" />
    </>
  ),
}

export function Icon({ name, size = 18 }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}
