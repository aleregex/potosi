import type { ReactNode } from "react";

/** What a page is and where its facts can be read without a browser. It is in the HTML that the server sends. */
export function ServerNote({ children }: { children: ReactNode }) {
  return (
    <aside className="mt-10 max-w-2xl space-y-2 border-t border-line pt-3 text-[13px] leading-[1.5] text-muted" data-testid="server-note">
      {children}
    </aside>
  );
}
