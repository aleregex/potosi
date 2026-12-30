import { PageHeader } from "./primitives";

/** Placeholder for a screen that is not built yet. Replaced as each screen lands. */
export function ComingSoon({ title, lead }: { title: string; lead: string }) {
  return (
    <div data-testid="coming-soon">
      <PageHeader title={title} lead={lead} />
      <p className="text-small text-muted">This screen is being built.</p>
    </div>
  );
}
