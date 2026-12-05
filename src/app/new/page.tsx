import { Suspense } from "react";
import NewSession from "./NewSession";

export default function Page() {
  return (
    <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}>
      <NewSession />
    </Suspense>
  );
}
