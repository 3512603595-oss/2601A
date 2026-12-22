import { useEffect, useRef } from "react";
import type { AnswerSheetGenerationVO } from "@/types/api/answerSheet";
import { GEN_POLL_MS } from "./constants";
import { getGeneration } from "./storage";

/**
 * 轮询一组生成中的答题卡进度：每 3 秒一轮，上一轮返回后才排下一轮；
 * ids 变化（某张卡进入终态被调用方移出）或组件卸载时停止。
 *
 * 浏览器会给后台或被完全遮挡的页面降频定时器（Chrome 可降到每分钟一次），
 * 所以页面重新可见或获得焦点时立即查一次，不等下一个定时器。
 */
export function useGenerationPolling(ids: string[], onUpdate: (vo: AnswerSheetGenerationVO) => void) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const key = ids.join(",");

  useEffect(() => {
    const list = key ? key.split(",") : [];
    if (!list.length) return;
    let cancelled = false;
    let inFlight = false;
    let timer: number | undefined;

    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(tick, GEN_POLL_MS);
    };

    async function tick() {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const results = await Promise.allSettled(list.map((id) => getGeneration(id)));
        if (cancelled) return;
        results.forEach((result, index) => {
          if (result.status === "fulfilled" && result.value) {
            onUpdateRef.current(result.value);
          } else if (result.status === "rejected") {
            console.warn("[answer-sheet] 查询生成进度失败", list[index], result.reason);
          }
        });
      } catch (error) {
        // 回调异常不能让轮询链断掉
        console.warn("[answer-sheet] 处理生成进度失败", error);
      } finally {
        inFlight = false;
        if (!cancelled) schedule();
      }
    }

    const pollNow = () => {
      if (document.visibilityState === "visible") void tick();
    };

    schedule();
    document.addEventListener("visibilitychange", pollNow);
    window.addEventListener("focus", pollNow);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", pollNow);
      window.removeEventListener("focus", pollNow);
    };
  }, [key]);
}
