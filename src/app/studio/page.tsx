import type { Metadata } from "next";
import { StudioEditor } from "@/components/studio/StudioEditor";

export const metadata: Metadata = {
  title: "Studio",
};

export default function StudioPage() {
  return <StudioEditor />;
}
