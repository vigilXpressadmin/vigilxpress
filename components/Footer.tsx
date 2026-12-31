import Link from "next/link";
import Image from "next/image";
import { SITE, waLink } from "@/lib/site";

export default function Footer() {
  return (
    <footer className="border-t border-white/10 bg-ink py-12 text-[15px] text-[#cfcfcf] sm:py-14">
      <div className="container-x grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr] lg:gap-10">
        <div className="max-w-[22rem]">
          <Link href="/" className="flex min-h-11 items-center gap-2.5 font-extrabold text-[22px] text-white no-underline">
            <Image src="/assets/logo.png" alt="" width={38} height={38} />
            <span>{SITE.name}</span>
          </Link>
          <p className="mt-3 leading-relaxed">{SITE.tagline}</p>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-extrabold uppercase tracking-[0.12em] text-white">Explore</h3>
          <nav aria-label="Explore" className="grid justify-start">
            <Link className="inline-flex min-h-11 items-center pr-2 hover:text-white" href="/how-it-works">How it works</Link>
            <Link className="inline-flex min-h-11 items-center pr-2 hover:text-white" href="/stores">Stores</Link>
            <Link className="inline-flex min-h-11 items-center pr-2 hover:text-white" href="/faq">FAQs</Link>
            <Link className="inline-flex min-h-11 items-center pr-2 hover:text-white" href="/about">About</Link>
            <Link className="inline-flex min-h-11 items-center pr-2 hover:text-white" href="/contact">Contact</Link>
            <div className="flex min-h-11 items-center gap-2">
              <Link className="inline-flex min-h-11 items-center hover:text-white" href="/login">Log in</Link>
              <span aria-hidden="true">/</span>
              <Link className="inline-flex min-h-11 items-center hover:text-white" href="/register">Register</Link>
            </div>
          </nav>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-extrabold uppercase tracking-[0.12em] text-white">Legal</h3>
          <nav aria-label="Legal" className="grid justify-start">
            {[
              { label: 'Terms', href: '/terms' },
              { label: 'Privacy', href: '/privacy' },
              { label: 'Merchant partner terms', href: '/merchant-terms' },
              { label: 'Rider partner terms', href: '/rider-terms' },
              { label: 'Refunds', href: '/refunds' },
              { label: 'Cookies', href: '/cookies' },
            ].map(({ label, href }) => (
              <Link key={href} className="inline-flex min-h-11 items-center pr-2 hover:text-white" href={href}>{label}</Link>
            ))}
          </nav>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-extrabold uppercase tracking-[0.12em] text-white">Contact</h3>
          <nav aria-label="Contact and social links" className="grid">
            <a className="inline-flex min-h-11 items-center break-all hover:text-white" href={`mailto:${SITE.email}`}>{SITE.email}</a>
            <a className="inline-flex min-h-11 items-center hover:text-white" href={waLink()} target="_blank" rel="noopener">Chat on WhatsApp</a>
            <a className="inline-flex min-h-11 items-center hover:text-white" href={SITE.instagram} target="_blank" rel="noopener">Instagram</a>
            <a className="inline-flex min-h-11 items-center hover:text-white" href={SITE.facebook} target="_blank" rel="noopener">Facebook</a>
            {SITE.x && <a className="inline-flex min-h-11 items-center hover:text-white" href={SITE.x} target="_blank" rel="noopener">X</a>}
          </nav>
        </div>
      </div>
      <div className="container-x mt-8 border-t border-white/10 pt-5 text-[13px] text-[#b5b5b5]">
        © {new Date().getFullYear()} {SITE.name} · {SITE.url.replace("https://","")}
      </div>
    </footer>
  );
}