// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

const stops = [
  ['/work', 'Work queue', 'See who owns a request and what is holding it up.'],
  ['/travelers', 'Shop travelers', 'Follow a job through its operations and inspections.'],
  ['/traceability', 'Traceability', 'Trace a decision back to its supporting records.'],
] as const;

export default function CommunityHome() {
  return (
    <main className="min-h-screen bg-[#f6f5ed] px-5 py-6 text-[#102d36] md:px-14">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between gap-4 border-b border-[#93ada5] pb-5">
          <p className="font-bold tracking-tight">
            ForgeOps <span className="font-normal text-[#006b60]">Community</span>
          </p>
          <a
            className="text-sm underline underline-offset-4"
            href="https://github.com/BoundState-AI/forgeops-community"
          >
            Source on GitHub ↗
          </a>
        </header>
        <section className="grid items-center gap-10 py-12 md:grid-cols-[1.2fr_1fr] md:py-20">
          <div>
            <p className="mb-5 font-mono text-xs uppercase tracking-[0.18em] text-[#006b60]">
              01 / Local workshop
            </p>
            <h1 className="max-w-xl font-serif text-6xl leading-[0.98] tracking-[-0.055em] md:text-7xl lg:text-8xl">
              Manage engineering work.
            </h1>
            <p className="my-7 max-w-md text-lg leading-7">
              Follow a request from the engineering desk to the shop floor. Try each role with
              fictional jobs in your own workspace.
            </p>
            <Link
              className="inline-block rounded bg-[#006b60] px-6 py-4 font-semibold text-white! hover:bg-[#004e48]"
              href="/login"
            >
              Sign in to ForgeOps →
            </Link>
          </div>
          <figure className="border border-[#174550] bg-[#10333e] p-5 text-[#ebf7ed]">
            <figcaption className="flex justify-between border-b border-[#50737a] pb-3 font-mono text-xs tracking-wider">
              <span>PUMP COVER</span>
              <span>ILLUSTRATION / 01</span>
            </figcaption>
            <svg
              viewBox="0 0 360 254"
              aria-hidden="true"
              className="w-full"
              stroke="currentColor"
              strokeWidth="1.2"
              fill="none"
            >
              <defs>
                <pattern id="grid" width="16" height="16" patternUnits="userSpaceOnUse">
                  <path d="M0 16V0H16" stroke="#24505a" strokeWidth="1" />
                </pattern>
              </defs>
              <path d="M0 0H360V254H0Z" fill="url(#grid)" stroke="none" />
              <g transform="translate(180 127)">
                <circle r="104" />
                <circle r="99" />
                <circle r="68" />
                <circle r="52" />
                <circle r="33" />
                <g stroke="#92d6c2" strokeDasharray="8 4 2 4">
                  <path d="M-146 0H146M0 -122V122" />
                  <circle r="84" />
                </g>
                {Array.from({ length: 8 }, (_, i) => (
                  <g key={i} transform={`rotate(${22.5 + i * 45})`}>
                    <circle cy="-84" r="8" />
                    <circle cy="-84" r="11" />
                  </g>
                ))}
                <path d="M38 -37L103 -94H151" stroke="#edc976" />
                <circle cx="38" cy="-37" r="3" fill="#edc976" stroke="none" />
              </g>
            </svg>
            <div className="border-t border-[#50737a] pt-3 text-sm">
              All records fictitious · Not production released
            </div>
          </figure>
        </section>
        <nav
          aria-label="Workshop shortcuts"
          className="grid border-y border-[#93ada5] md:grid-cols-3"
        >
          {stops.map(([path, title, description], i) => (
            <Link
              className="group py-6 pr-6 md:py-8"
              key={path}
              href={`/login?next=${encodeURIComponent(path)}`}
            >
              <span className="font-mono text-xs text-[#006b60]">0{i + 2} /</span>
              <h2 className="my-2 text-xl font-semibold group-hover:underline">{title} →</h2>
              <p className="max-w-xs leading-6 text-[#36555d]">{description}</p>
            </Link>
          ))}
        </nav>
        <footer className="py-6 text-sm">BoundState Inc. · Apache 2.0 · Synthetic data only</footer>
      </div>
    </main>
  );
}
