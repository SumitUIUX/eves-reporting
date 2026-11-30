import type { Metadata } from "next";

import { ReportArchive } from "@/components/eves/report-archive";

export const metadata: Metadata = {
  title: "Report Archive",
};

export default function ReportArchivePage() {
  return <ReportArchive />;
}
