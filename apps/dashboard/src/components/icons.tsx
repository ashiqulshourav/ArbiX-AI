import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "overview"
  | "markets"
  | "scanner"
  | "books"
  | "paper"
  | "risk"
  | "system"
  | "menu"
  | "close"
  | "refresh"
  | "arrow"
  | "activity"
  | "clock"
  | "shield"
  | "wallet"
  | "spark"
  | "chevron";

interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, ...props }: IconProps) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  const drawings: Record<IconName, ReactNode> = {
    overview: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="11" width="7" height="10" rx="1.5" /><rect x="3" y="14" width="8" height="7" rx="1.5" /></>,
    markets: <><path d="M3 17.5 8.2 12l3.6 3.2L20.5 6" /><path d="M15.5 6h5v5" /><path d="M3 21h18" /></>,
    scanner: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /><path d="M8.2 11.2h5.2M10.8 8.6v5.2" /></>,
    books: <><path d="M4 5h16M4 9h11M4 13h16M4 17h11M4 21h16" /><path d="M18 7v4M15 15v4" /></>,
    paper: <><path d="M5 3.5h10l4 4V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z" /><path d="M14 3.5V8h5M8 13h8M8 17h5" /></>,
    risk: <><path d="M12 3 20 6v5.4c0 4.7-3.1 8.3-8 9.6-4.9-1.3-8-4.9-8-9.6V6l8-3Z" /><path d="m9 12 2 2 4-4" /></>,
    system: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4M7 10h3l2-3 2 6 2-3h1" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9a7 7 0 0 1 11.9-2L20 12M4 12l2.6 5a7 7 0 0 0 11.9-2" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    shield: <><path d="M12 3 20 6v5.4c0 4.7-3.1 8.3-8 9.6-4.9-1.3-8-4.9-8-9.6V6l8-3Z" /><path d="M9 12h6" /></>,
    wallet: <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 8h15a3 3 0 0 1 3 3v1h-5a2 2 0 0 0 0 4h5" /><path d="M17 14h.01" /></>,
    spark: <><path d="m12 3 1.5 6.5L20 12l-6.5 1.5L12 20l-1.5-6.5L4 12l6.5-2.5L12 3Z" /><path d="m19 3 .6 2.4L22 6l-2.4.6L19 9l-.6-2.4L16 6l2.4-.6L19 3Z" /></>,
    chevron: <path d="m7 10 5 5 5-5" />,
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...common}
      {...props}
    >
      {drawings[name]}
    </svg>
  );
}
