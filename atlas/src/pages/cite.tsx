// The small mark that opens the source of a figure, a sentence or a quotation. The drawer listens through this context.
import { createContext, type ReactNode, useContext } from 'react';

/** Opens the drawer on one item (`barbados/obs/026`) or on several at once. */
export type OpenSource = (items: string[]) => void;
export const SourceContext = createContext<OpenSource>(() => {});

/** Put it round a figure or a sentence, or leave it empty for the mark alone. `about` tells a screen reader what the source is for. */
export function Cited({ items, about, children }: { items: string[]; about: string; children?: ReactNode }) {
  const open = useContext(SourceContext);
  if (items.length === 0) return <>{children}</>;
  return (
    <>
      {children}
      <button type="button" className="cite" aria-label={`Source: ${about}`} onClick={() => open(items)}>
        <span aria-hidden="true">{items.length > 1 ? `${items.length} sources` : 'source'}</span>
      </button>
    </>
  );
}
