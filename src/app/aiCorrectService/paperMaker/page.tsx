import React, { Suspense } from "react";
import { SpinLoadingCom } from "@/components/common";
import { PaperMaker } from "@/components/PaperMaker";

export default function PaperMakerPage() {
  return (
    <Suspense fallback={<SpinLoadingCom />}>
      <PaperMaker />
    </Suspense>
  );
}
