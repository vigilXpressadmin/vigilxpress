import { Newsreader } from "next/font/google";
import React, { type ReactNode } from "react";

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-newsreader",
});

function getText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getText).join("");
  if (React.isValidElement<{ children?: ReactNode }>(node)) {
    return getText(node.props.children);
  }
  return "";
}

function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/^\s*\d+[.)]\s*/, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export default function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro: string;
  children: ReactNode;
}) {
  const sections: Array<{ id: string; text: string }> = [];
  const article = React.Children.toArray(children).map((child, index) => {
    if (
      !React.isValidElement<{ children?: ReactNode; id?: string }>(child) ||
      child.type !== "h2"
    ) {
      return child;
    }

    const text = getText(child.props.children);
    const id = child.props.id || headingId(text) || `section-${index + 1}`;
    sections.push({ id, text });
    return React.cloneElement(child, { id });
  });

  const contents = (
    <ol className="vx-legal__toc-list">
      {sections.map(({ id, text }) => (
        <li key={id}>
          <a href={`#${id}`}>{text}</a>
        </li>
      ))}
    </ol>
  );

  return (
    <main className={`vx-legal ${newsreader.variable}`}>
      <header className="vx-legal__header">
        <div className="container-x">
          <p className="vx-legal__eyebrow">Legal</p>
          <h1 className="vx-legal__title">{title}</h1>
          <p className="vx-legal__intro">{intro}</p>
          <p className="vx-legal__updated">Last updated: {updated}</p>
        </div>
      </header>

      <div className="container-x vx-legal__layout">
        {sections.length > 0 ? (
          <>
            <nav
              className="vx-legal__toc-desktop"
              aria-label="Table of contents"
            >
              <p className="vx-legal__toc-heading">On this page</p>
              {contents}
            </nav>
            <details className="vx-legal__toc-mobile">
              <summary>
                On this page <span aria-hidden="true">+</span>
              </summary>
              {contents}
            </details>
          </>
        ) : null}
        <article className="vx-legal__article">{article}</article>
      </div>
    </main>
  );
}