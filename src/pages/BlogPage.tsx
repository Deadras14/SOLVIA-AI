import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";

interface BlogArticle {
  id: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: string;
  publishedAt: string | null;
}

export default function BlogPage() {
  const [articles, setArticles] = useState<BlogArticle[]>([]);

  useEffect(() => {
    fetch("/api/global/blog")
      .then((r) => r.json() as Promise<{ articles?: BlogArticle[] }>)
      .then((j) => setArticles(j.articles ?? []))
      .catch(() => null);
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF7] text-[#101014]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-16 sm:px-6">
        <span className="inline-flex rounded-full bg-[#101014] px-3 py-1 text-[11px] font-semibold text-[#B6F184]">
          SOLVIA Journal
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
          Practical guides for everyday life and small business
        </h1>
        <p className="mt-2 text-sm text-[#777780]">
          Original articles loaded directly from the Cloudflare D1 blog CMS.
        </p>

        <div className="mt-10 space-y-6">
          {articles.length === 0 ? (
            <p className="rounded-3xl border border-[#E8E8E3] bg-white p-8 text-sm text-[#777780]">
              No published articles yet.
            </p>
          ) : (
            articles.map((a) => (
              <article key={a.id} className="rounded-3xl border border-[#E8E8E3] bg-white p-6">
                <div className="flex items-center gap-2 text-xs text-[#777780]">
                  <span className="rounded-full bg-[#F1F1EC] px-2.5 py-0.5 font-semibold uppercase text-[#101014]">
                    {a.category}
                  </span>
                  {a.publishedAt && <span>{a.publishedAt.slice(0, 10)}</span>}
                </div>
                <h2 className="mt-3 text-xl font-semibold text-[#101014]">{a.title}</h2>
                <p className="mt-2 text-sm text-[#4b4b55]">{a.summary}</p>
                <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#4b4b55]">{a.content}</p>
              </article>
            ))
          )}
        </div>

        <div className="mt-10">
          <Link to="/" className="text-sm font-semibold text-[#101014] underline underline-offset-4">
            ← Back to Home
          </Link>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
