"use client";

import dynamic from "next/dynamic";

/** A prévia usa window/canvas desde o início: carrega só no navegador. */
export const MuralPreviewClient = dynamic(() => import("./MuralPreview").then((m) => m.MuralPreview), { ssr: false });
