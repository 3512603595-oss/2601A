"use client";

import React, { Suspense } from "react";
import dynamic from "next/dynamic";
import MainLayout from "@/Layouts/MainLayout";
import ContentLayout from "@/Layouts/ContentLayout";
import { SpinLoadingCom } from "@/components/common";
import PaperMakerList from "./PaperMakerList";

const Editor = dynamic(() => import("./Editor"), {
  ssr: false,
  loading: () => <SpinLoadingCom />,
});

export const PaperMaker = () => {
  return (
    <MainLayout>
      <ContentLayout>
        <PaperMakerList />
      </ContentLayout>
    </MainLayout>
  );
};

export const PaperMakerEditor = () => {
  return (
    <Suspense fallback={<SpinLoadingCom />}>
      <Editor />
    </Suspense>
  );
};
