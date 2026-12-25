import { notFound } from "next/navigation";

/** Any address without a page: shows not-found.tsx in the visitor's language. */
export default function Page() {
  notFound();
}
