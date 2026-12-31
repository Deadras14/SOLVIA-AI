import React from "react";
import { Link } from "react-router-dom";
import { BrandLogo } from "@/components/common/brand";

export function PublicFooter() {
  return (
    <footer className="border-t border-[#1B1B22] bg-[#101014] text-[#FAFAF7]">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3.5">
            <BrandLogo inverted />
            <p className="text-sm leading-relaxed text-[#777780]">
              One intelligent AI workspace to organize everyday life, understand documents,
              and simplify small-business operations.
            </p>
            <p className="text-xs text-[#777780]">
              Built for the Philippines &amp; beyond · PHP (₱) · Asia/Manila
            </p>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#B6F184]">
              Product
            </h4>
            <ul className="mt-4 space-y-2.5 text-sm text-[#FAFAF7]/75">
              <li>
                <Link to="/app/personal" className="hover:text-[#B6F184]">
                  Personal Desk
                </Link>
              </li>
              <li>
                <Link to="/app/business" className="hover:text-[#B6F184]">
                  Business Desk
                </Link>
              </li>
              <li>
                <Link to="/app/assistant" className="hover:text-[#B6F184]">
                  AI Assistant
                </Link>
              </li>
              <li>
                <Link to="/app/documents" className="hover:text-[#B6F184]">
                  Document Intelligence
                </Link>
              </li>
              <li>
                <Link to="/pricing" className="hover:text-[#B6F184]">
                  Pricing
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#B6F184]">
              Company
            </h4>
            <ul className="mt-4 space-y-2.5 text-sm text-[#FAFAF7]/75">
              <li>
                <a href="/#product" className="hover:text-[#B6F184]">
                  About SOLVIA
                </a>
              </li>
              <li>
                <Link to="/onboarding" className="hover:text-[#B6F184]">
                  Guided Onboarding
                </Link>
              </li>
              <li>
                <Link to="/app" className="hover:text-[#B6F184]">
                  Interactive Demo
                </Link>
              </li>
              <li>
                <a href="/#faq" className="hover:text-[#B6F184]">
                  Support &amp; FAQ
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#B6F184]">
              Legal
            </h4>
            <ul className="mt-4 space-y-2.5 text-sm text-[#FAFAF7]/75">
              <li>
                <Link to="/privacy" className="hover:text-[#B6F184]">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="hover:text-[#B6F184]">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/app/settings/privacy" className="hover:text-[#B6F184]">
                  Data Protection Controls
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-[#1B1B22] pt-6 text-xs text-[#777780] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} SOLVIA AI. All rights reserved.</p>
          <p>
            SOLVIA is an AI organization tool — not a certified accountant, BIR invoicing
            system, or legal/medical advisor.
          </p>
        </div>
      </div>
    </footer>
  );
}
