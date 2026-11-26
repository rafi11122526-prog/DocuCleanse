import type { LegalDocSection } from './LegalModal';

interface FooterProps {
  onOpenLegal: (section: LegalDocSection) => void;
}

export function Footer({ onOpenLegal }: FooterProps) {
  return (
    <footer className="mt-10 border-t border-[#461B63] pt-5 pb-4 text-xs text-[#A589BE]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span>© {new Date().getFullYear()} DocuCleanse. All rights reserved.</span>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="hover:text-[#F4DA8C] hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Terms of Service
          </button>
          <span className="text-[#5C2B7D]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="hover:text-[#F4DA8C] hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Privacy Policy
          </button>
          <span className="text-[#5C2B7D]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenLegal('refund')}
            className="hover:text-[#F4DA8C] hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Refund Policy
          </button>
          <span className="text-[#5C2B7D]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onOpenLegal('delivery')}
            className="hover:text-[#F4DA8C] hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Delivery Policy
          </button>
          <span className="text-[#5C2B7D]" aria-hidden="true">
            ·
          </span>
          <a
            href="mailto:ru2275353@gmail.com"
            className="hover:text-[#F4DA8C] hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            Contact Support (ru2275353@gmail.com)
          </a>
          <span className="text-[#5C2B7D]" aria-hidden="true">
            ·
          </span>
          <a
            href="tel:03180722803"
            className="font-mono tabular-nums hover:text-[#F4DA8C] hover:underline transition-colors whitespace-nowrap shrink-0"
          >
            03180722803
          </a>
        </div>
      </div>
    </footer>
  );
}
