import { Suspense } from "react";
import PrintView from "@/web/PrintView";

/** Export PDF d'une note : page d'impression (« Enregistrer en PDF » dans la fenêtre d'impression). */
export default function PrintPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <PrintView params={params} />
    </Suspense>
  );
}
