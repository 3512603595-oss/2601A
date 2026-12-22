import { redirect } from "next/navigation";
import { PAPER_MAKER_PATH } from "@/components/Correct/Workbench/constant";

export default function AiCorrectServicePage() {
  redirect(PAPER_MAKER_PATH);
}
