import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-ink">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#1b2333" />
        <rect x="7" y="16" width="18" height="7" rx="2" fill="#ffe45c" />
        <path d="M9 10h14M9 14h10" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      Cited
    </Link>
  );
}
