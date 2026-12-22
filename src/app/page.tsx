import { redirect } from "next/navigation";
import { PAPER_MAKER_PATH } from "@/components/Correct/Workbench/constant";

export default function HomePage() {
  redirect(PAPER_MAKER_PATH);
}
